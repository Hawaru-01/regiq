const { WebSocketServer, WebSocket } = require('ws');

let wss = null;

function initWebSocket(httpServer) {
  wss = new WebSocketServer({ server: httpServer });

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        event: 'connected',
        payload: { message: 'RegiQ WebSocket connected' },
        timestamp: new Date().toISOString(),
      })
    );

    ws.on('error', (err) => {
      console.error('[WS] Client error:', err.message);
    });
  });

  return wss;
}

function broadcast(event, payload = {}) {
  if (!wss) return 0;

  const packet = JSON.stringify({
    event,
    payload,
    timestamp: new Date().toISOString(),
  });

  let sent = 0;
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(packet);
      sent += 1;
    }
  }
  return sent;
}

function getClientCount() {
  return wss ? wss.clients.size : 0;
}

module.exports = {
  initWebSocket,
  broadcast,
  getClientCount,
};
