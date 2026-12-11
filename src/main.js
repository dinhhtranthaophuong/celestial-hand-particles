import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { HandTracker } from './handTracker.js';
import { ParticleSystem } from './particleSystem.js';

const MODE_LABELS = {
  orb: 'Radiant Orb (Open Palm)',
  flow: 'Vortex Flow (1–2 Fingers)',
  galaxy: 'Galaxy Belt (Pinch)',
  swirl: 'Swirl Sphere (Fist)',
  blades: 'Celestial Blades & Halo (3 Fingers)'
};

const MODE_KEYS = ['orb', 'flow', 'galaxy', 'swirl', 'blades'];

const COLOR_THEMES = {
  emerald: ['#4af588', '#ffd452', '#ff5e2b'],
  cyber: ['#00f5d4', '#9b5de5', '#f15bb5'],
  fire: ['#ffbe0b', '#fb5607', '#ff006e'],
  ice: ['#a8dadc', '#4cc9f0', '#4361ee'],
  sakura: ['#ffccd5', '#ff758f', '#c9184a']
};

const container = document.getElementById('canvas-container');
const btnCamera = document.getElementById('btn-camera');
const btnHud = document.getElementById('btn-hud');
const webcamWrapper = document.getElementById('webcam-wrapper');
const videoEl = document.getElementById('webcam');
const overlayEl = document.getElementById('hand-overlay');
const gestureLabel = document.getElementById('gesture-label');
const guideItems = document.querySelectorAll('#hud-guide li');
const bgSwatches = document.querySelectorAll('#bg-swatches .swatch[data-bg]');
const customBgInput = document.getElementById('custom-color-bg');
const swatches = document.querySelectorAll('#theme-swatches .swatch[data-theme]');
const customColorInput = document.getElementById('custom-color-outer');
const haloSwatches = document.querySelectorAll('#halo-swatches .swatch[data-halo-outer]');
const customHaloInput = document.getElementById('custom-color-halo');
const glowSlider = document.getElementById('glow-slider');
const glowValue = document.getElementById('glow-value');
const countSlider = document.getElementById('count-slider');
const countValue = document.getElementById('count-value');
const spreadSlider = document.getElementById('spread-slider');
const spreadValue = document.getElementById('spread-value');

// Three.js Scene & Renderer
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030508);

const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / window.innerHeight,
  0.1,
  100
);
camera.position.set(0, 0, 10);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
container.appendChild(renderer.domElement);

// Post-processing (Bloom)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.95, // strength
  0.55, // radius
  0.15  // threshold
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// Particle System & Hand Tracker
const particles = new ParticleSystem(scene);
const tracker = new HandTracker(videoEl, overlayEl);

let currentMode = 'orb';
let cameraActive = false;

function setMode(mode) {
  if (!MODE_LABELS[mode]) return;
  currentMode = mode;
  particles.setMode(mode);
  gestureLabel.textContent = MODE_LABELS[mode];
  guideItems.forEach((li) => {
    li.classList.toggle('active', li.dataset.mode === mode);
  });
}

setMode('orb');

// Mouse fallback when camera is off
window.addEventListener('pointermove', (e) => {
  if (cameraActive && tracker.state.detected) return;
  const nx = (e.clientX / window.innerWidth) * 2 - 1;
  const ny = -(e.clientY / window.innerHeight) * 2 + 1;
  particles.setHandPosition(nx * 0.7, ny * 0.7);
});

// Keyboard shortcuts (1-5 to switch modes, H to toggle HUD)
window.addEventListener('keydown', (e) => {
  const idx = Number(e.key) - 1;
  if (idx >= 0 && idx < MODE_KEYS.length) {
    setMode(MODE_KEYS[idx]);
  } else if (e.key.toLowerCase() === 'h') {
    document.body.classList.toggle('hud-hidden');
  }
});

// Click guide items to switch mode
guideItems.forEach((li) => {
  li.addEventListener('click', () => setMode(li.dataset.mode));
});

