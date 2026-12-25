/*
 * ============================================================================
 * ULTRON AI — ESP32-S3 V4 Deskbot Firmware (GC9A01A 240x240 Round TFT)
 * ============================================================================
 * Hardware Pin Assignments (ESP32-S3):
 *   GC9A01A 240x240 Round Color TFT (SPI):
 *     - SCLK = GPIO 12
 *     - MOSI = GPIO 11
 *     - DC   = GPIO 9
 *     - CS   = GPIO 10
 *     - RST  = GPIO 8
 *
 *   INMP441 Microphone (Shared Full-Duplex I2S0 RX):
 *     - SD   = GPIO 16
 *     - WS   = GPIO 13 (shared)
 *     - BCLK = GPIO 14 (shared)
 *     - L/R  = GND, VDD = 3.3V, GND = GND
 *
 *   MAX98357A Amplifier (Shared Full-Duplex I2S0 TX):
 *     - DIN  = GPIO 17
 *     - WS   = GPIO 13 (shared)
 *     - BCLK = GPIO 14 (shared)
 *     - VIN  = 5V, GND = Common GND
 *
 *   TTP223 Touch Sensor:
 *     - OUT  = GPIO 7
 *
 * Deskbot Features:
 *   - Touch-to-talk voice pipeline -> HTTPS /api/robot/ask -> raw 16kHz PCM
 *   - 17 expressive faces + listening/thinking/speaking/error states
 *   - 8 visual extras (hearts, question, exclaim, sweat, zzz, notes, blush, none)
 *   - 5 dance party eye animations (Robo Boogie, Happy Bounce, Moon Sway, Surprise me, Stop)
 *   - "Say Something" remote TTS via /api/robot/device-tts -> MAX98357A speaker
 *   - Cloud command polling (/api/robot/commands/next) + Telemetry (/api/robot/status-update)
 *   - Built-in local web UI at http://ultron.local (mDNS) and http://<ESP-IP>/
 *
 * Required Arduino Libraries:
 *   - Adafruit GFX Library
 *   - Adafruit GC9A01A
 *   (WiFi, WiFiClientSecure, HTTPClient, WebServer, ESPmDNS, SPI, driver/i2s are built-in)
 * ============================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_GC9A01A.h>
#include "driver/i2s.h"

// ======================================================
//                  ULTRON AI CONFIGURATION
// ======================================================
// Optional local secrets.h (gitignored) overrides defaults below automatically
#if __has_include("secrets.h")
#include "secrets.h"
#endif

#ifndef ULTRON_WIFI_SSID
#define ULTRON_WIFI_SSID     "YOUR_NEW_WIFI_NAME"
#endif
#ifndef ULTRON_WIFI_PASSWORD
#define ULTRON_WIFI_PASSWORD "YOUR_NEW_WIFI_PASSWORD"
#endif
#ifndef ULTRON_DEVICE_TOKEN
#define ULTRON_DEVICE_TOKEN  "YOUR_NEW_DEVICE_TOKEN"
#endif

const char* WIFI_SSID     = ULTRON_WIFI_SSID;
const char* WIFI_PASSWORD = ULTRON_WIFI_PASSWORD;

const char* BACKEND_URL         = "https://ultron-ai-backend-78g2.onrender.com";
const char* AUDIO_ENDPOINT      = "/api/robot/ask";
const char* DEVICE_TTS_ENDPOINT = "/api/robot/device-tts";
const char* STATUS_ENDPOINT     = "/api/robot/status-update";
const char* COMMANDS_ENDPOINT   = "/api/robot/commands/next";

const char* DEVICE_TOKEN     = ULTRON_DEVICE_TOKEN;
const char* DEVICE_ID        = "ultron-esp32-01";
const char* SESSION_ID       = "ultron-esp32-01";
const char* MDNS_HOSTNAME    = "ultron";
const char* FIRMWARE_VERSION = "4.1.0-s3";

// ======================================================
//                       GPIO PINS
// ======================================================

// GC9A01A 240x240 Round TFT
#define TFT_SCLK 12
#define TFT_MOSI 11
#define TFT_DC    9
#define TFT_CS   10
#define TFT_RST   8

// INMP441 microphone
#define MIC_SD 16

// MAX98357A amplifier
#define SPK_DIN 17

// Shared I2S clocks
#define I2S_WS   13
#define I2S_BCLK 14

// Touch sensor
#define TOUCH_PIN 7

// ======================================================
//                       AUDIO
// ======================================================

#define SAMPLE_RATE    16000
#define RECORD_SECONDS 3
#define SAMPLE_COUNT   (SAMPLE_RATE * RECORD_SECONDS)
#define I2S_PORT       I2S_NUM_0
#define AUDIO_CHUNK    256

// Timing intervals (ms)
#define HEARTBEAT_INTERVAL_MS    20000UL
#define COMMAND_POLL_INTERVAL_MS 4000UL
#define BLINK_INTERVAL_MS        4200UL
#define DANCE_FRAME_INTERVAL_MS  260UL

// ======================================================
//                  COLOR PALETTE (RGB565)
// ======================================================

#define COL_BLACK   0x0000
#define COL_WHITE   0xFFFF
#define COL_MINT    0x6F76  // Glowing deskbot mint (#6EE7B7)
#define COL_CYAN    0x3EFE  // Electric cyan
#define COL_BLUE    0x3B5F  // Soft Ultron blue
#define COL_LAVENDER 0xDE3F // Soft lavender (#DFC5FE)
#define COL_PINK    0xFB36  // Warm heart pink
#define COL_RED     0xF9E7  // Vibrant coral red
#define COL_YELLOW  0xFEE6  // Warm golden amber
#define COL_GREEN   0x47EC  // Listening emerald
#define COL_BLUSH   0xFA30  // Cheek blush rose
#define COL_TEAR    0x5EFF  // Cry/sweat aqua

// ======================================================
//                       OBJECTS & STATE
// ======================================================

Adafruit_GC9A01A display(TFT_CS, TFT_DC, TFT_RST);
WebServer localServer(80);

enum UltronState {
  STARTING,
  CONNECTING,
  IDLE,
  LISTENING,
  PROCESSING,
  SPEAKING,
  DANCING,
  ERROR_STATE
};

enum FaceExpression {
  FACE_NEUTRAL,
  FACE_HAPPY,
  FACE_SAD,
  FACE_ANGRY,
  FACE_SURPRISED,
  FACE_SLEEPY,
  FACE_LOVE,
  FACE_WINK,
  FACE_CURIOUS,
  FACE_HEARTS,
  FACE_STARS,
  FACE_LAUGHING,
  FACE_CRYING,
  FACE_DIZZY,
  FACE_SQUINT,
  FACE_EYEROLL,
  FACE_GLITCH,
  FACE_LISTENING,
  FACE_THINKING,
  FACE_SPEAKING,
  FACE_ERROR
};

enum ExtraEffect {
  EXTRA_NONE,
  EXTRA_HEARTS,
  EXTRA_QUESTION,
  EXTRA_EXCLAIM,
  EXTRA_SWEAT,
  EXTRA_ZZZ,
  EXTRA_NOTES,
  EXTRA_BLUSH
};

enum DanceMode {
  DANCE_STOP,
  DANCE_ROBO_BOOGIE,
  DANCE_HAPPY_BOUNCE,
  DANCE_MOON_SWAY,
  DANCE_SURPRISE_ME
};

UltronState currentState = STARTING;
FaceExpression activeFace = FACE_NEUTRAL;
ExtraEffect activeExtra = EXTRA_NONE;
DanceMode activeDance = DANCE_STOP;
uint16_t activeEyeColor = COL_MINT;

bool busy = false;
unsigned long lastHeartbeatMs = 0;
unsigned long lastCommandPollMs = 0;
unsigned long lastBlinkMs = 0;
unsigned long lastDanceFrameMs = 0;
uint16_t animFrame = 0;

// Deferred say text queued from local web UI so HTTP handler returns immediately
String pendingSayText = "";

// ======================================================
//                  NAME <-> ENUM HELPERS
// ======================================================

String faceToName(FaceExpression f) {
  switch (f) {
    case FACE_HAPPY:     return "happy";
    case FACE_SAD:       return "sad";
    case FACE_ANGRY:     return "angry";
    case FACE_SURPRISED: return "surprised";
    case FACE_SLEEPY:    return "sleepy";
    case FACE_LOVE:      return "love";
    case FACE_WINK:      return "wink";
    case FACE_CURIOUS:   return "curious";
    case FACE_HEARTS:    return "hearts";
    case FACE_STARS:     return "stars";
    case FACE_LAUGHING:  return "laughing";
    case FACE_CRYING:    return "crying";
    case FACE_DIZZY:     return "dizzy";
    case FACE_SQUINT:    return "squint";
    case FACE_EYEROLL:   return "eyeroll";
    case FACE_GLITCH:    return "glitch";
    case FACE_LISTENING: return "listening";
    case FACE_THINKING:  return "thinking";
    case FACE_SPEAKING:  return "speaking";
    case FACE_ERROR:     return "error";
    default:             return "neutral";
  }
}

FaceExpression parseFaceName(String s) {
  s.toLowerCase();
  s.trim();
  if (s == "happy")     return FACE_HAPPY;
  if (s == "sad")       return FACE_SAD;
  if (s == "angry")     return FACE_ANGRY;
  if (s == "surprised") return FACE_SURPRISED;
  if (s == "sleepy")    return FACE_SLEEPY;
  if (s == "love")      return FACE_LOVE;
  if (s == "wink")      return FACE_WINK;
  if (s == "curious")   return FACE_CURIOUS;
  if (s == "hearts")    return FACE_HEARTS;
  if (s == "stars")     return FACE_STARS;
  if (s == "laughing")  return FACE_LAUGHING;
  if (s == "crying")    return FACE_CRYING;
  if (s == "dizzy")     return FACE_DIZZY;
  if (s == "squint")    return FACE_SQUINT;
  if (s == "eyeroll")   return FACE_EYEROLL;
  if (s == "glitch")    return FACE_GLITCH;
  if (s == "listening") return FACE_LISTENING;
  if (s == "thinking")  return FACE_THINKING;
  if (s == "speaking")  return FACE_SPEAKING;
  if (s == "error")     return FACE_ERROR;
  return FACE_NEUTRAL;
}

String extraToName(ExtraEffect e) {
  switch (e) {
    case EXTRA_HEARTS:   return "hearts";
    case EXTRA_QUESTION: return "question";
    case EXTRA_EXCLAIM:  return "exclaim";
    case EXTRA_SWEAT:    return "sweat";
    case EXTRA_ZZZ:      return "zzz";
    case EXTRA_NOTES:    return "notes";
    case EXTRA_BLUSH:    return "blush";
    default:             return "none";
  }
}

ExtraEffect parseExtraName(String s) {
  s.toLowerCase();
  s.trim();
  if (s == "hearts")   return EXTRA_HEARTS;
  if (s == "question") return EXTRA_QUESTION;
  if (s == "exclaim")  return EXTRA_EXCLAIM;
  if (s == "sweat")    return EXTRA_SWEAT;
  if (s == "zzz")      return EXTRA_ZZZ;
  if (s == "notes")    return EXTRA_NOTES;
  if (s == "blush")    return EXTRA_BLUSH;
  return EXTRA_NONE;
}

String danceToName(DanceMode d) {
  switch (d) {
    case DANCE_ROBO_BOOGIE:  return "robo_boogie";
    case DANCE_HAPPY_BOUNCE: return "happy_bounce";
    case DANCE_MOON_SWAY:    return "moon_sway";
    case DANCE_SURPRISE_ME:  return "surprise_me";
    default:                 return "stop";
  }
}

DanceMode parseDanceName(String s) {
  s.toLowerCase();
  s.trim();
  if (s == "robo_boogie"  || s == "robo boogie")  return DANCE_ROBO_BOOGIE;
  if (s == "happy_bounce" || s == "happy bounce") return DANCE_HAPPY_BOUNCE;
  if (s == "moon_sway"    || s == "moon sway")    return DANCE_MOON_SWAY;
  if (s == "surprise_me"  || s == "surprise me")  return DANCE_SURPRISE_ME;
  return DANCE_STOP;
}

uint16_t defaultColorForFace(FaceExpression f) {
  switch (f) {
    case FACE_ANGRY:
    case FACE_ERROR:     return COL_RED;
    case FACE_LOVE:
    case FACE_HEARTS:    return COL_PINK;
    case FACE_STARS:
    case FACE_THINKING:  return COL_YELLOW;
    case FACE_SAD:
    case FACE_CRYING:    return COL_BLUE;
    case FACE_LISTENING: return COL_GREEN;
    case FACE_SPEAKING:  return COL_CYAN;
    case FACE_SLEEPY:
    case FACE_DIZZY:     return COL_LAVENDER;
    default:             return COL_MINT;
  }
}

uint16_t hexToRgb565(String hexStr) {
  hexStr.trim();
  if (hexStr.startsWith("#")) hexStr = hexStr.substring(1);
  if (hexStr.length() != 6) return COL_MINT;
  long rgb = strtol(hexStr.c_str(), nullptr, 16);
  uint8_t r = (rgb >> 16) & 0xFF;
  uint8_t g = (rgb >> 8) & 0xFF;
  uint8_t b = rgb & 0xFF;
  return display.color565(r, g, b);
}

// ======================================================
//           VECTOR SHAPE HELPERS (240x240 TFT)
// ======================================================

void drawHeart(int cx, int cy, int r, uint16_t color) {
  display.fillCircle(cx - r / 2, cy - r / 3, r / 2 + 1, color);
  display.fillCircle(cx + r / 2, cy - r / 3, r / 2 + 1, color);
  display.fillTriangle(
    cx - r - 1, cy - r / 5,
    cx + r + 1, cy - r / 5,
    cx,         cy + r + 2,
    color
  );
}

void drawStar4(int cx, int cy, int r, uint16_t color) {
  int inner = r / 3;
  display.fillTriangle(cx, cy - r, cx - inner, cy, cx + inner, cy, color);
  display.fillTriangle(cx, cy + r, cx - inner, cy, cx + inner, cy, color);
  display.fillTriangle(cx - r, cy, cx, cy - inner, cx, cy + inner, color);
  display.fillTriangle(cx + r, cy, cx, cy - inner, cx, cy + inner, color);
}

void drawThickLine(int x0, int y0, int x1, int y1, uint16_t color) {
  display.drawLine(x0, y0, x1, y1, color);
  display.drawLine(x0, y0 + 1, x1, y1 + 1, color);
  display.drawLine(x0 + 1, y0, x1 + 1, y1, color);
  display.drawLine(x0, y0 - 1, x1, y1 - 1, color);
}

// ======================================================
//                  EXTRAS OVERLAY RENDERER
// ======================================================

void drawExtraOverlay(ExtraEffect extra, int phase) {
  int bob = (phase % 2 == 0) ? 0 : -4;
  switch (extra) {
    case EXTRA_HEARTS:
      drawHeart(52, 66 + bob, 9, COL_PINK);
      drawHeart(188, 60 - bob, 11, COL_PINK);
      break;

    case EXTRA_QUESTION:
      display.setTextSize(3);
      display.setTextColor(COL_YELLOW);
      display.setCursor(176, 46 + bob);
      display.print("?");
      break;

    case EXTRA_EXCLAIM:
      display.setTextSize(3);
      display.setTextColor(COL_RED);
      display.setCursor(182, 46 + bob);
      display.print("!");
      break;

    case EXTRA_SWEAT:
      display.fillTriangle(184, 54 + bob, 175, 72 + bob, 193, 72 + bob, COL_TEAR);
      display.fillCircle(184, 74 + bob, 9, COL_TEAR);
      break;

    case EXTRA_ZZZ:
      display.setTextColor(COL_LAVENDER);
      display.setTextSize(2);
      display.setCursor(164, 58 + bob);
      display.print("z");
      display.setTextSize(3);
      display.setCursor(180, 40 - bob);
      display.print("Z");
      break;

    case EXTRA_NOTES:
      display.fillCircle(52, 72 + bob, 6, COL_CYAN);
      display.fillRect(56, 48 + bob, 3, 24, COL_CYAN);
      display.fillRect(56, 48 + bob, 14, 4, COL_CYAN);
      display.fillCircle(184, 68 - bob, 6, COL_LAVENDER);
      display.fillRect(188, 44 - bob, 3, 24, COL_LAVENDER);
      display.fillRect(188, 44 - bob, 13, 4, COL_LAVENDER);
      break;

    case EXTRA_BLUSH:
      display.fillRoundRect(46, 142, 28, 12, 6, COL_BLUSH);
      display.fillRoundRect(166, 142, 28, 12, 6, COL_BLUSH);
      break;

    case EXTRA_NONE:
    default:
      break;
  }
}

// ======================================================
//                  17+ FACIAL EXPRESSIONS
// ======================================================

void renderFace(
  FaceExpression face,
  uint16_t color,
  ExtraEffect extra = EXTRA_NONE,
  int dx = 0,
  int dy = 0,
  int phase = 0
) {
  display.fillScreen(COL_BLACK);

  int lx = 80 + dx;
  int rx = 160 + dx;
  int ey = 114 + dy;

  switch (face) {
    case FACE_NEUTRAL:
      display.fillRoundRect(lx - 24, ey - 18, 48, 36, 13, color);
      display.fillRoundRect(rx - 24, ey - 18, 48, 36, 13, color);
      break;

    case FACE_HAPPY:
      // Signature glowing curved happy eyes (like EMO/Ultron reference)
      display.fillRoundRect(lx - 26, ey - 14, 52, 30, 14, color);
      display.fillRoundRect(rx - 26, ey - 14, 52, 30, 14, color);
      display.fillCircle(lx, ey + 24, 24, COL_BLACK);
      display.fillCircle(rx, ey + 24, 24, COL_BLACK);
      break;

    case FACE_SAD:
      display.fillRoundRect(lx - 23, ey - 10, 46, 26, 10, color);
      display.fillRoundRect(rx - 23, ey - 10, 46, 26, 10, color);
      // Slanted sad brows cut
      display.fillTriangle(lx - 28, ey - 20, lx + 28, ey - 20, lx - 28, ey + 2, COL_BLACK);
      display.fillTriangle(rx - 28, ey - 20, rx + 28, ey - 20, rx + 28, ey + 2, COL_BLACK);
      // Sad mouth
      drawThickLine(104 + dx, 174 + dy, 120 + dx, 164 + dy, color);
      drawThickLine(120 + dx, 164 + dy, 136 + dx, 174 + dy, color);
      break;

    case FACE_ANGRY:
      display.fillRoundRect(lx - 24, ey - 12, 48, 28, 7, color);
      display.fillRoundRect(rx - 24, ey - 12, 48, 28, 7, color);
      // Fierce angry brow slant cuts
      display.fillTriangle(lx - 28, ey - 20, lx + 30, ey - 20, lx + 30, ey + 4, COL_BLACK);
      display.fillTriangle(rx - 30, ey - 20, rx + 28, ey - 20, rx - 30, ey + 4, COL_BLACK);
      // Tense mouth
      drawThickLine(102 + dx, 170 + dy, 138 + dx, 170 + dy, color);
      break;

    case FACE_SURPRISED:
      display.fillCircle(lx, ey, 26, color);
      display.fillCircle(rx, ey, 26, color);
      display.fillCircle(lx, ey, 11, COL_BLACK);
      display.fillCircle(rx, ey, 11, COL_BLACK);
      display.drawCircle(120 + dx, 166 + dy, 10, color);
      display.drawCircle(120 + dx, 166 + dy, 9, color);
      break;

    case FACE_SLEEPY:
      display.fillRoundRect(lx - 25, ey - 3, 50, 9, 4, color);
      display.fillRoundRect(rx - 25, ey - 3, 50, 9, 4, color);
      break;

    case FACE_LOVE:
    case FACE_HEARTS:
      drawHeart(lx, ey, 22, color);
      drawHeart(rx, ey, 22, color);
      if (face == FACE_LOVE) {
        display.fillRoundRect(46 + dx, 146 + dy, 24, 10, 5, COL_BLUSH);
        display.fillRoundRect(170 + dx, 146 + dy, 24, 10, 5, COL_BLUSH);
      }
      break;

    case FACE_WINK:
      // Left eye open, right eye cheerful wink
      display.fillRoundRect(lx - 24, ey - 18, 48, 36, 13, color);
      display.fillRoundRect(rx - 25, ey - 10, 50, 22, 11, color);
      display.fillCircle(rx, ey + 18, 22, COL_BLACK);
      break;

    case FACE_CURIOUS:
      display.fillRoundRect(lx - 26, ey - 22, 52, 42, 15, color);
      display.fillRoundRect(rx - 20, ey - 8, 40, 24, 10, color);
      break;

    case FACE_STARS:
      drawStar4(lx, ey, 25, color);
      drawStar4(rx, ey, 25, color);
      break;

    case FACE_LAUGHING:
      drawThickLine(lx - 20, ey + 6, lx, ey - 12, color);
      drawThickLine(lx, ey - 12, lx + 20, ey + 6, color);
      drawThickLine(rx - 20, ey + 6, rx, ey - 12, color);
      drawThickLine(rx, ey - 12, rx + 20, ey + 6, color);
      // Big laughing open smile
      display.fillCircle(120 + dx, 158 + dy, 20, color);
      display.fillRect(96 + dx, 134 + dy, 48, 24, COL_BLACK);
      break;

    case FACE_CRYING:
      display.fillRoundRect(lx - 22, ey - 12, 44, 24, 10, color);
      display.fillRoundRect(rx - 22, ey - 12, 44, 24, 10, color);
      // Tear streams
      display.fillRoundRect(lx - 6, ey + 14, 12, 32 + (phase % 2) * 8, 5, COL_TEAR);
      display.fillRoundRect(rx - 6, ey + 14, 12, 32 + ((phase + 1) % 2) * 8, 5, COL_TEAR);
      break;

    case FACE_DIZZY: {
      int ox = (phase % 2 == 0) ? 5 : -5;
      display.drawCircle(lx, ey, 24, color);
      display.drawCircle(lx, ey, 23, color);
      display.drawCircle(lx + ox, ey, 13, color);
      display.fillCircle(lx - ox, ey, 5, color);
      display.drawCircle(rx, ey, 24, color);
      display.drawCircle(rx, ey, 23, color);
      display.drawCircle(rx - ox, ey, 13, color);
      display.fillCircle(rx + ox, ey, 5, color);
      break;
    }

    case FACE_SQUINT:
      // > < squint eyes
      drawThickLine(lx - 18, ey - 14, lx + 14, ey, color);
      drawThickLine(lx + 14, ey, lx - 18, ey + 14, color);
      drawThickLine(rx + 18, ey - 14, rx - 14, ey, color);
      drawThickLine(rx - 14, ey, rx + 18, ey + 14, color);
      break;

    case FACE_EYEROLL:
      display.fillCircle(lx, ey, 24, color);
      display.fillCircle(rx, ey, 24, color);
      display.fillCircle(lx, ey - 11, 10, COL_BLACK);
      display.fillCircle(rx, ey - 11, 10, COL_BLACK);
      break;

    case FACE_GLITCH:
      display.fillRect(lx - 26, ey - 16, 48, 11, COL_CYAN);
      display.fillRect(lx - 16, ey - 4,  50, 10, COL_PINK);
      display.fillRect(lx - 24, ey + 8,  44, 10, COL_RED);
      display.fillRect(rx - 20, ey - 16, 48, 11, COL_PINK);
      display.fillRect(rx - 28, ey - 4,  50, 10, COL_CYAN);
      display.fillRect(rx - 18, ey + 8,  44, 10, COL_MINT);
      break;

    case FACE_LISTENING:
      display.fillCircle(lx, ey, 26, color);
      display.fillCircle(rx, ey, 26, color);
      display.fillCircle(lx, ey, 10, COL_BLACK);
      display.fillCircle(rx, ey, 10, COL_BLACK);
      break;

    case FACE_THINKING:
      display.fillRoundRect(lx - 22, ey - 12, 44, 24, 10, color);
      display.fillRoundRect(rx - 20, ey - 6,  40, 16, 8,  color);
      display.fillCircle(104, 164, 4, color);
      display.fillCircle(120, 164, 5, color);
      display.fillCircle(136, 164, 4, color);
      break;

    case FACE_SPEAKING: {
      display.fillRoundRect(lx - 24, ey - 18, 48, 36, 13, color);
      display.fillRoundRect(rx - 24, ey - 18, 48, 36, 13, color);
      int barH = 10 + ((phase * 7) % 16);
      display.fillRoundRect(100, 166 - barH / 2, 40, barH, 6, color);
      break;
    }

    case FACE_ERROR:
      drawThickLine(lx - 16, ey - 16, lx + 16, ey + 16, color);
      drawThickLine(lx + 16, ey - 16, lx - 16, ey + 16, color);
      drawThickLine(rx - 16, ey - 16, rx + 16, ey + 16, color);
      drawThickLine(rx + 16, ey - 16, rx - 16, ey + 16, color);
      break;
  }

  if (extra != EXTRA_NONE) {
    drawExtraOverlay(extra, phase);
  }
}

void drawBlinkFrame() {
  display.fillScreen(COL_BLACK);
  display.fillRoundRect(56, 112, 48, 6, 3, activeEyeColor);
  display.fillRoundRect(136, 112, 48, 6, 3, activeEyeColor);
  if (activeExtra != EXTRA_NONE) {
    drawExtraOverlay(activeExtra, animFrame);
  }
}

void redrawCurrentFace(int dx = 0, int dy = 0) {
  renderFace(activeFace, activeEyeColor, activeExtra, dx, dy, animFrame);
}

// ======================================================
//                  STATE MANAGEMENT
// ======================================================

void setState(UltronState newState) {
  currentState = newState;

  switch (newState) {
    case STARTING:
    case CONNECTING:
      activeFace = FACE_NEUTRAL;
      activeEyeColor = COL_YELLOW;
      redrawCurrentFace();
      break;

    case IDLE:
      activeDance = DANCE_STOP;
      if (activeFace == FACE_LISTENING || activeFace == FACE_THINKING ||
          activeFace == FACE_SPEAKING || activeFace == FACE_ERROR) {
        activeFace = FACE_NEUTRAL;
        activeEyeColor = COL_MINT;
      }
      redrawCurrentFace();
      break;

    case LISTENING:
      activeDance = DANCE_STOP;
      renderFace(FACE_LISTENING, COL_GREEN, EXTRA_NONE);
      break;

    case PROCESSING:
      renderFace(FACE_THINKING, COL_YELLOW, EXTRA_NONE);
      break;

    case SPEAKING:
      renderFace(FACE_SPEAKING, COL_CYAN, activeExtra, 0, 0, animFrame++);
      break;

    case DANCING:
      break;

    case ERROR_STATE:
      activeDance = DANCE_STOP;
      renderFace(FACE_ERROR, COL_RED, EXTRA_NONE);
      break;
  }

  Serial0.print("ULTRON STATE: ");
  Serial0.println((int)newState);
}

void applyFaceCommand(const String& name) {
  activeDance = DANCE_STOP;
  activeFace = parseFaceName(name);
  activeEyeColor = defaultColorForFace(activeFace);
  currentState = IDLE;
  redrawCurrentFace();
}

void applyExtraCommand(const String& name) {
  activeExtra = parseExtraName(name);
  redrawCurrentFace();
}

void applyDanceCommand(const String& name) {
  activeDance = parseDanceName(name);
  if (activeDance == DANCE_STOP) {
    activeFace = FACE_NEUTRAL;
    activeEyeColor = COL_MINT;
    currentState = IDLE;
    redrawCurrentFace();
  } else {
    currentState = DANCING;
    lastDanceFrameMs = 0;
  }
}

// ======================================================
//                       I2S SETUP
// ======================================================

bool setupI2S() {
  i2s_config_t config = {};
  config.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX | I2S_MODE_RX);
  config.sample_rate = SAMPLE_RATE;
  config.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  config.channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT;
  config.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  config.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
  config.dma_buf_count = 8;
  config.dma_buf_len = 256;
  config.use_apll = false;
  config.tx_desc_auto_clear = true;
  config.fixed_mclk = 0;

  i2s_pin_config_t pins = {};
  pins.bck_io_num = I2S_BCLK;
  pins.ws_io_num = I2S_WS;
  pins.data_out_num = SPK_DIN;
  pins.data_in_num = MIC_SD;

  esp_err_t result = i2s_driver_install(I2S_PORT, &config, 0, NULL);
  if (result != ESP_OK) {
    Serial0.printf("I2S INSTALL ERROR: %d\n", result);
    return false;
  }

  result = i2s_set_pin(I2S_PORT, &pins);
  if (result != ESP_OK) {
    Serial0.printf("I2S PIN ERROR: %d\n", result);
    i2s_driver_uninstall(I2S_PORT);
    return false;
  }

  i2s_zero_dma_buffer(I2S_PORT);
  Serial0.println("I2S READY");
  return true;
}

// ======================================================
//                     WIFI & MDNS
// ======================================================

bool connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return true;

  setState(CONNECTING);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(500);
    Serial0.print(".");
  }
  Serial0.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial0.println("WIFI CONNECTED");
    Serial0.print("IP ADDRESS: ");
    Serial0.println(WiFi.localIP());
    Serial0.print("RSSI: ");
    Serial0.println(WiFi.RSSI());
    if (MDNS.begin(MDNS_HOSTNAME)) {
      MDNS.addService("http", "tcp", 80);
      Serial0.printf("MDNS READY: http://%s.local\n", MDNS_HOSTNAME);
    }
    return true;
  }

  Serial0.println("WIFI CONNECTION FAILED");
  setState(ERROR_STATE);
  return false;
}

// ======================================================
//                       WAV HEADER
// ======================================================

void writeWavHeader(uint8_t* header, uint32_t audioSize) {
  uint32_t sampleRate = SAMPLE_RATE;
  uint32_t byteRate = SAMPLE_RATE * 2;
  uint16_t channels = 1;
  uint16_t bits = 16;
  uint16_t blockAlign = 2;
  uint32_t fmtSize = 16;
  uint16_t audioFormat = 1;
  uint32_t fileSize = audioSize + 36;

  memcpy(header, "RIFF", 4);
  memcpy(header + 4, &fileSize, 4);
  memcpy(header + 8, "WAVEfmt ", 8);
  memcpy(header + 16, &fmtSize, 4);
  memcpy(header + 20, &audioFormat, 2);
  memcpy(header + 22, &channels, 2);
  memcpy(header + 24, &sampleRate, 4);
  memcpy(header + 28, &byteRate, 4);
  memcpy(header + 32, &blockAlign, 2);
  memcpy(header + 34, &bits, 2);
  memcpy(header + 36, "data", 4);
  memcpy(header + 40, &audioSize, 4);
}

// ======================================================
//                   RECORD MICROPHONE
// ======================================================

int16_t* recordAudio() {
  size_t audioBytes = SAMPLE_COUNT * sizeof(int16_t);
  int16_t* audio = (int16_t*)ps_malloc(audioBytes);
  if (!audio) audio = (int16_t*)malloc(audioBytes);
  if (!audio) {
    Serial0.println("AUDIO MEMORY ALLOCATION FAILED");
    return nullptr;
  }

  int32_t inputBuffer[AUDIO_CHUNK * 2];
  size_t bytesRead = 0;
  int position = 0;

  i2s_zero_dma_buffer(I2S_PORT);
  setState(LISTENING);
  Serial0.println("RECORDING STARTED");

  while (position < SAMPLE_COUNT) {
    esp_err_t result = i2s_read(
      I2S_PORT,
      inputBuffer,
      sizeof(inputBuffer),
      &bytesRead,
      portMAX_DELAY
    );
    if (result != ESP_OK) {
      Serial0.println("MICROPHONE READ FAILED");
      free(audio);
      return nullptr;
    }

    int totalSlots = bytesRead / sizeof(int32_t);
    for (int i = 0; i + 1 < totalSlots && position < SAMPLE_COUNT; i += 2) {
      int32_t sample = inputBuffer[i];
      audio[position++] = (int16_t)(sample >> 16);
    }
  }

  Serial0.println("RECORDING COMPLETE");
  return audio;
}

// ======================================================
//                   PCM RESPONSE PLAYBACK
// ======================================================

bool playPCMResponse(WiFiClient& stream, int responseSize) {
  if (responseSize <= 0 || (responseSize & 1)) {
    Serial0.println("INVALID PCM SIZE");
    return false;
  }

  setState(SPEAKING);

  uint8_t pcmBuffer[AUDIO_CHUNK * 2];
  int32_t outputBuffer[AUDIO_CHUNK * 2];

  int remaining = responseSize;
  int totalReceived = 0;
  int totalWritten = 0;
  unsigned long lastDataTime = millis();
  unsigned long lastMouthAnim = millis();

  Serial0.printf("EXPECTED PCM: %d bytes\n", responseSize);

  while (remaining > 0) {
    int availableBytes = stream.available();
    if (availableBytes <= 0) {
      if (!stream.connected() && stream.available() <= 0) {
        Serial0.println("SERVER CONNECTION CLOSED");
        break;
      }
      if (millis() - lastDataTime > 30000UL) {
        Serial0.println("PCM RECEIVE TIMEOUT");
        break;
      }
      delay(5);
      continue;
    }

    int wanted = min(remaining, (int)sizeof(pcmBuffer));
    wanted = min(wanted, availableBytes);
    wanted &= ~1;
    if (wanted <= 0) {
      delay(2);
      continue;
    }

    size_t received = stream.read(pcmBuffer, wanted);
    if (received == 0) {
      delay(2);
      continue;
    }

    received -= received % 2;
    int samples = received / 2;

    for (int i = 0; i < samples; i++) {
      uint16_t raw = (uint16_t)pcmBuffer[i * 2] | ((uint16_t)pcmBuffer[i * 2 + 1] << 8);
      int16_t sample = (int16_t)raw;
      int32_t converted = ((int32_t)sample) << 16;
      outputBuffer[i * 2] = converted;
      outputBuffer[i * 2 + 1] = converted;
    }

    size_t outputBytes = samples * 2 * sizeof(int32_t);
    size_t written = 0;
    esp_err_t result = i2s_write(I2S_PORT, outputBuffer, outputBytes, &written, portMAX_DELAY);
    if (result != ESP_OK || written != outputBytes) {
      Serial0.printf("SPEAKER WRITE FAILED (I2S ERROR %d)\n", result);
      return false;
    }

    remaining -= received;
    totalReceived += received;
    totalWritten += written;
    lastDataTime = millis();

    // Subtle animated speaking mouth bar without stalling I2S DMA
    if (millis() - lastMouthAnim > 140) {
      lastMouthAnim = millis();
      animFrame++;
      int barH = 8 + ((animFrame * 7) % 18);
      display.fillRect(98, 154, 44, 26, COL_BLACK);
      display.fillRoundRect(100, 167 - barH / 2, 40, barH, 6, COL_CYAN);
    }
  }

  i2s_zero_dma_buffer(I2S_PORT);
  Serial0.printf("PCM RECEIVED: %d / %d bytes | WRITTEN: %d\n", totalReceived, responseSize, totalWritten);
  if (remaining != 0) {
    Serial0.println("INCOMPLETE PCM RESPONSE");
    return false;
  }

  delay(150);
  Serial0.println("PCM PLAYBACK COMPLETE");
  return true;
}

// ======================================================
//             TINY ZERO-DEP JSON HELPERS
// ======================================================

String jsonEscape(const String& raw) {
  String out = "";
  out.reserve(raw.length() + 8);
  for (size_t i = 0; i < raw.length(); i++) {
    char c = raw[i];
    if (c == '"') out += "\\\"";
    else if (c == '\\') out += "\\\\";
    else if (c == '\n') out += "\\n";
    else if (c == '\r') out += "\\r";
    else out += c;
  }
  return out;
}

String extractJsonString(const String& json, const char* key) {
  String pattern = String("\"") + key + "\"";
  int keyPos = json.indexOf(pattern);
  if (keyPos < 0) return "";
  int colonPos = json.indexOf(':', keyPos + pattern.length());
  if (colonPos < 0) return "";
  int qStart = json.indexOf('"', colonPos + 1);
  if (qStart < 0) return "";
  String val = "";
  for (int i = qStart + 1; i < (int)json.length(); i++) {
    char c = json[i];
    if (c == '\\' && i + 1 < (int)json.length()) {
      char next = json[++i];
      if (next == 'n') val += '\n';
      else val += next;
    } else if (c == '"') {
      break;
    } else {
      val += c;
    }
  }
  return val;
}

// ======================================================
//            CLOUD VOICE ASK (/api/robot/ask)
// ======================================================

bool sendAudio(int16_t* audio, String& outEmotion) {
  if (!audio || WiFi.status() != WL_CONNECTED) return false;

  setState(PROCESSING);

  const char* boundary = "----ULTRONBoundary2026";
  size_t pcmSize = SAMPLE_COUNT * sizeof(int16_t);
  size_t wavSize = pcmSize + 44;

  uint8_t* wav = (uint8_t*)ps_malloc(wavSize);
  if (!wav) wav = (uint8_t*)malloc(wavSize);
  if (!wav) {
    Serial0.println("WAV MEMORY ERROR");
    return false;
  }

  writeWavHeader(wav, pcmSize);
  memcpy(wav + 44, audio, pcmSize);

  String bodyStart =
    String("--") + boundary + "\r\n" +
    "Content-Disposition: form-data; name=\"session_id\"\r\n\r\n" + SESSION_ID + "\r\n" +
    "--" + boundary + "\r\n" +
    "Content-Disposition: form-data; name=\"device_id\"\r\n\r\n" + DEVICE_ID + "\r\n" +
    "--" + boundary + "\r\n" +
    "Content-Disposition: form-data; name=\"audio\"; filename=\"audio.wav\"\r\n" +
    "Content-Type: audio/wav\r\n\r\n";
  String bodyEnd = String("\r\n--") + boundary + "--\r\n";

  size_t totalSize = bodyStart.length() + wavSize + bodyEnd.length();
  uint8_t* body = (uint8_t*)ps_malloc(totalSize);
  if (!body) body = (uint8_t*)malloc(totalSize);
  if (!body) {
    Serial0.println("MULTIPART MEMORY ERROR");
    free(wav);
    return false;
  }

  size_t pos = 0;
  memcpy(body + pos, bodyStart.c_str(), bodyStart.length()); pos += bodyStart.length();
  memcpy(body + pos, wav, wavSize); pos += wavSize;
  memcpy(body + pos, bodyEnd.c_str(), bodyEnd.length());

  HTTPClient http;
  WiFiClientSecure client;
  client.setInsecure();

  String url = String(BACKEND_URL) + AUDIO_ENDPOINT;
  const char* responseHeaders[] = { "X-Robot-Mood", "X-Robot-Emotion", "X-Session-Id" };
  http.collectHeaders(responseHeaders, 3);
  http.setTimeout(120000);
  http.setReuse(false);

  bool success = false;
  if (http.begin(client, url)) {
    http.addHeader("Content-Type", String("multipart/form-data; boundary=") + boundary);
    http.addHeader("X-Device-Token", DEVICE_TOKEN);
    Serial0.println("UPLOADING WAV...");

    int responseCode = http.POST(body, totalSize);
    Serial0.printf("HTTP STATUS: %d\n", responseCode);

    if (responseCode == 200) {
      String mood = http.header("X-Robot-Mood");
      outEmotion = http.header("X-Robot-Emotion");
      Serial0.printf("MOOD: %s | EMOTION: %s\n", mood.c_str(), outEmotion.c_str());

      int responseSize = http.getSize();
      if (responseSize > 0) {
        WiFiClient* stream = http.getStreamPtr();
        success = playPCMResponse(*stream, responseSize);
      }
    } else {
      Serial0.println("BACKEND ERROR: " + http.getString());
    }
    http.end();
  }

  free(body);
  free(wav);
  return success;
}

// ======================================================
//         SAY SOMETHING (/api/robot/device-tts)
// ======================================================

bool speakTextViaCloud(const String& text) {
  if (text.length() == 0 || WiFi.status() != WL_CONNECTED) return false;

  setState(PROCESSING);
  HTTPClient http;
  WiFiClientSecure client;
  client.setInsecure();

  String url = String(BACKEND_URL) + DEVICE_TTS_ENDPOINT;
  http.setTimeout(60000);
  http.setReuse(false);

  bool ok = false;
  if (http.begin(client, url)) {
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Token", DEVICE_TOKEN);
    String payload = String("{\"text\":\"") + jsonEscape(text) + "\",\"emotion\":\"happy\"}";

    int code = http.POST(payload);
    Serial0.printf("SAY TTS HTTP: %d\n", code);
    if (code == 200) {
      int responseSize = http.getSize();
      if (responseSize > 0) {
        WiFiClient* stream = http.getStreamPtr();
        ok = playPCMResponse(*stream, responseSize);
      }
    } else {
      Serial0.println("SAY TTS ERROR: " + http.getString());
    }
    http.end();
  }
  return ok;
}

// ======================================================
//     CLOUD HEARTBEAT & REMOTE COMMAND POLLING
// ======================================================

bool sendStatusHeartbeat(const char* stateStr, uint16_t timeoutMs = 10000) {
  if (WiFi.status() != WL_CONNECTED) return false;

  HTTPClient http;
  WiFiClientSecure client;
  client.setInsecure();
  http.setTimeout(timeoutMs);

  String url = String(BACKEND_URL) + STATUS_ENDPOINT;
  if (!http.begin(client, url)) {
    Serial0.println("HEARTBEAT BEGIN FAILED");
    return false;
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Token", DEVICE_TOKEN);

  String payload = "{";
  payload += "\"device_id\":\"" + String(DEVICE_ID) + "\",";
  payload += "\"state\":\"" + String(stateStr) + "\",";
  payload += "\"face\":\"" + faceToName(activeFace) + "\",";
  payload += "\"extra\":\"" + extraToName(activeExtra) + "\",";
  payload += "\"dance\":\"" + danceToName(activeDance) + "\",";
  payload += "\"wifi_rssi\":" + String(WiFi.RSSI()) + ",";
  payload += "\"ip_address\":\"" + WiFi.localIP().toString() + "\",";
  payload += "\"sample_rate\":" + String(SAMPLE_RATE) + ",";
  payload += "\"mic_status\":\"INMP441 ready\",";
  payload += "\"speaker_status\":\"MAX98357A ready\",";
  payload += "\"firmware_version\":\"" + String(FIRMWARE_VERSION) + "\",";
  payload += "\"mcu_board\":\"ESP32-S3\",";
  payload += "\"display_model\":\"GC9A01A 240x240\"";
  payload += "}";

  int code = http.POST(payload);
  Serial0.printf("HEARTBEAT HTTP: %d\n", code);
  if (code != 200) {
    Serial0.println("HEARTBEAT ERR: " + http.getString());
  }
  http.end();
  return code == 200;
}

void pollCloudCommands() {
  if (busy || WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  WiFiClientSecure client;
  client.setInsecure();
  http.setTimeout(6000);

  String url = String(BACKEND_URL) + COMMANDS_ENDPOINT + "?device_id=" + DEVICE_ID;
  if (!http.begin(client, url)) return;
  http.addHeader("X-Device-Token", DEVICE_TOKEN);

  int code = http.GET();
  if (code == 200) {
    String body = http.getString();
    if (body.indexOf("\"has_command\":true") >= 0 || body.indexOf("\"has_command\": true") >= 0) {
      String cmdType = extractJsonString(body, "command_type");
      String cmdVal  = extractJsonString(body, "value");
      Serial0.printf("CLOUD CMD: %s -> %s\n", cmdType.c_str(), cmdVal.c_str());

      if (cmdType == "face") {
        applyFaceCommand(cmdVal);
      } else if (cmdType == "extra") {
        applyExtraCommand(cmdVal);
      } else if (cmdType == "dance") {
        applyDanceCommand(cmdVal);
      } else if (cmdType == "eye_color") {
        activeEyeColor = hexToRgb565(cmdVal);
        redrawCurrentFace();
      } else if (cmdType == "say" && cmdVal.length() > 0) {
        pendingSayText = cmdVal;
      }
    }
  } else if (code != 200) {
    Serial0.printf("CMD POLL HTTP: %d\n", code);
  }
  http.end();
}

// ======================================================
//     LOCAL DESKBOT WEB CONTROL UI (http://ultron.local)
// ======================================================

const char LOCAL_WEB_HTML[] PROGMEM = R"rawliteral(
<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ULTRON deskbot</title><style>
body{margin:0;background:#0b1020;color:#eef2ff;font-family:system-ui,-apple-system,sans-serif;padding:18px;max-width:460px;margin:auto}
h1{font-size:22px;margin:0 0 4px}h1 span{color:#38bdf8}.meta{font-size:12px;color:#94a3b8;margin-bottom:18px}
.sec{font-size:11px;letter-spacing:.14em;color:#94a3b8;margin:18px 0 8px;text-transform:uppercase}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
button{background:#182238;color:#e2e8f0;border:1px solid #263452;border-radius:10px;padding:10px 6px;font-size:12px;cursor:pointer}
button.on,button:active{background:#38bdf8;color:#06111e;border-color:#7dd3fc;font-weight:700}
input{width:100%;box-sizing:border-box;background:#11192e;border:1px solid #263452;border-radius:10px;color:#fff;padding:11px;margin-bottom:8px}
</style></head><body>
<h1>ULTRON <span>deskbot</span></h1><div id="m" class="meta">Connecting...</div>
<div class="sec">FACE</div><div id="f" class="grid"></div>
<div class="sec">SAY SOMETHING</div>
<input id="t" placeholder="Type a message for ULTRON to say">
<div id="s" class="grid"></div>
<div class="sec">DANCE PARTY</div><div id="d" class="grid"></div>
<div class="sec">EXTRAS</div><div id="e" class="grid"></div>
<script>
const F=['neutral','happy','sad','angry','surprised','sleepy','love','wink','curious','hearts','stars','laughing','crying','dizzy','squint','eyeroll','glitch'];
const D=[['robo_boogie','Robo Boogie'],['happy_bounce','Happy Bounce'],['moon_sway','Moon Sway'],['surprise_me','Surprise me'],['stop','Stop']];
const E=['hearts','question','exclaim','sweat','zzz','notes','blush','none'];
const S=['Hello!','Good morning!','Time for a break!','I love you'];
const q=id=>document.getElementById(id);
const mk=(p,arr,fn)=>arr.forEach(x=>{const[v,l]=Array.isArray(x)?x:[x,x];const b=document.createElement('button');b.textContent=l;b.dataset.v=v;b.onclick=()=>fn(v,b);p.appendChild(b);});
mk(q('f'),F,(v)=>fetch('/api/face?v='+v).then(sync));
const sb=document.createElement('button');sb.textContent='Say it';sb.className='on';sb.onclick=()=>{const v=q('t').value.trim();if(v)fetch('/api/say?v='+encodeURIComponent(v));};q('s').appendChild(sb);
mk(q('s'),S,(v)=>fetch('/api/say?v='+encodeURIComponent(v)));
mk(q('d'),D,(v)=>fetch('/api/dance?v='+v).then(sync));
mk(q('e'),E,(v)=>fetch('/api/extra?v='+v).then(sync));
function sync(){fetch('/api/status').then(r=>r.json()).then(st=>{
 q('m').textContent=`Online at ${st.ip} · ultron.local · WiFi ${st.rssi} dBm`;
 q('f').querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.v===st.face));
 q('d').querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.v===st.dance));
 q('e').querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.v===st.extra));
});}
sync();setInterval(sync,4000);
</script></body></html>
)rawliteral";

void setupLocalWebServer() {
  localServer.on("/", HTTP_GET, []() {
    localServer.send_P(200, "text/html", LOCAL_WEB_HTML);
  });

  localServer.on("/api/status", HTTP_GET, []() {
    String json = "{";
    json += "\"device_id\":\"" + String(DEVICE_ID) + "\",";
    json += "\"ip\":\"" + WiFi.localIP().toString() + "\",";
    json += "\"rssi\":" + String(WiFi.RSSI()) + ",";
    json += "\"face\":\"" + faceToName(activeFace) + "\",";
    json += "\"extra\":\"" + extraToName(activeExtra) + "\",";
    json += "\"dance\":\"" + danceToName(activeDance) + "\"";
    json += "}";
    localServer.sendHeader("Access-Control-Allow-Origin", "*");
    localServer.send(200, "application/json", json);
  });

  localServer.on("/api/face", HTTP_GET, []() {
    if (localServer.hasArg("v")) applyFaceCommand(localServer.arg("v"));
    localServer.sendHeader("Access-Control-Allow-Origin", "*");
    localServer.send(200, "application/json", "{\"ok\":true}");
  });

  localServer.on("/api/extra", HTTP_GET, []() {
    if (localServer.hasArg("v")) applyExtraCommand(localServer.arg("v"));
    localServer.sendHeader("Access-Control-Allow-Origin", "*");
    localServer.send(200, "application/json", "{\"ok\":true}");
  });

  localServer.on("/api/dance", HTTP_GET, []() {
    if (localServer.hasArg("v")) applyDanceCommand(localServer.arg("v"));
    localServer.sendHeader("Access-Control-Allow-Origin", "*");
    localServer.send(200, "application/json", "{\"ok\":true}");
  });

  localServer.on("/api/say", HTTP_GET, []() {
    if (localServer.hasArg("v")) pendingSayText = localServer.arg("v");
    localServer.sendHeader("Access-Control-Allow-Origin", "*");
    localServer.send(200, "application/json", "{\"ok\":true}");
  });

  localServer.begin();
  Serial0.println("LOCAL DESKBOT SERVER STARTED ON PORT 80");
}

// ======================================================
//             DANCE & IDLE ANIMATION TICK
// ======================================================

void updateAnimations() {
  unsigned long now = millis();

  if (activeDance != DANCE_STOP) {
    if (now - lastDanceFrameMs < DANCE_FRAME_INTERVAL_MS) return;
    lastDanceFrameMs = now;
    animFrame++;

    if (activeDance == DANCE_ROBO_BOOGIE) {
      int dx = (animFrame % 2 == 0) ? -12 : 12;
      int dy = (animFrame % 4 < 2) ? -10 : 8;
      uint16_t cols[4] = { COL_CYAN, COL_PINK, COL_MINT, COL_YELLOW };
      renderFace(FACE_HAPPY, cols[animFrame % 4], EXTRA_NOTES, dx, dy, animFrame);
    } else if (activeDance == DANCE_HAPPY_BOUNCE) {
      int dy = (animFrame % 2 == 0) ? -14 : 10;
      renderFace(FACE_HAPPY, COL_MINT, EXTRA_BLUSH, 0, dy, animFrame);
    } else if (activeDance == DANCE_MOON_SWAY) {
      int swayTable[6] = { -18, -9, 0, 18, 9, 0 };
      int dx = swayTable[animFrame % 6];
      renderFace(FACE_WINK, COL_LAVENDER, EXTRA_NOTES, dx, 0, animFrame);
    } else if (activeDance == DANCE_SURPRISE_ME) {
      FaceExpression pool[8] = {
        FACE_HAPPY, FACE_STARS, FACE_LOVE, FACE_WINK,
        FACE_LAUGHING, FACE_SURPRISED, FACE_GLITCH, FACE_CURIOUS
      };
      ExtraEffect exPool[4] = { EXTRA_HEARTS, EXTRA_NOTES, EXTRA_BLUSH, EXTRA_EXCLAIM };
      if (animFrame % 3 == 0) {
        activeFace = pool[(animFrame / 3) % 8];
        activeEyeColor = defaultColorForFace(activeFace);
      }
      int dy = (animFrame % 2 == 0) ? -8 : 8;
      renderFace(activeFace, activeEyeColor, exPool[animFrame % 4], 0, dy, animFrame);
    }
    return;
  }

  // Subtle natural blink in neutral/curious/happy idle state
  if (currentState == IDLE && (activeFace == FACE_NEUTRAL || activeFace == FACE_CURIOUS)) {
    if (now - lastBlinkMs > BLINK_INTERVAL_MS) {
      lastBlinkMs = now;
      drawBlinkFrame();
      delay(95);
      redrawCurrentFace();
    }
  }
}

// ======================================================
//                    TOUCH DETECTION
// ======================================================

bool touchDetected() {
  static unsigned long lastTouch = 0;
  if (digitalRead(TOUCH_PIN) == HIGH) {
    if (millis() - lastTouch > 1000) {
      lastTouch = millis();
      return true;
    }
  }
  return false;
}

// ======================================================
//                         SETUP
// ======================================================

void setup() {
  Serial0.begin(115200);
  delay(800);

  Serial0.println();
  Serial0.println("==========================");
  Serial0.println("       ULTRON AI");
  Serial0.println("  ESP32-S3 V4 DESKBOT");
  Serial0.println("==========================");

  pinMode(TOUCH_PIN, INPUT);

  // GC9A01A 240x240 Round TFT
  SPI.begin(TFT_SCLK, -1, TFT_MOSI, TFT_CS);
  display.begin();
  display.setRotation(0);
  setState(STARTING);

  // Full-Duplex Shared I2S (INMP441 + MAX98357A)
  if (!setupI2S()) {
    setState(ERROR_STATE);
    return;
  }

  // Wi-Fi + mDNS + Local Web UI
  if (!connectWiFi()) {
    setState(ERROR_STATE);
    return;
  }

  setupLocalWebServer();
  activeFace = FACE_HAPPY;
  activeEyeColor = COL_MINT;
  currentState = IDLE;
  redrawCurrentFace();

  // Send boot heartbeat (with 1 retry for Render Free-tier cold starts)
  if (!sendStatusHeartbeat("idle", 25000)) {
    delay(1500);
    sendStatusHeartbeat("idle", 25000);
  }
  lastHeartbeatMs = millis();

  Serial0.println("==========================");
  Serial0.println("     ULTRON AI READY");
  Serial0.println("==========================");
}

// ======================================================
//                       MAIN LOOP
// ======================================================

void loop() {
  // Wi-Fi auto-reconnect
  if (WiFi.status() != WL_CONNECTED) {
    Serial0.println("WIFI RECONNECTING...");
    setState(CONNECTING);
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    unsigned long start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
      delay(250);
    }
    if (WiFi.status() == WL_CONNECTED) {
      Serial0.println("WIFI RESTORED");
      setState(IDLE);
    } else {
      setState(ERROR_STATE);
      delay(1000);
      return;
    }
  }

  // Handle local http://ultron.local web requests
  localServer.handleClient();

  // Execute deferred "Say Something" TTS request
  if (!busy && pendingSayText.length() > 0) {
    busy = true;
    String toSpeak = pendingSayText;
    pendingSayText = "";
    bool ok = speakTextViaCloud(toSpeak);
    if (ok) {
      activeFace = FACE_HAPPY;
      activeEyeColor = COL_MINT;
      redrawCurrentFace();
      delay(1200);
    } else {
      renderFace(FACE_SAD, COL_RED, EXTRA_SWEAT);
      delay(1200);
    }
    setState(IDLE);
    sendStatusHeartbeat("idle");
    busy = false;
  }

  // Touch-to-talk interaction (TTP223 on GPIO 7)
  if (!busy && touchDetected()) {
    busy = true;
    Serial0.println("TOUCH DETECTED");

    int16_t* audio = recordAudio();
    if (audio) {
      String replyEmotion = "";
      bool result = sendAudio(audio, replyEmotion);
      free(audio);

      if (result) {
        Serial0.println("ULTRON RESPONSE PLAYED");
        replyEmotion.toLowerCase();
        if (replyEmotion == "excited" || replyEmotion == "playful") {
          activeFace = FACE_LAUGHING;
        } else if (replyEmotion == "curious") {
          activeFace = FACE_CURIOUS;
        } else if (replyEmotion == "empathetic") {
          activeFace = FACE_LOVE;
        } else if (replyEmotion == "sleepy") {
          activeFace = FACE_SLEEPY;
        } else {
          activeFace = FACE_HAPPY;
        }
        activeEyeColor = defaultColorForFace(activeFace);
        redrawCurrentFace();
        delay(1500);
        setState(IDLE);
      } else {
        Serial0.println("REQUEST FAILED");
        renderFace(FACE_SAD, COL_RED, EXTRA_SWEAT);
        delay(1500);
        if (WiFi.status() == WL_CONNECTED) setState(IDLE);
      }
    } else {
      renderFace(FACE_ERROR, COL_RED, EXTRA_NONE);
      delay(1000);
      setState(IDLE);
    }

    while (digitalRead(TOUCH_PIN) == HIGH) {
      delay(20);
    }
    delay(250);
    sendStatusHeartbeat("idle");
    busy = false;
  }

  // Poll cloud dashboard commands & send periodic telemetry heartbeat
  unsigned long now = millis();
  if (!busy && now - lastCommandPollMs >= COMMAND_POLL_INTERVAL_MS) {
    lastCommandPollMs = now;
    pollCloudCommands();
  }
  if (!busy && now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatMs = now;
    sendStatusHeartbeat(activeDance != DANCE_STOP ? "dancing" : "idle");
  }

  // Animate dance party or idle blinks
  if (!busy) {
    updateAnimations();
  }

  delay(20);
}
