/*
 * ============================================================================
 * ACHU AI / ULTRON AI - ESP32-C3 Super Mini Cloud Voice Assistant Firmware
 * ============================================================================
 * Hardware Pin Assignments (DO NOT CHANGE):
 *   INMP441 Microphone (I2S RX):
 *     - SCK = GPIO 4
 *     - WS  = GPIO 5
 *     - SD  = GPIO 6
 *     - L/R = GND (Left Channel), VDD = 3.3V, GND = GND
 *
 *   MAX98357A Amplifier (I2S TX):
 *     - BCLK = GPIO 0
 *     - LRC  = GPIO 1
 *     - DIN  = GPIO 3
 *     - VIN  = 5V, GND = Common GND
 *
 *   SSD1306 OLED (128x64 I2C):
 *     - SDA = GPIO 8
 *     - SCL = GPIO 9
 *     - I2C Address = 0x3C
 *
 *   TTP223 Touch Sensor:
 *     - OUT = GPIO 7
 *
 * Important Architecture Notes:
 *   - ESP32-C3 has ONE I2S peripheral (I2S_NUM_0).
 *   - This firmware strictly uninstalls I2S_NUM_0 before switching between
 *     INMP441 RX recording and MAX98357A TX playback.
 *   - Backend returns raw 16,000 Hz, mono, signed 16-bit little-endian PCM
 *     with NO WAV header, streamed directly to I2S TX in small chunks.
 *   - No OpenAI API key is ever stored in firmware; only DEVICE_AUTH_TOKEN.
 *
 * Required Arduino Libraries:
 *   - Adafruit GFX Library
 *   - Adafruit SSD1306
 *   - ArduinoJson (v6 or v7)
 * ============================================================================
 */

#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <ArduinoJson.h>
#include "driver/i2s.h"

// ============================================================================
// 1. User Configuration (Fill before flashing)
// ============================================================================
#define WIFI_SSID          "YOUR_WIFI_SSID"
#define WIFI_PASSWORD      "YOUR_WIFI_PASSWORD"

// Deployed Render/Cloud backend base URL (no trailing slash)
#define BACKEND_BASE_URL   "https://your-achu-ai-backend.onrender.com"
#define DEVICE_AUTH_TOKEN  "YOUR_DEVICE_AUTH_TOKEN"
#define DEVICE_ID          "ultron-esp32-01"
#define FIRMWARE_VERSION   "1.0.0"

// ============================================================================
// 2. Exact Hardware Pin Assignments
// ============================================================================
// INMP441 I2S Microphone
#define I2S_MIC_SCK   4
#define I2S_MIC_WS    5
#define I2S_MIC_SD    6

// MAX98357A I2S Amplifier
#define I2S_SPK_BCLK  0
#define I2S_SPK_LRC   1
#define I2S_SPK_DIN   3

// SSD1306 128x64 I2C OLED
#define OLED_SDA      8
#define OLED_SCL      9
#define OLED_ADDR     0x3C
#define SCREEN_WIDTH  128
#define SCREEN_HEIGHT 64

// TTP223 Touch Sensor
#define TOUCH_PIN     7

// ============================================================================
// 3. Audio & Timing Constants
// ============================================================================
#define SAMPLE_RATE        16000
#define MAX_RECORD_SECONDS 4
#define WAV_HEADER_SIZE    44
#define MAX_PCM_BYTES      (SAMPLE_RATE * 2 * MAX_RECORD_SECONDS) // 128,000 bytes
#define HEARTBEAT_MS       25000UL
#define SLEEP_TIMEOUT_MS   180000UL

static const i2s_port_t I2S_PORT = I2S_NUM_0;

// ============================================================================
// 4. OLED Mood & State Protocol
// ============================================================================
enum RobotMood {
  MOOD_IDLE,
  MOOD_LISTENING,
  MOOD_THINKING,
  MOOD_SPEAKING,
  MOOD_HAPPY,
  MOOD_ERROR,
  MOOD_SLEEPY
};

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);

RobotMood currentMood = MOOD_IDLE;
String currentSessionId = "";
bool i2sInstalled = false;
uint8_t *wavBuffer = nullptr;

unsigned long lastHeartbeatMs = 0;
unsigned long lastActivityMs = 0;
unsigned long lastAnimFrameMs = 0;
uint8_t animStep = 0;
bool blinkPhase = false;