btnHud.addEventListener('click', () => {
  document.body.classList.toggle('hud-hidden');
});

function setBackgroundColor(hex) {
  scene.background.set(hex);
  document.body.style.background = hex;
}

bgSwatches.forEach((btn) => {
  btn.addEventListener('click', () => {
    setBackgroundColor(btn.dataset.bg);
    bgSwatches.forEach((s) => s.classList.remove('active'));
    btn.classList.add('active');
  });
});

customBgInput.addEventListener('input', (e) => {
  setBackgroundColor(e.target.value);
  bgSwatches.forEach((s) => s.classList.remove('active'));
});

glowSlider.addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  bloomPass.strength = val;
  glowValue.textContent = val.toFixed(2);
});

countSlider.addEventListener('input', (e) => {
  const val = parseInt(e.target.value, 10);
  particles.setParticleCount(val);
  countValue.textContent = String(val);
});

spreadSlider.addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  particles.setSpread(val);
  spreadValue.textContent = val.toFixed(2);
});

swatches.forEach((btn) => {
  btn.addEventListener('click', () => {
    const palette = COLOR_THEMES[btn.dataset.theme];
    if (!palette) return;
    particles.setColorTheme(...palette);
    swatches.forEach((s) => s.classList.remove('active'));
    btn.classList.add('active');
  });
});

customColorInput.addEventListener('input', (e) => {
  const base = new THREE.Color(e.target.value);
  const mid = base.clone().offsetHSL(0.08, 0.05, 0.05);
  const inner = base.clone().offsetHSL(-0.12, 0.1, -0.05);
  particles.setColorTheme(`#${base.getHexString()}`, `#${mid.getHexString()}`, `#${inner.getHexString()}`);
  swatches.forEach((s) => s.classList.remove('active'));
});

haloSwatches.forEach((btn) => {
  btn.addEventListener('click', () => {
    particles.setHaloColor(btn.dataset.haloOuter, btn.dataset.haloInner);
    haloSwatches.forEach((s) => s.classList.remove('active'));
    btn.classList.add('active');
  });
});

customHaloInput.addEventListener('input', (e) => {
  const outer = new THREE.Color(e.target.value);
  const inner = outer.clone().offsetHSL(0.15, 0.05, 0);
  particles.setHaloColor(`#${outer.getHexString()}`, `#${inner.getHexString()}`);
  haloSwatches.forEach((s) => s.classList.remove('active'));
});

btnCamera.addEventListener('click', async () => {
  if (!cameraActive) {
    btnCamera.disabled = true;
    btnCamera.textContent = 'Loading AI...';
    gestureLabel.textContent = 'Initializing MediaPipe HandLandmarker...';
    try {
      await tracker.start();
      cameraActive = true;
      webcamWrapper.classList.remove('hidden');
      btnCamera.textContent = 'Stop Camera';
      btnCamera.classList.add('active');
      gestureLabel.textContent = MODE_LABELS[currentMode];
    } catch (err) {
      console.error(err);
      let msg = 'Unable to start camera';
      if (!window.isSecureContext) {
        msg = 'Camera blocked: must run on localhost or HTTPS';
      } else if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        msg = 'Camera permission denied (open in Chrome/Edge at localhost:5173)';
      } else if (err.name === 'NotFoundError') {
        msg = 'No camera device found';
      } else if (err.name === 'NotReadableError') {
        msg = 'Camera is in use by another application';
      }
      gestureLabel.textContent = msg;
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
  }
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
});

// Render Loop
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();
  const elapsed = clock.getElapsedTime();

  if (cameraActive) {
    const hand = tracker.update();
    if (hand.detected) {
      particles.setHandPosition(hand.x, hand.y);
      if (hand.mode !== currentMode) {
        setMode(hand.mode);
      }
    }
  }

  particles.update(elapsed, dt);
  composer.render();
}

animate();
