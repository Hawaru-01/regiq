const { getSetting } = require('../config/db');

/**
 * Mock SMS sender for local development.
 * Swap the transport block with SIM7600G-H AT+CMGS serial commands when hardware is attached.
 */
async function sendSms(mobileNumber, message, meta = {}) {
  const smsEnabled = getSetting('sms_enabled', '1') === '1';
  const timestamp = new Date().toISOString();

  if (!smsEnabled) {
    console.log(`[SMS SKIPPED - DISABLED] To: ${mobileNumber} | Message: ${message}`);
    return {
      ok: true,
      mode: 'mock',
      skipped: true,
      reason: 'sms_disabled',
      to: mobileNumber,
      message,
      meta,
      timestamp,
    };
  }

  if (!mobileNumber || !message) {
    return {
      ok: false,
      mode: 'mock',
      skipped: true,
      reason: 'missing_recipient_or_message',
      to: mobileNumber || null,
      message: message || null,
      meta,
      timestamp,
    };
  }

  // TODO: Replace mock logger with SIM7600G-H AT command transport (AT+CMGF=1, AT+CMGS="<number>")
  console.log(
    `[SMS MOCK] ${timestamp} | To: ${mobileNumber} | Message: "${message}"${
      Object.keys(meta).length ? ` | Meta: ${JSON.stringify(meta)}` : ''
    }`
  );

  return {
    ok: true,
    mode: 'mock',
    skipped: false,
    to: mobileNumber,
    message,
    meta,
    timestamp,
  };
}

async function sendQueueNotification({ mobileNumber, queueNumber, windowName, eventType = 'called' }) {
  const templates = {
    called: `RegiQ: Ticket ${queueNumber} is now being called at ${windowName}. Please proceed to the counter.`,
    recall: `RegiQ Reminder: Ticket ${queueNumber} is being recalled at ${windowName}. Please proceed immediately.`,
    approaching: `RegiQ: Ticket ${queueNumber} is next in line for ${windowName}. Please stay nearby.`,
  };

  const message = templates[eventType] || `RegiQ Update for Ticket ${queueNumber}: ${eventType}`;
  return sendSms(mobileNumber, message, { queueNumber, windowName, eventType });
}

module.exports = {
  sendSms,
  sendQueueNotification,
};