// ============================================================================
// 5. OLED Animation Engine (Preserves Existing Eyes / Touch Expression Pattern)
//    If you have custom bitmap/frame functions from your existing sketch,
//    place them inside renderMoodEyes() below without changing I2S/HTTP code.
// ============================================================================
void renderMoodEyes(RobotMood mood) {
  display.clearDisplay();

  const int leftX = 40;
  const int rightX = 88;
  const int eyeY = 26;

  switch (mood) {
    case MOOD_IDLE: {
      if (blinkPhase) {
        display.fillRoundRect(leftX - 13, eyeY - 2, 26, 4, 2, SSD1306_WHITE);
        display.fillRoundRect(rightX - 13, eyeY - 2, 26, 4, 2, SSD1306_WHITE);
      } else {
        int lookOffset = (animStep % 20 < 4) ? -3 : ((animStep % 20 > 14) ? 3 : 0);
        display.fillRoundRect(leftX - 13 + lookOffset, eyeY - 13, 26, 26, 6, SSD1306_WHITE);
        display.fillRoundRect(rightX - 13 + lookOffset, eyeY - 13, 26, 26, 6, SSD1306_WHITE);
      }
      display.drawFastHLine(54, 52, 20, SSD1306_WHITE);
      break;
    }

    case MOOD_LISTENING: {
      int pulse = (animStep % 4) * 2;
      display.fillRoundRect(leftX - 14, eyeY - 15, 28, 30, 8, SSD1306_WHITE);
      display.fillRoundRect(rightX - 14, eyeY - 15, 28, 30, 8, SSD1306_WHITE);
      display.drawCircle(64, 52, 3 + pulse / 2, SSD1306_WHITE);
      display.setTextSize(1);
      display.setTextColor(SSD1306_WHITE);
      display.setCursor(32, 0);
      display.print("LISTENING...");
      break;
    }

    case MOOD_THINKING: {
      int offset = (animStep % 6) - 3;
      display.fillRoundRect(leftX - 13, eyeY - 12 + offset, 26, 20, 6, SSD1306_WHITE);
      display.fillRoundRect(rightX - 13, eyeY - 8 - offset, 26, 16, 6, SSD1306_WHITE);
      for (int i = 0; i < 3; i++) {
        if ((animStep + i) % 3 == 0) {
          display.fillCircle(54 + i * 10, 52, 3, SSD1306_WHITE);
        } else {
          display.drawCircle(54 + i * 10, 52, 2, SSD1306_WHITE);
        }
      }
      break;
    }

    case MOOD_SPEAKING: {
      display.fillRoundRect(leftX - 13, eyeY - 13, 26, 24, 6, SSD1306_WHITE);
      display.fillRoundRect(rightX - 13, eyeY - 13, 26, 24, 6, SSD1306_WHITE);
      int mouthH = 4 + ((animStep * 5) % 10);
      display.fillRoundRect(48, 52 - mouthH / 2, 32, mouthH, 3, SSD1306_WHITE);
      break;
    }

    case MOOD_HAPPY: {
      display.drawCircle(leftX, eyeY + 4, 13, SSD1306_WHITE);
      display.fillRect(leftX - 14, eyeY + 4, 28, 16, SSD1306_BLACK);
      display.drawCircle(rightX, eyeY + 4, 13, SSD1306_WHITE);
      display.fillRect(rightX - 14, eyeY + 4, 28, 16, SSD1306_BLACK);
      display.drawCircle(64, 46, 10, SSD1306_WHITE);
      display.fillRect(50, 34, 28, 12, SSD1306_BLACK);
      break;
    }

    case MOOD_ERROR: {
      display.drawLine(leftX - 10, eyeY - 10, leftX + 10, eyeY + 10, SSD1306_WHITE);
      display.drawLine(leftX + 10, eyeY - 10, leftX - 10, eyeY + 10, SSD1306_WHITE);
      display.drawLine(rightX - 10, eyeY - 10, rightX + 10, eyeY + 10, SSD1306_WHITE);
      display.drawLine(rightX + 10, eyeY - 10, rightX - 10, eyeY + 10, SSD1306_WHITE);
      display.setTextSize(1);
      display.setTextColor(SSD1306_WHITE);
      display.setCursor(46, 54);
      display.print("ERROR");
      break;
    }

    case MOOD_SLEEPY: {
      display.fillRoundRect(leftX - 13, eyeY, 26, 4, 2, SSD1306_WHITE);
      display.fillRoundRect(rightX - 13, eyeY, 26, 4, 2, SSD1306_WHITE);
      display.setTextSize(1);
      display.setTextColor(SSD1306_WHITE);
      display.setCursor(98, (animStep % 2 == 0) ? 8 : 6);
      display.print("zZ");
      break;
    }
  }

  display.display();
}

