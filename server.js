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
    const cleanUrl = (req.url || '/').split('?')[0];
    if (cleanUrl === '/') {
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

const wss = new WebSocket.Server({ server });

// roomCode -> Set<WebSocket>
const rooms = new Map();

function normalizeRoom(code) {
    if (typeof code !== 'string') return '';
    return code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
}

function leaveRoom(ws) {
    const roomCode = ws.roomCode;
    if (!roomCode || !rooms.has(roomCode)) return;

    const members = rooms.get(roomCode);
    members.delete(ws);
    ws.roomCode = null;

    if (members.size === 0) {
        rooms.delete(roomCode);
    } else {
        members.forEach((client) => {
            if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({ type: 'peer-left' }));
            }
        });
    }
}

wss.on('connection', (ws) => {
    ws.roomCode = null;

    ws.on('message', (raw) => {
        let data;
        try {
            data = JSON.parse(raw.toString());
        } catch {
            return;
        }

        if (data.type === 'join') {
            const roomCode = normalizeRoom(data.room);
                if (!roomCode) {
                    ws.send(JSON.stringify({ type: 'error', message: 'Enter a valid room code.' }));
                    return;
                }
        
                // Already in this exact room: keep the existing peer connection intact
                const currentMembers = rooms.get(roomCode);
                if (ws.roomCode === roomCode && currentMembers && currentMembers.has(ws)) {
                    ws.send(JSON.stringify({
                        type: 'joined',
                        room: roomCode,
                        peersInRoom: currentMembers.size,
                    }));
                    return;
                }
        
                leaveRoom(ws);
        
                const members = rooms.get(roomCode) || new Set();
                if (members.size >= 2 && !members.has(ws)) {
                    ws.send(JSON.stringify({ type: 'error', message: `Room ${roomCode} is full (2/2).` }));
                    return;
                }
        
                members.add(ws);
                rooms.set(roomCode, members);
                ws.roomCode = roomCode;
        
            ws.send(JSON.stringify({
                type: 'joined',
                room: roomCode,
                peersInRoom: members.size,
            }));
            return;
        }
        
        if (!ws.roomCode) return;
        const members = rooms.get(ws.roomCode);
        if (!members) return;

        // Relay offer / answer / candidate only to the other peer in this room
        members.forEach((client) => {
            if (client !== ws && client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify(data));
            }
        });
    });

    ws.on('close', () => leaveRoom(ws));
});

server.listen(PORT, '0.0.0.0', () => {
    console.log('HTTPS Room Server running!');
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