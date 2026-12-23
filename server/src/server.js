const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { db, getSettings } = require('./config/db');
const { initWebSocket, broadcast, getClientCount } = require('./sockets/wsHub');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

app.use(cors());
app.use(express.json());

// Serve static frontend files (kiosk, student, registrar, monitor)
const publicDir = path.resolve(__dirname, '../../public');
app.use(express.static(publicDir));

// Health check endpoint
app.get('/api/health', (_req, res) => {
  try {
    const windows = db
      .prepare('SELECT window_id, window_name, label, is_priority, is_active FROM service_windows ORDER BY window_id')
      .all();
    const settings = getSettings();

    res.json({
      status: 'ok',
      service: 'regiq-server',
      database: 'connected',
      wsClients: getClientCount(),
      windowsCount: windows.length,
      settings,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      service: 'regiq-server',
      message: err.message,
    });
  }
});

const server = http.createServer(app);
initWebSocket(server);

// Expose broadcast helper on app for downstream route handlers
app.locals.broadcast = broadcast;

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`RegiQ server running on http://localhost:${PORT}`);
  });
}

module.exports = {
  app,
  server,
  broadcast,
};