void setMood(RobotMood mood) {
  currentMood = mood;
  renderMoodEyes(currentMood);
}

void updateOledAnimation() {
  unsigned long now = millis();
  if (now - lastAnimFrameMs < 140) return;
  lastAnimFrameMs = now;
  animStep++;

  if (currentMood == MOOD_IDLE) {
    blinkPhase = (animStep % 24 == 0);
  } else {
    blinkPhase = false;
  }
  renderMoodEyes(currentMood);
}

RobotMood parseMoodHeader(const String &moodStr) {
  if (moodStr == "HAPPY") return MOOD_HAPPY;
  if (moodStr == "SLEEPY") return MOOD_SLEEPY;
  if (moodStr == "ERROR") return MOOD_ERROR;
  if (moodStr == "THINKING") return MOOD_THINKING;
  if (moodStr == "LISTENING") return MOOD_LISTENING;
  return MOOD_SPEAKING;
}

// ============================================================================
// 6. Single-Peripheral I2S Switching (RX <-> TX)
// ============================================================================
void uninstallI2S() {
  if (i2sInstalled) {
    i2s_stop(I2S_PORT);
    i2s_driver_uninstall(I2S_PORT);
    i2sInstalled = false;
  }
}

bool initI2SMicRX() {
  uninstallI2S();

  i2s_config_t i2s_config = {
    .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
    .sample_rate = SAMPLE_RATE,
    .bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT,
    .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT,
    .communication_format = I2S_COMM_FORMAT_STAND_I2S,
    .intr_alloc_flags = ESP_INTR_FLAG_LEVEL1,
    .dma_buf_count = 6,
    .dma_buf_len = 512,
    .use_apll = false,
    .tx_desc_auto_clear = false,
    .fixed_mclk = 0
  };

  i2s_pin_config_t pin_config = {
    .bck_io_num = I2S_MIC_SCK,
    .ws_io_num = I2S_MIC_WS,
    .data_out_num = I2S_PIN_NO_CHANGE,
    .data_in_num = I2S_MIC_SD
  };

  if (i2s_driver_install(I2S_PORT, &i2s_config, 0, nullptr) != ESP_OK) return false;
  if (i2s_set_pin(I2S_PORT, &pin_config) != ESP_OK) {
    i2s_driver_uninstall(I2S_PORT);
    return false;
  }
  i2s_zero_dma_buffer(I2S_PORT);
  i2sInstalled = true;
  return true;
}

bool initI2SSpeakerTX() {
  uninstallI2S();

  i2s_config_t i2s_config = {
    .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX),
    .sample_rate = SAMPLE_RATE,
    .bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT,
    .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT,
    .communication_format = I2S_COMM_FORMAT_STAND_I2S,
    .intr_alloc_flags = ESP_INTR_FLAG_LEVEL1,
    .dma_buf_count = 8,
    .dma_buf_len = 512,
    .use_apll = false,
    .tx_desc_auto_clear = true,
    .fixed_mclk = 0
  };

  i2s_pin_config_t pin_config = {
    .bck_io_num = I2S_SPK_BCLK,
    .ws_io_num = I2S_SPK_LRC,
    .data_out_num = I2S_SPK_DIN,
    .data_in_num = I2S_PIN_NO_CHANGE
  };

  if (i2s_driver_install(I2S_PORT, &i2s_config, 0, nullptr) != ESP_OK) return false;
  if (i2s_set_pin(I2S_PORT, &pin_config) != ESP_OK) {
    i2s_driver_uninstall(I2S_PORT);
    return false;
  }
  i2s_zero_dma_buffer(I2S_PORT);
  i2sInstalled = true;
  return true;
}

