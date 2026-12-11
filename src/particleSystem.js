import * as THREE from 'three';

const MAX_PARTICLES = 5000;
const DEFAULT_PARTICLE_COUNT = 2600;
const STAR_COUNT = 600;

const MODES = {
  orb: 0,
  flow: 1,
  galaxy: 2,
  swirl: 3,
  blades: 4
};

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aScale;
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

    // Default glowing streak/diamond shape
    float streak = exp(-abs(p.x) * 4.5) * exp(-abs(p.y) * 1.8);
    float core = exp(-(p.x * p.x * 16.0 + p.y * p.y * 4.0));

    // Cross-guard + vertical blade highlight for "blades" mode
    float bladeShaft = exp(-abs(p.x) * 7.5) * smoothstep(1.0, 0.2, abs(p.y));
    float crossGuard = exp(-abs(p.y + 0.35) * 14.0) * exp(-abs(p.x) * 2.2);
    float bladeShape = max(bladeShaft, crossGuard * 0.9);

    float intensity = mix(streak + core * 0.9, bladeShape * 1.35, uBladeMix);
    if (intensity < 0.02) discard;

    vec3 finalColor = mix(vColor, vec3(1.0, 0.96, 0.8), core * 0.55);
    gl_FragColor = vec4(finalColor * intensity * 1.4, intensity);
  }
