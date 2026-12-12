import * as THREE from 'three';

const MAX_PARTICLES = 5000;
const DEFAULT_PARTICLE_COUNT = 650;
const STAR_COUNT = 600;
const SILK_LEN = 440;

const MODES = {
  orb: 0,
  flow: 1,
  galaxy: 2,
  swirl: 3,
  blades: 4
};

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  varying vec3 vColor;
  varying vec2 vUv;

  void main() {
    vColor = aColor;
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uBladeMix;
  varying vec3 vColor;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;

    // Sharp glowing streak/needle for normal modes
    float streak = exp(-abs(p.x) * 4.8) * exp(-abs(p.y) * 1.6);
    float core = exp(-(p.x * p.x * 16.0 + p.y * p.y * 4.0));

    // Sword shape: 2 perpendicular light beams — long vertical beam + shorter horizontal beam near top (p.y = 0.38)
    float verticalBeam = exp(-abs(p.x) * 8.5) * smoothstep(1.0, 0.08, abs(p.y));
    float horizontalBeam = exp(-abs(p.y - 0.38) * 15.0) * exp(-abs(p.x) * 2.3);
    float swordCore = exp(-abs(p.x) * 18.0) * smoothstep(0.95, 0.15, abs(p.y))
                    + exp(-abs(p.y - 0.38) * 26.0) * exp(-abs(p.x) * 3.8);
    float bladeShape = max(verticalBeam, horizontalBeam * 0.95) + swordCore * 0.45;

    float intensity = mix(streak + core * 0.9, bladeShape * 1.25, uBladeMix);
    if (intensity < 0.02) discard;

    float coreMix = mix(core * 0.55, clamp(swordCore * 0.65, 0.0, 0.8), uBladeMix);
    vec3 finalColor = mix(vColor, vec3(1.0, 0.96, 0.82), coreMix);
    gl_FragColor = vec4(finalColor * intensity * 0.38, intensity * 0.45);
  }
