/*
 * RegiQ - ESP32 Window Indicator
 * Hardware: LED (GPIO25) + Active Buzzer (GPIO26)
 */

#define LED_PIN 25
#define BUZZER_PIN 26

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  // TODO: Initialize Wi-Fi/LAN client and subscribe to server call events
}

void loop() {
  // TODO: Trigger LED and buzzer alerts on ticket call events
}