`;

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    this.mode = 'orb';
    this.handPos = new THREE.Vector3(0, 0, 0);
    this.bladeMix = 0;
    this.activeCount = DEFAULT_PARTICLE_COUNT;
    this.spread = 1.0;

    this._dummy = new THREE.Object3D();
    this._target = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._quat = new THREE.Quaternion();

    this._initStars();
    this._initParticles();
    this._initHalo();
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
    const baseGeo = new THREE.PlaneGeometry(0.14, 0.42);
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
      // Fibonacci sphere distribution for symmetric orb & swirl
      const phi = Math.acos(1 - (2 * (i + 0.5)) / this.activeCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const radialSeed = Math.pow(Math.random(), 0.65);

      const p = {
        pos: new THREE.Vector3(
          (Math.random() - 0.5) * 6,
          (Math.random() - 0.5) * 6,
          (Math.random() - 0.5) * 6
        ),
        vel: new THREE.Vector3(),
        phi,
        theta,
        radialSeed,
        speed: 0.6 + Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2,
        bladeX: (Math.random() - 0.5) * 16,
        bladeY: (Math.random() - 0.5) * 12,
        bladeZ: (Math.random() - 0.5) * 6 - 1
      };
      this.particles.push(p);

      // Color gradient: inner warm orange-gold, outer emerald green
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

  setHaloColor(outerHex, innerHex = outerHex) {
    this.haloRing.material.color.set(outerHex);
    this.haloInner.material.color.set(innerHex);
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

  _initHalo() {
    const haloGroup = new THREE.Group();
    const ringGeo = new THREE.TorusGeometry(3.2, 0.045, 16, 120);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffdf7a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending
    });
    this.haloRing = new THREE.Mesh(ringGeo, ringMat);
    this.haloRing.rotation.x = Math.PI * 0.42;

    const innerGeo = new THREE.TorusGeometry(2.65, 0.02, 12, 100);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0x72f59e,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending
    });
    this.haloInner = new THREE.Mesh(innerGeo, innerMat);
    this.haloInner.rotation.x = Math.PI * 0.42;

    haloGroup.add(this.haloRing, this.haloInner);
    haloGroup.position.set(0, 3.3, -1.5);
    this.haloGroup = haloGroup;
    this.scene.add(haloGroup);
  }

  setMode(mode) {
    if (mode in MODES) {
      this.mode = mode;
    }
  }

  setHandPosition(nx, ny) {
    // Map normalized [-1, 1] to world coordinates
    this.handPos.x += (nx * 4.5 - this.handPos.x) * 0.15;
    this.handPos.y += (ny * 2.8 - this.handPos.y) * 0.15;
  }

  update(time, dt) {
    const safeDt = Math.min(dt, 0.05);
    const isBlades = this.mode === 'blades';
    this.bladeMix += ((isBlades ? 1 : 0) - this.bladeMix) * 0.08;
    this.material.uniforms.uBladeMix.value = this.bladeMix;

    // Halo fade & rotation
    this.haloRing.material.opacity = this.bladeMix * 0.85;
    this.haloInner.material.opacity = this.bladeMix * 0.55;
    this.haloGroup.rotation.z = time * 0.25;
    this.haloGroup.position.x = this.handPos.x * 0.25;

    this.stars.rotation.y = time * 0.015;

    for (let i = 0; i < this.activeCount; i++) {
      const p = this.particles[i];
      let scaleX = 1.0;
      let scaleY = 1.0;

      if (this.mode === 'orb') {
        const pulse = 1 + Math.sin(time * 2.4 + p.radialSeed * 4.0) * 0.08;
        const r = (1.1 + p.radialSeed * 2.7) * pulse * this.spread;
        const rot = time * 0.2;
        const t = p.theta + rot;
        this._target.set(
          this.handPos.x + r * Math.sin(p.phi) * Math.cos(t),
          this.handPos.y + r * Math.cos(p.phi),
          r * Math.sin(p.phi) * Math.sin(t)
        );
        p.pos.lerp(this._target, 0.09);
        this._dir.copy(p.pos).sub(this.handPos).normalize();
        scaleY = 1.3 + p.radialSeed * 0.7;
      } else if (this.mode === 'flow') {
        const angle = p.phase + time * p.speed * 1.4;
        const wave = Math.sin(time * 1.7 + p.theta * 0.4) * 1.8 * this.spread;
        const spread = (1.8 + p.radialSeed * 3.8) * this.spread;
        this._target.set(
          this.handPos.x + Math.cos(angle) * spread + wave,
          this.handPos.y + Math.sin(angle * 0.8 + p.phi) * (1.2 + p.radialSeed * 2.2) * this.spread,
          Math.sin(angle) * 2.5 * this.spread
        );
        this._dir.copy(this._target).sub(p.pos);
        p.pos.lerp(this._target, 0.045);
        if (this._dir.lengthSq() > 0.0001) {
          this._dir.normalize();
        } else {
          this._dir.set(1, 0, 0);
        }
        scaleY = 1.6;
      } else if (this.mode === 'galaxy') {
        const beltAngle = p.theta * 0.25 + time * (0.35 + (1 - p.radialSeed) * 0.4);
        const radius = (1.2 + p.radialSeed * 5.8) * this.spread;
        this._target.set(
          this.handPos.x * 0.5 + Math.cos(beltAngle) * radius,
          this.handPos.y * 0.6 + Math.sin(beltAngle * 2.0 + time) * 0.45 + (p.radialSeed - 0.5) * 0.6 * this.spread,
          Math.sin(beltAngle) * radius * 0.45
        );
        this._dir.set(-Math.sin(beltAngle), 0.08, Math.cos(beltAngle) * 0.45).normalize();
        p.pos.lerp(this._target, 0.07);
        scaleY = 1.5;
      } else if (this.mode === 'swirl') {
        const spin = time * 1.8;
        const r = 2.35 * (0.35 + 0.65 * Math.sin(p.phi)) * this.spread;
        const spiralTheta = p.theta + spin + p.phi * 2.5;
        this._target.set(
          this.handPos.x + r * Math.sin(p.phi) * Math.cos(spiralTheta),
          this.handPos.y + r * Math.cos(p.phi),
          r * Math.sin(p.phi) * Math.sin(spiralTheta)
        );
        p.pos.lerp(this._target, 0.12);
        this._dir.set(-Math.sin(spiralTheta), 0.35, Math.cos(spiralTheta)).normalize();
        scaleY = 1.4;
      } else if (this.mode === 'blades') {
        p.bladeY += safeDt * (3.2 + p.speed * 2.4);
        if (p.bladeY > 6.5) {
          p.bladeY = -6.5;
          p.bladeX = (Math.random() - 0.5) * 16 + this.handPos.x * 0.3;
        }
        this._target.set(p.bladeX * this.spread, p.bladeY, p.bladeZ * this.spread);
        p.pos.lerp(this._target, 0.18);
        this._dir.set(0, 1, 0);
        scaleX = 1.35;
        scaleY = 2.8 + p.speed * 0.8;
      }

      this._dummy.position.copy(p.pos);
      if (this._dir.lengthSq() > 0.0001) {
        this._quat.setFromUnitVectors(this._up, this._dir);
        this._dummy.quaternion.copy(this._quat);
      }
      this._dummy.scale.set(scaleX, scaleY, 1);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
