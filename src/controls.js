import { HandTracker } from './handTracker.js';

const channel = new BroadcastChannel('sparkle-handtracker');

const btnCamera = document.getElementById('btn-camera');
const camStatus = document.getElementById('cam-status');
const webcamWrapper = document.getElementById('webcam-wrapper');
const videoEl = document.getElementById('webcam');
const overlayEl = document.getElementById('hand-overlay');

const modeButtons = document.querySelectorAll('#mode-buttons .mode-btn');
const bgSwatches = document.querySelectorAll('#bg-swatches .swatch[data-bg]');
const customBgInput = document.getElementById('custom-color-bg');
const themeSwatches = document.querySelectorAll('#theme-swatches .swatch[data-theme]');
const customLightInput = document.getElementById('custom-color-outer');

const glowSlider = document.getElementById('glow-slider');
const glowValue = document.getElementById('glow-value');
const countSlider = document.getElementById('count-slider');
const countValue = document.getElementById('count-value');
const spreadSlider = document.getElementById('spread-slider');
const spreadValue = document.getElementById('spread-value');
const speedSlider = document.getElementById('speed-slider');
const speedValue = document.getElementById('speed-value');

const btnToggleHud = document.getElementById('btn-toggle-hud');
const btnReset = document.getElementById('btn-reset');

const tracker = new HandTracker(videoEl, overlayEl);
let cameraActive = false;

function send(type, payload = {}) {
  channel.postMessage({ type, ...payload });
}

function setActiveMode(mode) {
  modeButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
}

btnCamera.addEventListener('click', async () => {
  if (!cameraActive) {
    btnCamera.disabled = true;
    btnCamera.textContent = 'Loading AI...';
    camStatus.textContent = 'Initializing MediaPipe...';
    try {
      await tracker.start();
      cameraActive = true;
      webcamWrapper.classList.remove('hidden');
      btnCamera.textContent = 'Stop Camera';
      btnCamera.classList.add('active');
      camStatus.textContent = 'Camera Active';
      requestAnimationFrame(handLoop);
    } catch (err) {
      console.error(err);
      let msg = 'Unable to start camera';
      if (!window.isSecureContext) {
        msg = 'Blocked (needs localhost/HTTPS)';
      } else if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        msg = 'Permission denied';
      } else if (err.name === 'NotFoundError') {
        msg = 'No camera found';
      } else if (err.name === 'NotReadableError') {
        msg = 'Camera in use';
      }
      camStatus.textContent = msg;
      btnCamera.textContent = 'Start Camera';
    } finally {
      btnCamera.disabled = false;
    }
  } else {
    tracker.stop();
    cameraActive = false;
    webcamWrapper.classList.add('hidden');
    btnCamera.textContent = 'Start Camera';
    btnCamera.classList.remove('active');
    camStatus.textContent = 'Camera Off';
    send('HAND_UPDATE', { detected: false });
  }
});

function handLoop() {
  if (!cameraActive) return;
  const hand = tracker.update();
  if (hand.detected) {
    setActiveMode(hand.mode);
  }
  send('HAND_UPDATE', {
    detected: hand.detected,
    mode: hand.mode,
    x: hand.x,
    y: hand.y,
    dirX: hand.dirX,
    dirY: hand.dirY
  });
  requestAnimationFrame(handLoop);
}

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    setActiveMode(mode);
    send('SET_MODE', { mode });
  });
});

bgSwatches.forEach((btn) => {
  btn.addEventListener('click', () => {
    bgSwatches.forEach((s) => s.classList.remove('active'));
    btn.classList.add('active');
    send('SET_BG', { color: btn.dataset.bg });
  });
});

customBgInput.addEventListener('input', (e) => {
  bgSwatches.forEach((s) => s.classList.remove('active'));
  send('SET_BG', { color: e.target.value });
});

themeSwatches.forEach((btn) => {
  btn.addEventListener('click', () => {
    themeSwatches.forEach((s) => s.classList.remove('active'));
    btn.classList.add('active');
    send('SET_THEME', { theme: btn.dataset.theme });
  });
});

customLightInput.addEventListener('input', (e) => {
  themeSwatches.forEach((s) => s.classList.remove('active'));
  send('SET_CUSTOM_THEME', { hex: e.target.value });
});

glowSlider.addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  glowValue.textContent = val.toFixed(2);
  send('SET_GLOW', { value: val });
});

countSlider.addEventListener('input', (e) => {
  const val = parseInt(e.target.value, 10);
  countValue.textContent = String(val);
  send('SET_COUNT', { value: val });
});

spreadSlider.addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  spreadValue.textContent = val.toFixed(2);
  send('SET_SPREAD', { value: val });
});

speedSlider.addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  speedValue.textContent = val.toFixed(2);
  send('SET_SPEED', { value: val });
});

btnToggleHud.addEventListener('click', () => send('TOGGLE_HUD'));
btnReset.addEventListener('click', () => send('RESET_DEFAULTS'));

channel.addEventListener('message', (e) => {
  const msg = e.data;
  if (!msg || !msg.type) return;

  if (msg.type === 'SYNC_STATE') {
    if (msg.mode) setActiveMode(msg.mode);
    if (typeof msg.glow === 'number') {
      glowSlider.value = msg.glow;
      glowValue.textContent = msg.glow.toFixed(2);
    }
    if (typeof msg.count === 'number') {
      countSlider.value = msg.count;
      countValue.textContent = String(msg.count);
    }
    if (typeof msg.spread === 'number') {
      spreadSlider.value = msg.spread;
      spreadValue.textContent = msg.spread.toFixed(2);
    }
    if (typeof msg.speed === 'number') {
      speedSlider.value = msg.speed;
      speedValue.textContent = msg.speed.toFixed(2);
    }
    if (msg.bg) {
      bgSwatches.forEach((s) => s.classList.toggle('active', s.dataset.bg === msg.bg));
    }
    if (msg.theme) {
      themeSwatches.forEach((s) => s.classList.toggle('active', s.dataset.theme === msg.theme));
    }
  } else if (msg.type === 'MODE_CHANGED') {
    setActiveMode(msg.mode);
  }
});

send('SYNC_REQUEST');
