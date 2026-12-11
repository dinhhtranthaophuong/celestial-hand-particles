import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

function dist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z || 0) - (b.z || 0);
  return Math.hypot(dx, dy, dz);
}

/**
 * Classifies MediaPipe 21 hand landmarks into one of 5 particle modes:
 * 'orb' | 'flow' | 'galaxy' | 'swirl' | 'blades'
 */
function classifyGesture(landmarks) {
  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const palmSize = Math.max(dist(wrist, middleMcp), 0.05);

  const isExtended = (tipIdx, pipIdx) =>
    dist(wrist, landmarks[tipIdx]) > dist(wrist, landmarks[pipIdx]) * 1.12;

  const indexOpen = isExtended(8, 6);
  const middleOpen = isExtended(12, 10);
  const ringOpen = isExtended(16, 14);
  const pinkyOpen = isExtended(20, 18);

  // Thumb is extended if tip is far from pinky MCP (17) relative to palm
  const thumbOpen = dist(landmarks[4], landmarks[17]) > palmSize * 1.05;

  // Pinch distance between thumb tip (4) and index tip (8)
  const pinchDist = dist(landmarks[4], landmarks[8]);
  if (pinchDist < palmSize * 0.36 && (middleOpen || ringOpen || !indexOpen)) {
    return 'galaxy';
  }

  // 3 fingers (Thumb + Index + Pinky extended, Middle & Ring curled) -> Celestial Blades
  if (thumbOpen && indexOpen && !middleOpen && !ringOpen && pinkyOpen) {
    return 'blades';
  }

  // Fist (all 4 fingers curled) -> Swirl Sphere
  if (!indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    return 'swirl';
  }

  // 1 or 2 fingers (Index, or Index + Middle) -> Vortex Flow
  if (indexOpen && !ringOpen && !pinkyOpen) {
    return 'flow';
  }

  // Open palm (4-5 fingers) -> Radiant Orb
  return 'orb';
}

export class HandTracker {
  constructor(videoEl, canvasEl) {
    this.video = videoEl;
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.lastVideoTime = -1;

    this.state = {
      detected: false,
      mode: 'orb',
      x: 0, // [-1, 1] mirrored
      y: 0, // [-1, 1]
      pinchStrength: 0,
      speed: 0
    };

    this._pendingMode = 'orb';
    this._pendingCount = 0;
    this._prevX = 0;
    this._prevY = 0;
  }

  async init() {
    if (this.landmarker) return;
    const vision = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
    );
    this.landmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath:
          'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        delegate: 'GPU'
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55
    });
  }

  async start() {
    await this.init();
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: 'user' },
      audio: false
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.canvas.width = this.video.videoWidth || 640;
    this.canvas.height = this.video.videoHeight || 480;
    this.running = true;
  }

  stop() {
    this.running = false;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
    this.state.detected = false;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  update() {
    if (!this.running || !this.landmarker || this.video.readyState < 2) {
      return this.state;
    }

    const now = performance.now();
    if (this.video.currentTime === this.lastVideoTime) {
      return this.state;
    }
    this.lastVideoTime = this.video.currentTime;

    const result = this.landmarker.detectForVideo(this.video, now);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    if (result.landmarks && result.landmarks.length > 0) {
      const lm = result.landmarks[0];
      this.drawSkeleton(lm);

      // Palm center (average of wrist 0 and middle MCP 9)
      const cx = (lm[0].x + lm[9].x) * 0.5;
      const cy = (lm[0].y + lm[9].y) * 0.5;

      // Mirror X so moving hand right moves effect right
      const targetX = (0.5 - cx) * 2.0;
      const targetY = (0.5 - cy) * 2.0;

      this.state.x += (targetX - this.state.x) * 0.25;
      this.state.y += (targetY - this.state.y) * 0.25;
      this.state.speed = Math.hypot(this.state.x - this._prevX, this.state.y - this._prevY);
      this._prevX = this.state.x;
      this._prevY = this.state.y;

      const rawMode = classifyGesture(lm);
      if (rawMode === this._pendingMode) {
        this._pendingCount++;
        if (this._pendingCount >= 3) {
          this.state.mode = rawMode;
        }
      } else {
        this._pendingMode = rawMode;
        this._pendingCount = 1;
      }

      this.state.detected = true;
    } else {
      this.state.detected = false;
      this.state.speed *= 0.85;
    }

    return this.state;
  }

  drawSkeleton(lm) {
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.ctx.strokeStyle = 'rgba(114, 245, 158, 0.85)';
    this.ctx.lineWidth = 2;

    for (const [a, b] of HAND_CONNECTIONS) {
      this.ctx.beginPath();
      this.ctx.moveTo(lm[a].x * w, lm[a].y * h);
      this.ctx.lineTo(lm[b].x * w, lm[b].y * h);
      this.ctx.stroke();
    }

    this.ctx.fillStyle = '#ffd166';
    for (const p of lm) {
      this.ctx.beginPath();
      this.ctx.arc(p.x * w, p.y * h, 3, 0, Math.PI * 2);
      this.ctx.fill();
    }
  }
}
