import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { ParticleSystem } from './particleSystem.js';

const MODE_LABELS = {
  orb: 'Radiant Orb (Open Palm)',
  flow: 'Vortex Flow (1–2 Fingers)',
  galaxy: 'Galaxy Belt (Pinch)',
  swirl: 'Swirl Sphere (Fist)',
  blades: 'Celestial Blades (3 Fingers)'
};

const MODE_KEYS = ['orb', 'flow', 'galaxy', 'swirl', 'blades'];

const COLOR_THEMES = {
  emerald: ['#4af588', '#ffd452', '#ff5e2b'],
  cyber: ['#00f5d4', '#9b5de5', '#f15bb5'],
  fire: ['#ffbe0b', '#fb5607', '#ff006e'],
  ice: ['#a8dadc', '#4cc9f0', '#4361ee'],
  sakura: ['#ffccd5', '#ff758f', '#c9184a']
};

const channel = new BroadcastChannel('sparkle-handtracker');

const container = document.getElementById('canvas-container');
const btnControls = document.getElementById('btn-controls');
const btnHud = document.getElementById('btn-hud');
const gestureLabel = document.getElementById('gesture-label');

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
  0.7,
  0.45,
  0.42
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

const particles = new ParticleSystem(scene);

let currentMode = 'orb';
let handDetected = false;
let controlsWin = null;

const appState = {
  mode: 'orb',
  bg: '#030508',
  theme: 'emerald',
  glow: 0.95,
  count: 650,
  spread: 1.0,
  speed: 1.0
};

function setMode(mode, broadcast = true) {
  if (!MODE_LABELS[mode]) return;
  currentMode = mode;
  appState.mode = mode;
  particles.setMode(mode);
  gestureLabel.textContent = MODE_LABELS[mode];
  if (broadcast) {
    channel.postMessage({ type: 'MODE_CHANGED', mode });
  }
}

function setBackgroundColor(hex) {
  appState.bg = hex;
  scene.background.set(hex);
  document.body.style.background = hex;
}

function broadcastFullState() {
  channel.postMessage({ type: 'SYNC_STATE', ...appState });
}

setMode('orb', false);

channel.addEventListener('message', (e) => {
  const msg = e.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'SYNC_REQUEST':
      broadcastFullState();
      break;
    case 'HAND_UPDATE':
      handDetected = !!msg.detected;
      if (handDetected) {
        particles.setHandPosition(msg.x, msg.y);
        if (typeof msg.dirX === 'number' && typeof msg.dirY === 'number') {
          particles.setPointDirection(msg.dirX, msg.dirY);
        }
        if (msg.mode && msg.mode !== currentMode) {
          setMode(msg.mode, false);
        }
      }
      break;
    case 'SET_MODE':
      setMode(msg.mode, false);
      break;
    case 'SET_BG':
      setBackgroundColor(msg.color);
      break;
    case 'SET_THEME': {
      const palette = COLOR_THEMES[msg.theme];
      if (palette) {
        appState.theme = msg.theme;
        particles.setColorTheme(...palette);
      }
      break;
    }
    case 'SET_CUSTOM_THEME': {
      const base = new THREE.Color(msg.hex);
      const mid = base.clone().offsetHSL(0.08, 0.05, 0.05);
      const inner = base.clone().offsetHSL(-0.12, 0.1, -0.05);
      appState.theme = '';
      particles.setColorTheme(`#${base.getHexString()}`, `#${mid.getHexString()}`, `#${inner.getHexString()}`);
      break;
    }
    case 'SET_GLOW':
      appState.glow = msg.value;
      bloomPass.strength = msg.value;
      break;
    case 'SET_COUNT':
      appState.count = msg.value;
      particles.setParticleCount(msg.value);
      break;
    case 'SET_SPREAD':
      appState.spread = msg.value;
      particles.setSpread(msg.value);
      break;
    case 'SET_SPEED':
      appState.speed = msg.value;
      particles.setSpeedMultiplier(msg.value);
      break;
    case 'TOGGLE_HUD':
      document.body.classList.toggle('hud-hidden');
      break;
    case 'RESET_DEFAULTS':
      setMode('orb', false);
      setBackgroundColor('#030508');
      appState.theme = 'emerald';
      particles.setColorTheme(...COLOR_THEMES.emerald);
      appState.glow = 0.95;
      bloomPass.strength = 0.95;
      appState.count = 650;
      particles.setParticleCount(650);
      appState.spread = 1.0;
      particles.setSpread(1.0);
      appState.speed = 1.0;
      particles.setSpeedMultiplier(1.0);
      broadcastFullState();
      break;
  }
});

let lastMouseX = 0;
let lastMouseY = 0;

// Mouse fallback when no hand is detected
window.addEventListener('pointermove', (e) => {
  if (handDetected) return;
  const nx = (e.clientX / window.innerWidth) * 2 - 1;
  const ny = -(e.clientY / window.innerHeight) * 2 + 1;
  particles.setHandPosition(nx * 0.7, ny * 0.7);
  const dx = nx - lastMouseX;
  const dy = ny - lastMouseY;
  if (Math.hypot(dx, dy) > 0.004) {
    particles.setPointDirection(dx, dy);
  }
  lastMouseX = nx;
  lastMouseY = ny;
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

btnHud.addEventListener('click', () => {
  document.body.classList.toggle('hud-hidden');
});

btnControls.addEventListener('click', () => {
  if (controlsWin && !controlsWin.closed) {
    controlsWin.focus();
  } else {
    controlsWin = window.open(
      './controls.html',
      'SparkleControls',
      'width=410,height=840,resizable=yes'
    );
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

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();
  particles.update(dt);
  composer.render();
}

animate();