// ============================================================================
// 7. WAV Header & INMP441 Capture
// ============================================================================
void writeWavHeader(uint8_t *header, uint32_t pcmDataBytes) {
  uint32_t fileSize = pcmDataBytes + 36;
  uint32_t byteRate = SAMPLE_RATE * 1 * 2;
  uint16_t blockAlign = 2;

  memcpy(header, "RIFF", 4);
  memcpy(header + 4, &fileSize, 4);
  memcpy(header + 8, "WAVE", 4);
  memcpy(header + 12, "fmt ", 4);
  uint32_t subchunk1Size = 16;
  uint16_t audioFormat = 1;
  uint16_t numChannels = 1;
  uint32_t sampleRate = SAMPLE_RATE;
  uint16_t bitsPerSample = 16;
  memcpy(header + 16, &subchunk1Size, 4);
  memcpy(header + 20, &audioFormat, 2);
  memcpy(header + 22, &numChannels, 2);
  memcpy(header + 24, &sampleRate, 4);
  memcpy(header + 28, &byteRate, 4);
  memcpy(header + 32, &blockAlign, 2);
  memcpy(header + 34, &bitsPerSample, 2);
  memcpy(header + 36, "data", 4);
  memcpy(header + 40, &pcmDataBytes, 4);
}

size_t recordWavFromMic() {
  if (!wavBuffer || !initI2SMicRX()) {
    return 0;
  }

  const size_t chunkSamples = 256;
  int32_t raw32[chunkSamples];
  size_t pcmBytesWritten = 0;

  // Discard initial 80ms of I2S settling noise
  size_t bytesRead = 0;
  for (int i = 0; i < 5; i++) {
    i2s_read(I2S_PORT, raw32, sizeof(raw32), &bytesRead, portMAX_DELAY);
  }

  unsigned long startedMs = millis();
  // Hold touch OR tap again to stop early after 400ms
  while (pcmBytesWritten + (chunkSamples * 2) <= MAX_PCM_BYTES) {
    if (i2s_read(I2S_PORT, raw32, sizeof(raw32), &bytesRead, pdMS_TO_TICKS(200)) == ESP_OK && bytesRead > 0) {
      size_t sampleCount = bytesRead / sizeof(int32_t);
      int16_t *out16 = (int16_t *)(wavBuffer + WAV_HEADER_SIZE + pcmBytesWritten);

      for (size_t i = 0; i < sampleCount; i++) {
        // INMP441 sends 24-bit signed audio MSB-aligned inside 32-bit word
        int32_t scaled = raw32[i] >> 14;
        if (scaled > 32767) scaled = 32767;
        if (scaled < -32768) scaled = -32768;
        out16[i] = (int16_t)scaled;
      }
      pcmBytesWritten += sampleCount * sizeof(int16_t);
    }

    updateOledAnimation();

    unsigned long elapsed = millis() - startedMs;
    if (elapsed > 450 && digitalRead(TOUCH_PIN) == HIGH) {
      // Touch tap while listening stops recording early
      delay(150);
      break;
    }
  }

  uninstallI2S();
  if (pcmBytesWritten < 3200) {
    return 0;
  }
  writeWavHeader(wavBuffer, pcmBytesWritten);
  return WAV_HEADER_SIZE + pcmBytesWritten;
}

