# RegiQ

Single-repository setup for the RegiQ queue management system (local Express + WebSocket server, static web interfaces, Firebase configuration, and ESP32 Arduino firmware).

## Repository Structure

```text
regiq/
├── server/
│   ├── src/
│   │   ├── config/          # local DB, Firebase Admin SDK, LAN & serial port config
│   │   ├── routes/          # auth, tickets, queue, settings, esp32 endpoints
│   │   ├── services/        # queue engine, EWT calculator, timeout timer, sync worker, GSM SMS
│   │   ├── sockets/         # WebSocket broadcast handlers
│   │   └── server.js        # Express + WebSocket entry point
│   ├── data/                # local SQLite database file (regiq_local.db - gitignored)
│   ├── .env.example         # environment variable template
│   └── package.json
├── public/                  # Static HTML/CSS/JS served by Express (and optional Firebase Hosting)
│   ├── kiosk/               # Raspberry Pi 4 10.1" touchscreen UI
│   ├── student/             # QR-accessible mobile tracking page
│   ├── registrar/           # Staff dashboard & system settings
│   └── monitor/             # External LED display + TTS audio announcer
└── firmware/                # Arduino IDE sketches
    ├── esp32_controller/    # 4-button handheld + 16x2 I2C LCD
    └── esp32_indicator/     # LED (GPIO25) + Active Buzzer (GPIO26)
```

## Getting Started

### 1. Server
```bash
cd server
cp .env.example .env
npm install
npm run dev
```

### 2. Firmware
Open either sketch in Arduino IDE:
- `firmware/esp32_controller/esp32_controller.ino`
- `firmware/esp32_indicator/esp32_indicator.ino`