`;

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    this.mode = 'orb';
    this.handPos = new THREE.Vector3(0, 0, 0);
    this.targetHandPos = new THREE.Vector3(0, 0, 0);
    this._prevHandPos = new THREE.Vector3(0, 0, 0);
    this._handVel = new THREE.Vector2(0, 0);
    this._moveDir = new THREE.Vector2(1, 0.2).normalize();
    this._smoothSpeed = 0;
    this.pointDir = new THREE.Vector2(1, 0.35).normalize();
    this.bladeMix = 0;
    this.activeCount = DEFAULT_PARTICLE_COUNT;
    this.spread = 1.0;
    this.speedMultiplier = 1.0;
    this.simTime = 0;
    this.transitionMix = 1.0;

    this._dummy = new THREE.Object3D();
    this._target = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._quat = new THREE.Quaternion();
    this._silkPos = new THREE.Vector3();
    this._silkTan = new THREE.Vector3();
    this._stepVec = new THREE.Vector3();
    this._silkDir = new THREE.Vector2(1, 0.25).normalize();
    this._silkAcc = 0;

    this.silkPath = Array.from({ length: SILK_LEN }, (_, k) =>
      new THREE.Vector3(
        -k * 0.14,
        Math.sin(k * 0.06) * 0.55,
        Math.cos(k * 0.05) * 0.35
      )
    );

    this._initStars();
    this._initParticles();
  }

  _initStars() {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(STAR_COUNT * 3);
    for (let i = 0; i < STAR_COUNT; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 45;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 30;
      positions[i * 3 + 2] = -8 - Math.random() * 18;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x9ec5b8,
      size: 0.06,
      transparent: true,
      opacity: 0.55
    });
    this.stars = new THREE.Points(geo, mat);
    this.scene.add(this.stars);
  }

  _initParticles() {
    const baseGeo = new THREE.PlaneGeometry(0.22, 0.48);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uBladeMix: { value: 0 }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });

    this.mesh = new THREE.InstancedMesh(baseGeo, this.material, MAX_PARTICLES);
    this.mesh.count = this.activeCount;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const colors = new Float32Array(MAX_PARTICLES * 3);
    this.particles = [];

    const cGreen = new THREE.Color('#4af588');
    const cGold = new THREE.Color('#ffd452');
    const cOrange = new THREE.Color('#ff5e2b');

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const phi = Math.acos(Math.max(-1, Math.min(1, 1 - (2 * (i + 0.5)) / this.activeCount)));
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const radialSeed = Math.pow(Math.random(), 0.65);

      this.particles.push({
        pos: new THREE.Vector3(
          (Math.random() - 0.5) * 6,
          (Math.random() - 0.5) * 6,
          (Math.random() - 0.5) * 6
        ),
        vel: new THREE.Vector3(1, 0.35, 0).normalize().multiplyScalar(5),
        phi,
        theta,
        radialSeed,
        speed: 0.6 + Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2,
        flowScale: 1.0,
        prevU: 0,
        bladeX: (Math.random() - 0.5) * 16,
        bladeY: (Math.random() - 0.5) * 12,
        bladeZ: (Math.random() - 0.5) * 6 - 1
      });

      const col = new THREE.Color();
      if (radialSeed < 0.35) {
        col.lerpColors(cOrange, cGold, radialSeed / 0.35);
      } else {
        col.lerpColors(cGold, cGreen, (radialSeed - 0.35) / 0.65);
      }
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    baseGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
    this.colorAttr = baseGeo.attributes.aColor;
    this.scene.add(this.mesh);
  }

  setMode(mode) {
    if (!(mode in MODES) || mode === this.mode) return;
    if (mode === 'flow') {
      // Seed silkPath from current handPos so particles transition smoothly from previous mode
      const dx = this.pointDir.x;
      const dy = this.pointDir.y;
      this._silkDir.set(dx, dy).normalize();
      for (let k = 0; k < SILK_LEN; k++) {
        this.silkPath[k].set(
          this.handPos.x - dx * k * 0.09,
          this.handPos.y - dy * k * 0.09,
          Math.sin(k * 0.07) * 0.4
        );
      }
    }
    this.transitionMix = 0.0;
    this.mode = mode;
  }

  setColorTheme(outerHex, midHex, innerHex) {
    const cOuter = new THREE.Color(outerHex);
    const cMid = new THREE.Color(midHex);
    const cInner = new THREE.Color(innerHex);
    const col = new THREE.Color();
    const arr = this.colorAttr.array;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const r = this.particles[i].radialSeed;
      if (r < 0.35) {
        col.lerpColors(cInner, cMid, r / 0.35);
      } else {
        col.lerpColors(cMid, cOuter, (r - 0.35) / 0.65);
      }
      arr[i * 3] = col.r;
      arr[i * 3 + 1] = col.g;
      arr[i * 3 + 2] = col.b;
    }

    this.colorAttr.needsUpdate = true;
  }

  setParticleCount(count) {
    const clamped = Math.max(100, Math.min(MAX_PARTICLES, Math.round(count)));
    this.activeCount = clamped;
    this.mesh.count = clamped;
    for (let i = 0; i < clamped; i++) {
      this.particles[i].phi = Math.acos(1 - (2 * (i + 0.5)) / clamped);
    }
  }

  setSpread(spread) {
    this.spread = Math.max(0.4, Math.min(2.2, spread));
  }

  setSpeedMultiplier(speed) {
    this.speedMultiplier = Math.max(0.2, Math.min(3.0, speed));
  }

  setHandPosition(nx, ny) {
    this.targetHandPos.set(nx * 5.2, ny * 3.2, 0);
  }

  setPointDirection(dx, dy) {
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const tx = dx / len;
    const ty = dy / len;
    this.pointDir.x += (tx - this.pointDir.x) * 0.18;
    this.pointDir.y += (ty - this.pointDir.y) * 0.18;
    this.pointDir.normalize();
  }

  update(dt) {
    const safeDt = Math.min(dt, 0.05) * this.speedMultiplier;
    this.simTime += safeDt;
    const time = this.simTime;

    this.handPos.lerp(this.targetHandPos, 0.28);

    this.transitionMix = Math.min(1.0, this.transitionMix + safeDt * 0.75);
    const morphFactor = 0.3 + 0.7 * this.transitionMix;

    const isBlades = this.mode === 'blades';
    this.bladeMix += ((isBlades ? 1 : 0) - this.bladeMix) * 0.035;
    this.material.uniforms.uBladeMix.value = this.bladeMix;

    this.stars.rotation.y = time * 0.015;

    if (this.mode === 'flow') {
      // When hand moves, steer & follow handPos; when hand stops, keep gliding straight
      // in the last direction and curve smoothly back when hitting any screen edge.
      const stepDist = 0.125 * this.spread;

      this._stepVec.subVectors(this.handPos, this._prevHandPos);
      const handMove = this._stepVec.length();
      const handIsMoving = handMove > 0.025;

      if (handIsMoving) {
        this._stepVec.normalize();
        this._silkDir.x += (this._stepVec.x - this._silkDir.x) * 0.09;
        this._silkDir.y += (this._stepVec.y - this._silkDir.y) * 0.09;
        this._silkDir.normalize();
      }

      const head = this.silkPath[0];
      // Smooth curved rebound near the 4 screen edges (no sharp corners)
      const edgeX = 6.6;
      const edgeY = 4.0;
      const turnRate = 0.12;

      if (head.x > edgeX && this._silkDir.x > -0.85) {
        const depth = Math.min(1.5, (head.x - edgeX) / 1.2);
        this._silkDir.x -= depth * turnRate;
        if (Math.abs(this._silkDir.y) < 0.25) {
          this._silkDir.y += (this._silkDir.y >= 0 ? 1 : -1) * 0.05;
        }
      } else if (head.x < -edgeX && this._silkDir.x < 0.85) {
        const depth = Math.min(1.5, (-edgeX - head.x) / 1.2);
        this._silkDir.x += depth * turnRate;
        if (Math.abs(this._silkDir.y) < 0.25) {
          this._silkDir.y += (this._silkDir.y >= 0 ? 1 : -1) * 0.05;
        }
      }

      if (head.y > edgeY && this._silkDir.y > -0.85) {
        const depth = Math.min(1.5, (head.y - edgeY) / 0.9);
        this._silkDir.y -= depth * turnRate;
        if (Math.abs(this._silkDir.x) < 0.25) {
          this._silkDir.x += (this._silkDir.x >= 0 ? 1 : -1) * 0.05;
        }
      } else if (head.y < -edgeY && this._silkDir.y < 0.85) {
        const depth = Math.min(1.5, (-edgeY - head.y) / 0.9);
        this._silkDir.y += depth * turnRate;
        if (Math.abs(this._silkDir.x) < 0.25) {
          this._silkDir.x += (this._silkDir.x >= 0 ? 1 : -1) * 0.05;
        }
      }
      this._silkDir.normalize();

      const distToHand = head.distanceTo(this.handPos);
      const moveSpeed = handIsMoving
        ? Math.max(4.5, Math.min(9.5, distToHand * 4.5))
        : 5.5;

      this._silkAcc += moveSpeed * safeDt;
      while (this._silkAcc >= stepDist) {
        this._silkAcc -= stepDist;
        const curHead = this.silkPath[0];
        let dirX = this._silkDir.x;
        let dirY = this._silkDir.y;

        if (handIsMoving && distToHand > 0.05) {
          const pull = Math.min(0.45, distToHand * 0.15);
          const toHandX = (this.handPos.x - curHead.x) / distToHand;
          const toHandY = (this.handPos.y - curHead.y) / distToHand;
          dirX = dirX * (1.0 - pull) + toHandX * pull;
          dirY = dirY * (1.0 - pull) + toHandY * pull;
          const dLen = Math.hypot(dirX, dirY) || 1;
          dirX /= dLen;
          dirY /= dLen;
        }

        const nx = Math.max(-8.4, Math.min(8.4, curHead.x + dirX * stepDist));
        const ny = Math.max(-5.1, Math.min(5.1, curHead.y + dirY * stepDist));
        const nz = Math.sin(time * 1.4) * 0.7;

        this.silkPath.pop();
        this.silkPath.unshift(new THREE.Vector3(nx, ny, nz));
      }
    }
    this._prevHandPos.copy(this.handPos);

    for (let i = 0; i < this.activeCount; i++) {
      const p = this.particles[i];
      let scaleX = 1.0;
      let scaleY = 1.0;

      // Smoothly fade 1/2 of particles in/out when entering or leaving 'flow' mode
      const targetFlowScale = (this.mode === 'flow' && i % 2 !== 0) ? 0.0 : 1.0;
      p.flowScale += (targetFlowScale - p.flowScale) * 0.04;

      if (this.mode === 'orb') {
        const pulse = 1 + Math.sin(time * 2.4 + p.radialSeed * 4.0) * 0.08;
        const r = (1.1 + p.radialSeed * 2.7) * pulse * this.spread;
        const t = p.theta + time * 0.2;
        this._target.set(
          this.handPos.x + r * Math.sin(p.phi) * Math.cos(t),
          this.handPos.y + r * Math.cos(p.phi),
          r * Math.sin(p.phi) * Math.sin(t)
        );
        p.pos.lerp(this._target, 0.09 * morphFactor);
        this._dir.copy(p.pos).sub(this.handPos).normalize();
        scaleX = 0.72;
        scaleY = 1.3 + p.radialSeed * 0.7;
      } else if (this.mode === 'flow') {
        const visibleCount = Math.max(1, Math.floor(this.activeCount / 2));
        const visIdx = Math.floor(i / 2);
        const isSubStream = (i % 2 === 0) && (visIdx % 4 === 0);
        const subId = isSubStream ? (Math.floor(visIdx / 4) % 4) : -1;

        let rank;
        if (isSubStream) {
          // Sparse sub-stream distributed evenly along the full length
          const subCount = Math.max(1, Math.floor(visibleCount / 16));
          const subPos = Math.floor(visIdx / 16) % subCount;
          rank = subPos / Math.max(1, subCount - 1);
        } else {
          rank = (i % 2 === 0)
            ? visIdx / Math.max(1, visibleCount - 1)
            : i / Math.max(1, this.activeCount - 1);
        }

        const fIdx = rank * (SILK_LEN - 1);
        const idx0 = Math.floor(fIdx);
        const idx1 = Math.min(SILK_LEN - 1, idx0 + 1);
        const frac = fIdx - idx0;

        this._silkPos.lerpVectors(this.silkPath[idx0], this.silkPath[idx1], frac);
        this._silkTan.subVectors(
          this.silkPath[Math.max(0, idx0 - 1)],
          this.silkPath[Math.min(SILK_LEN - 1, idx0 + 1)]
        );
        if (this._silkTan.lengthSq() < 1e-6) {
          this._silkTan.set(this._silkDir.x, this._silkDir.y, 0);
        } else {
          this._silkTan.normalize();
        }

        const perpX = -this._silkTan.y;
        const perpY = this._silkTan.x;

        // Flare out to both sides when touching any of the 4 screen edges
        const edgeProx = Math.max(
          Math.abs(this._silkPos.x) / 7.4,
          Math.abs(this._silkPos.y) / 4.5
        );
        const edgeSplash = Math.pow(Math.max(0, (edgeProx - 0.68) / 0.32), 1.5);

        let lateral;
        let zOff;
        let followRate;

        if (isSubStream) {
          // Dynamic sub-stream: randomly splits apart or merges back into main stream / siblings,
          // sometimes running parallel, sometimes braiding & crossing diagonally over the main stream.
          const k = subId;
          const splitFactor = Math.max(0, Math.sin(time * (0.42 + k * 0.21) + k * 2.1));
          const phaseArg = rank * (5.5 + k * 3.2) - time * (1.35 + k * 0.32) + k * 1.7;
          const crossWave = Math.sin(phaseArg);
          const parallelBias = Math.cos(time * (0.48 + k * 0.17) + k * 1.3) * 0.6;
          const amp = (1.5 + k * 0.45) * splitFactor * this.spread;
          const subOffset = (crossWave + parallelBias) * amp;

          const thinJitter = (p.radialSeed - 0.5) * 0.16 * this.spread;
          lateral = subOffset + thinJitter + Math.sin(p.theta) * edgeSplash * 2.2 * this.spread;
          zOff = Math.cos(phaseArg * 0.8 + k) * 0.85 * splitFactor * this.spread;
          followRate = (0.07 + (1.0 - rank) * 0.1) * morphFactor;

          // Tilt streak direction along its crossing slope
          const dSlope = Math.cos(phaseArg) * 0.32 * splitFactor;
          this._silkTan.x += perpX * dSlope;
          this._silkTan.y += perpY * dSlope;
          this._silkTan.normalize();
        } else {
          // Organic swelling and narrowing along the main ribbon body
          const swellA = Math.sin(rank * 11.0 - time * 2.1);
          const swellB = Math.sin(rank * 23.0 + time * 1.4) * 0.65;
          const swellC = Math.cos(rank * 7.0 - time * 0.9) * 0.5;
          const bulge = Math.max(0.25, 1.0 + (swellA + swellB + swellC) * 0.65);

          const thinSpread = (0.09 + Math.pow(rank, 0.85) * 0.22) * bulge * this.spread;
          const splashSpread = edgeSplash * 2.6 * this.spread;
          const waterSpread = thinSpread + splashSpread;

          const sideSign = Math.sin(p.theta * 3.1 + p.phase);
          const waterRipple = Math.sin(time * 2.8 - rank * 12.0 + p.phase) * 0.35 * thinSpread;
          lateral = sideSign * waterSpread + waterRipple;
          zOff = Math.cos(p.theta * 2.3 + time * 1.2) * (0.12 + edgeSplash * 0.8) * this.spread;
          followRate = (0.06 + (1.0 - rank) * 0.12) * morphFactor;
        }

        this._target.set(
          this._silkPos.x + perpX * lateral,
          this._silkPos.y + perpY * lateral,
          this._silkPos.z + zOff
        );

        p.pos.lerp(this._target, followRate);

        this._dir.copy(this._silkTan);
        scaleX = isSubStream ? 0.62 : 0.7;
        scaleY = isSubStream ? 1.35 : (1.45 + (1.0 - rank) * 0.45);
      } else if (this.mode === 'galaxy') {
        const beltAngle = p.theta * 0.25 + time * (0.42 + (1 - p.radialSeed) * 0.45);
        const radius = (1.4 + p.radialSeed * 6.2) * this.spread;
        this._target.set(
          this.handPos.x * 0.5 + Math.cos(beltAngle) * radius,
          this.handPos.y * 0.6 + Math.sin(beltAngle * 2.0 + time) * 0.45 + (p.radialSeed - 0.5) * 0.55 * this.spread,
          Math.sin(beltAngle) * radius * 0.75
        );
        this._dir.set(-Math.sin(beltAngle), 0.08, Math.cos(beltAngle) * 0.75).normalize();
        p.pos.lerp(this._target, 0.08 * morphFactor);
        scaleX = 0.74;
        scaleY = 1.55;
      } else if (this.mode === 'swirl') {
        const spin = time * 1.8;
        const r = 2.35 * (0.35 + 0.65 * Math.sin(p.phi)) * this.spread;
        const spiralTheta = p.theta + spin + p.phi * 2.5;
        this._target.set(
          this.handPos.x + r * Math.sin(p.phi) * Math.cos(spiralTheta),
          this.handPos.y + r * Math.cos(p.phi),
          r * Math.sin(p.phi) * Math.sin(spiralTheta)
        );
        p.pos.lerp(this._target, 0.12 * morphFactor);
        this._dir.set(-Math.sin(spiralTheta), 0.35, Math.cos(spiralTheta)).normalize();
        scaleX = 0.72;
        scaleY = 1.4;
      } else if (this.mode === 'blades') {
        const angle = p.phase + time * p.speed * 1.15;
        const wave = Math.sin(time * 1.5 + p.theta * 0.4) * 1.6 * this.spread;
        const orbitR = (1.6 + p.radialSeed * 3.8) * this.spread;
        this._target.set(
          this.handPos.x + Math.cos(angle) * orbitR + wave,
          this.handPos.y + Math.sin(angle * 0.8 + p.phi) * (1.2 + p.radialSeed * 2.2) * this.spread,
          Math.sin(angle) * 2.6 * this.spread
        );
        p.pos.lerp(this._target, 0.055 * morphFactor);
        // Keep swords strictly upright while orbiting
        this._dir.set(0, 1, 0);

        // Random per-sword pulsing scale up and down
        const pulseScale = 0.55 + 0.85 * (0.5 + 0.5 * Math.sin(time * (1.6 + p.speed * 1.5) + p.phase * 2.7));
        scaleX = 1.6 * pulseScale;
        scaleY = (2.2 + p.speed * 0.5) * pulseScale;
      }

      const nearBoost = (1.0 + Math.max(0, p.pos.z) * 0.12) * p.flowScale;
      this._dummy.position.copy(p.pos);
      if (this._dir.lengthSq() > 0.0001) {
        this._quat.setFromUnitVectors(this._up, this._dir);
        this._dummy.quaternion.copy(this._quat);
      }
      this._dummy.scale.set(scaleX * nearBoost, scaleY * nearBoost, 1);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
