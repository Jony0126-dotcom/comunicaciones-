const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

const HTTP_PORT = Number(process.env.PORT) || 8080;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 8443;

const ROOT = typeof process.pkg !== 'undefined'
    ? path.dirname(process.execPath)
    : __dirname;

const CERT_DIR = path.join(ROOT, 'certs');
const KEY_FILE = path.join(CERT_DIR, 'key.pem');
const CERT_FILE = path.join(CERT_DIR, 'cert.pem');

function getLocalIPs() {
    const list = [];
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name] || []) {
            if ((iface.family === 'IPv4' || iface.family === 4) && !iface.internal) {
                list.push(iface.address);
            }
        }
    }
    return list.length ? list : ['127.0.0.1'];
}

function ensureCerts() {
    if (fs.existsSync(KEY_FILE) && fs.existsSync(CERT_FILE)) {
        return true;
    }
    try {
        if (!fs.existsSync(CERT_DIR)) fs.mkdirSync(CERT_DIR, { recursive: true });
        const ips = getLocalIPs();
        const san = ['DNS:localhost', 'IP:127.0.0.1']
            .concat(ips.map(ip => 'IP:' + ip))
            .join(',');

        const cmd =
            'openssl req -x509 -newkey rsa:2048 -nodes ' +
            '-keyout "' + KEY_FILE + '" -out "' + CERT_FILE + '" ' +
            '-days 825 -subj "/CN=Comunicaciones-Local" ' +
            '-addext "subjectAltName=' + san + '"';

        execSync(cmd, { stdio: 'pipe' });
        console.log('Certificado HTTPS generado en carpeta certs/');
        return true;
    } catch (e) {
        console.warn('No se pudo generar certificado HTTPS automaticamente.');
        console.warn(String(e.message || e));
        return false;
    }
}

const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.pem': 'application/x-pem-file'
};

function sendFile(res, filePath) {
    fs.readFile(filePath, (err, content) => {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h2>404 – No encontrado</h2>');
            return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
        res.end(content);
    });
}

function handler(req, res) {
    const urlPath = (req.url || '/').split('?')[0];
    const ips = getLocalIPs();
    const preferred = ips.find(ip => ip.startsWith('192.168.') || ip.startsWith('10.')) || ips[0];
    const isHttps = req.socket.encrypted === true;

    if (urlPath === '/api/share') {
        const httpUrl = 'http://' + preferred + ':' + HTTP_PORT;
        const httpsUrl = 'https://' + preferred + ':' + HTTPS_PORT;
        const payload = {
            url: isHttps ? httpsUrl : httpUrl,
            httpUrl,
            httpsUrl,
            urls: ips.map(ip => 'http://' + ip + ':' + HTTP_PORT),
            httpsUrls: ips.map(ip => 'https://' + ip + ':' + HTTPS_PORT),
            port: HTTP_PORT,
            httpsPort: HTTPS_PORT,
            secure: isHttps,
            tip: 'En el telefono usa HTTPS. Acepta el aviso de certificado.'
        };
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
        });
        res.end(JSON.stringify(payload));
        return;
    }

    let filePath = urlPath === '/' ? '/index.html' : urlPath;
    filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
    const abs = path.join(ROOT, filePath);
    if (!abs.startsWith(ROOT)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }
    sendFile(res, abs);
}

function printBanner(httpsOk) {
    const ips = getLocalIPs();
    console.log('');
    console.log('========================================');
    console.log('  Comunicacion P2P – Servidor activo');
    console.log('========================================');
    console.log('');
    console.log('  PC (recomendado):');
    console.log('    http://localhost:' + HTTP_PORT);
    if (httpsOk) {
        console.log('    https://localhost:' + HTTPS_PORT);
    }
    console.log('');
    console.log('  Telefono (misma WiFi) – usa HTTPS:');
    ips.forEach(ip => {
        if (httpsOk) console.log('    https://' + ip + ':' + HTTPS_PORT);
        console.log('    http://' + ip + ':' + HTTP_PORT);
    });
    console.log('');
    if (httpsOk) {
        console.log('  MIC / CAMARA EN MOVIL:');
        console.log('  1) Abre la URL https://... en el telefono');
        console.log('  2) Acepta el aviso de certificado (Avanzado -> Continuar)');
        console.log('  3) Crea/unete a sala y permite mic/camara');
        console.log('');
    }
    console.log('  No cierres esta ventana.');
    console.log('========================================');
    console.log('');
}

http.createServer(handler).listen(HTTP_PORT, '0.0.0.0');

if (ensureCerts()) {
    try {
        const opts = {
            key: fs.readFileSync(KEY_FILE),
            cert: fs.readFileSync(CERT_FILE)
        };
        https.createServer(opts, handler).listen(HTTPS_PORT, '0.0.0.0', () => {
            printBanner(true);
        });
    } catch (e) {
        console.warn('HTTPS no disponible:', e.message);
        printBanner(false);
    }
} else {
    printBanner(false);
}