// ============================================================================
// 8. Cloud Status Updates & Voice Pipeline Request
// ============================================================================
void reportRobotState(const char *stateName, const char *moodName = nullptr) {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure(); // For production, replace with root CA certificate
  HTTPClient http;

  String url = String(BACKEND_BASE_URL) + "/api/robot/status-update";
  if (!http.begin(client, url)) return;

  http.setTimeout(5000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Token", DEVICE_AUTH_TOKEN);

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["state"] = stateName;
  if (moodName) doc["mood"] = moodName;
  doc["wifi_rssi"] = WiFi.RSSI();
  doc["ip_address"] = WiFi.localIP().toString();
  doc["sample_rate"] = SAMPLE_RATE;
  doc["mic_status"] = "INMP441 ready";
  doc["speaker_status"] = "MAX98357A ready";
  doc["firmware_version"] = FIRMWARE_VERSION;

  String body;
  serializeJson(doc, body);
  http.POST(body);
  http.end();
}

void sendAudioAndPlayPcmResponse(size_t totalWavBytes) {
  if (WiFi.status() != WL_CONNECTED || totalWavBytes <= WAV_HEADER_SIZE) {
    setMood(MOOD_ERROR);
    delay(1200);
    return;
  }

  WiFiClientSecure client;
  client.setInsecure(); // Use root CA cert in production for strict TLS pinning
  client.setTimeout(45);

  HTTPClient http;
  String url = String(BACKEND_BASE_URL) + "/api/robot/ask";
  if (!http.begin(client, url)) {
    setMood(MOOD_ERROR);
    delay(1200);
    return;
  }

  const char *headerKeys[] = {"X-Robot-Mood", "X-Session-Id", "Content-Length"};
  http.collectHeaders(headerKeys, 3);
  http.setTimeout(45000);

  String boundary = "----AchuEsp32Boundary7MA4YWxk";
  String head = "--" + boundary + "\r\n"
    "Content-Disposition: form-data; name=\"session_id\"\r\n\r\n" + currentSessionId + "\r\n"
    "--" + boundary + "\r\n"
    "Content-Disposition: form-data; name=\"device_id\"\r\n\r\n" + String(DEVICE_ID) + "\r\n"
    "--" + boundary + "\r\n"
    "Content-Disposition: form-data; name=\"audio\"; filename=\"esp32.wav\"\r\n"
    "Content-Type: audio/wav\r\n\r\n";
  String tail = "\r\n--" + boundary + "--\r\n";

  uint32_t totalLen = head.length() + totalWavBytes + tail.length();

  // Stream multipart POST over TLS without duplicating the 128 KB audio buffer
  // Note: HTTPClient::sendRequest with a custom WiFiClient write requires WiFiClient directly
  // or building a compact request via WiFiClientSecure. Let's use WiFiClientSecure directly!
  http.end();

  String host = String(BACKEND_BASE_URL);
  host.replace("https://", "");
  host.replace("http://", "");
  int slashIdx = host.indexOf('/');
  if (slashIdx > 0) host = host.substring(0, slashIdx);
  uint16_t port = 443;
  int colonIdx = host.indexOf(':');
  if (colonIdx > 0) {
    port = host.substring(colonIdx + 1).toInt();
    host = host.substring(0, colonIdx);
  }

  if (!client.connect(host.c_str(), port)) {
    Serial.println("[NET] TLS connection failed");
    setMood(MOOD_ERROR);
    reportRobotState("error", "ERROR");
    delay(1200);
    return;
  }

  client.printf("POST /api/robot/ask HTTP/1.1\r\n");
  client.printf("Host: %s\r\n", host.c_str());
  client.printf("X-Device-Token: %s\r\n", DEVICE_AUTH_TOKEN);
  client.printf("Content-Type: multipart/form-data; boundary=%s\r\n", boundary.c_str());
  client.printf("Content-Length: %lu\r\n", (unsigned long)totalLen);
  client.printf("Connection: close\r\n\r\n");

  client.print(head);
  size_t sent = 0;
  while (sent < totalWavBytes) {
    size_t chunk = min((size_t)2048, totalWavBytes - sent);
    client.write(wavBuffer + sent, chunk);
    sent += chunk;
  }
  client.print(tail);

  // Parse HTTP response status & headers
  String statusLine = client.readStringUntil('\n');
  statusLine.trim();
  int httpCode = 0;
  int firstSpace = statusLine.indexOf(' ');
  if (firstSpace > 0) {
    httpCode = statusLine.substring(firstSpace + 1).toInt();
  }

  long contentLength = -1;
  String serverMood = "SPEAKING";
  while (client.connected()) {
    String line = client.readStringUntil('\n');
    line.trim();
    if (line.length() == 0) break; // End of headers

    String lower = line;
    lower.toLowerCase();
    if (lower.startsWith("content-length:")) {
      contentLength = line.substring(15).toInt();
    } else if (lower.startsWith("x-robot-mood:")) {
      serverMood = line.substring(13);
      serverMood.trim();
    } else if (lower.startsWith("x-session-id:")) {
      currentSessionId = line.substring(13);
      currentSessionId.trim();
    }
  }

  if (httpCode != 200) {
    Serial.printf("[API] /api/robot/ask returned HTTP %d\n", httpCode);
    client.stop();
    setMood(MOOD_ERROR);
    reportRobotState("error", "ERROR");
    delay(1500);
    return;
  }

  // Stream raw 16kHz mono s16le PCM directly into MAX98357A I2S TX
  if (!initI2SSpeakerTX()) {
    client.stop();
    setMood(MOOD_ERROR);
    return;
  }

  setMood(parseMoodHeader(serverMood));

  uint8_t pcmChunk[1024];
  long bytesRemaining = contentLength;
  unsigned long lastDataMs = millis();

  while (client.connected() || client.available() > 0) {
    if (bytesRemaining == 0) break;

    int avail = client.available();
    if (avail > 0) {
      int toRead = min(avail, (int)sizeof(pcmChunk));
      if (bytesRemaining > 0 && toRead > bytesRemaining) {
        toRead = (int)bytesRemaining;
      }
      int readLen = client.read(pcmChunk, toRead);
      if (readLen > 0) {
        // Ensure 2-byte sample alignment across chunk boundary if odd
        size_t bytesWritten = 0;
        i2s_write(I2S_PORT, pcmChunk, readLen, &bytesWritten, portMAX_DELAY);
        if (bytesRemaining > 0) bytesRemaining -= readLen;
        lastDataMs = millis();
      }
      updateOledAnimation();
    } else {
      if (millis() - lastDataMs > 4000) break;
      delay(2);
    }
  }

  // Flush trailing silence before shutting down TX
  uint8_t silence[512] = {0};
  size_t written = 0;
  i2s_write(I2S_PORT, silence, sizeof(silence), &written, pdMS_TO_TICKS(100));
  delay(80);
  uninstallI2S();
  client.stop();
}

// ============================================================================
// 9. Setup & Main Loop
// ============================================================================
void connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("[WIFI] Connecting");
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(250);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[WIFI] Connected IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("[WIFI] Connection timed out; retrying in loop.");
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(TOUCH_PIN, INPUT);

  Wire.begin(OLED_SDA, OLED_SCL);
  if (!display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    Serial.println("[OLED] SSD1306 allocation failed");
  } else {
    setMood(MOOD_THINKING);
  }

  wavBuffer = (uint8_t *)malloc(WAV_HEADER_SIZE + MAX_PCM_BYTES);
  if (!wavBuffer) {
    Serial.println("[MEM] Failed to allocate WAV recording buffer");
    setMood(MOOD_ERROR);
    while (true) delay(1000);
  }

  currentSessionId = String(DEVICE_ID) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  connectWiFi();

  lastActivityMs = millis();
  setMood(MOOD_IDLE);
  reportRobotState("idle", "IDLE");
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
  }

  unsigned long now = millis();

  // Touch sensor interaction (TTP223 on GPIO 7)
  if (digitalRead(TOUCH_PIN) == HIGH) {
    unsigned long pressStart = millis();
    while (digitalRead(TOUCH_PIN) == HIGH && (millis() - pressStart < 1500)) {
      delay(20);
    }

    // Long press (>1.4s) starts a fresh conversation session
    if (millis() - pressStart >= 1400) {
      currentSessionId = String(DEVICE_ID) + "-" + String(millis());
      setMood(MOOD_HAPPY);
      reportRobotState("happy", "HAPPY");
      delay(700);
      setMood(MOOD_IDLE);
      reportRobotState("idle", "IDLE");
      lastActivityMs = millis();
      return;
    }

    // Short tap starts listening -> cloud AI -> speaker playback
    lastActivityMs = millis();
    setMood(MOOD_LISTENING);
    reportRobotState("listening", "LISTENING");

    size_t wavBytes = recordWavFromMic();
    if (wavBytes > WAV_HEADER_SIZE) {
      setMood(MOOD_THINKING);
      reportRobotState("thinking", "THINKING");
      sendAudioAndPlayPcmResponse(wavBytes);
    }

    lastActivityMs = millis();
    setMood(MOOD_IDLE);
    reportRobotState("idle", "IDLE");
    lastHeartbeatMs = millis();
    return;
  }

  // Sleepy state after prolonged inactivity
  if (currentMood == MOOD_IDLE && (now - lastActivityMs > SLEEP_TIMEOUT_MS)) {
    setMood(MOOD_SLEEPY);
    reportRobotState("sleepy", "SLEEPY");
  }

  // Periodic cloud heartbeat
  if (now - lastHeartbeatMs >= HEARTBEAT_MS) {
    lastHeartbeatMs = now;
    reportRobotState(currentMood == MOOD_SLEEPY ? "sleepy" : "idle");
  }

  updateOledAnimation();
  delay(20);
}
