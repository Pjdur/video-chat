const https = require('https');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const os = require('os');

const PORT = 3000;

const tlsOptions = {
    key: fs.readFileSync(path.join(__dirname, 'certs', 'lan-key.pem')),
    cert: fs.readFileSync(path.join(__dirname, 'certs', 'lan.pem')),
};

const server = https.createServer(tlsOptions, (req, res) => {
    if (req.url === '/') {
        fs.readFile(path.join(__dirname, 'index.html'), (err, data) => {
            if (err) {
                res.writeHead(500);
                return res.end('Error loading index.html');
            }
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end(data);
        });
    } else {
        res.writeHead(404);
        res.end('Not found');
    }
});

// Attaching ws to the HTTPS server serves WSS automatically
const wss = new WebSocket.Server({ server });

wss.on('connection', (ws) => {
    ws.on('message', (message) => {
        wss.clients.forEach((client) => {
            if (client !== ws && client.readyState === WebSocket.OPEN) {
                client.send(message.toString());
            }
        });
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log('HTTPS Server running!');
    console.log(`Local access:   https://localhost:${PORT}`);

    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                console.log(`LAN access:     https://${iface.address}:${PORT}`);
            }
        }
    }
});