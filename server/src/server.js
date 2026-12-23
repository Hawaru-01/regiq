const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Serve static frontend assets (kiosk, student, registrar, monitor)
const publicDir = path.resolve(__dirname, '../../public');
app.use(express.static(publicDir));

// Health check endpoint
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'regiq-server' });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'connected', message: 'RegiQ WebSocket ready' }));
});

server.listen(PORT, () => {
  console.log(`RegiQ server listening on http://localhost:${PORT}`);
});
