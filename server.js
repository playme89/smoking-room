const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

let nextId = 1;

const state = { burnProgress: 0, ashLength: 0 };
const users = new Map(); // id -> { ws, x, z, ry }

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

  users.set(id, { ws, x: sx, z: sz, ry: sry });

  // 내 ID + 현재 상태 + 기존 유저 목록 전송
  send(ws, {
    type: 'init',
    id, x: sx, z: sz, ry: sry,
    burnProgress: state.burnProgress,
    ashLength: state.ashLength,
    users: [...users.entries()]
      .filter(([uid]) => uid !== id)
      .map(([uid, u]) => ({ id: uid, x: u.x, z: u.z, ry: u.ry })),
  });

  // 다른 유저들에게 새 입장 알림
  broadcast({ type: 'join', id, x: sx, z: sz, ry: sry }, id);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'puff' && state.burnProgress < 1) {
      state.burnProgress = Math.min(1, state.burnProgress + 0.015);
      state.ashLength = Math.min(55, state.ashLength + 4);
      broadcast({ type: 'puff', burnProgress: state.burnProgress, ashLength: state.ashLength });
    }
    if (msg.type === 'tap' && state.ashLength > 0) {
      state.ashLength = 0;
      broadcast({ type: 'tap' });
    }
    if (msg.type === 'reset' && state.burnProgress >= 0.99) {
      state.burnProgress = 0;
      state.ashLength = 0;
      broadcast({ type: 'state', burnProgress: 0, ashLength: 0 });
    }
    if (msg.type === 'move') {
      const u = users.get(id);
      if (u) {
        u.x = msg.x; u.z = msg.z; u.ry = msg.ry;
        broadcast({ type: 'move', id, x: msg.x, z: msg.z, ry: msg.ry }, id);
      }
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
