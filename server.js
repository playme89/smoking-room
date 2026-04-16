const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

let nextId = 1;
const users = new Map(); // id -> { ws, x, z, ry, bp, al }

const SPAWN_POSITIONS = [
  [ 1.5,  1.5], [-1.5,  1.5], [-1.5, -1.5], [ 1.5, -1.5],
  [ 2.0,  0.0], [-2.0,  0.0], [ 0.0,  2.0], [ 0.0, -2.0],
];

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
  } else {
    res.writeHead(404);
    res.end();
  }
});

const wss = new WebSocket.Server({ server });

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

function broadcast(data, excludeId = null) {
  users.forEach(({ ws }, id) => {
    if (id !== excludeId) send(ws, data);
  });
}

wss.on('connection', (ws) => {
  const id = nextId++;
  const idx = users.size % SPAWN_POSITIONS.length;
  const [sx, sz] = SPAWN_POSITIONS[idx];
  const sry = Math.atan2(sx, sz) + Math.PI;

  users.set(id, { ws, x: sx, z: sz, ry: sry, bp: 0, al: 0 });

  send(ws, {
    type: 'init',
    id, x: sx, z: sz, ry: sry,
    users: [...users.entries()]
      .filter(([uid]) => uid !== id)
      .map(([uid, u]) => ({ id: uid, x: u.x, z: u.z, ry: u.ry, bp: u.bp, al: u.al })),
  });

  broadcast({ type: 'join', id, x: sx, z: sz, ry: sry }, id);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    const u = users.get(id);
    if (!u) return;

    if (msg.type === 'puff' && u.bp < 1) {
      u.bp = Math.min(1, u.bp + 0.015);
      u.al = Math.min(55, u.al + 4);
      broadcast({ type: 'puff', id, bp: u.bp, al: u.al });
    }
    if (msg.type === 'tap' && u.al > 0) {
      u.al = 0;
      broadcast({ type: 'tap', id });
    }
    if (msg.type === 'reset' && u.bp >= 0.99) {
      u.bp = 0; u.al = 0;
      broadcast({ type: 'state', id, bp: 0, al: 0 });
    }
    if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 80);
      if (text) broadcast({ type: 'chat', id, text });
    }
    if (msg.type === 'move') {
      u.x = msg.x; u.z = msg.z; u.ry = msg.ry;
      broadcast({ type: 'move', id, x: msg.x, z: msg.z, ry: msg.ry }, id);
    }
  });

  ws.on('close', () => {
    users.delete(id);
    broadcast({ type: 'leave', id });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`랜선 흡연실 서버 실행 중: http://localhost:${PORT}`);
});
