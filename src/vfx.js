import * as T from '../vendor/three.module.js';

const V3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);

/**
 * Fixed-capacity InstancedMesh low-poly particle pool.
 * Uses swap-remove recycling and preallocated typed arrays to avoid per-frame GC churn.
 */
export class ParticlePool {
  constructor(scene, maxBudget = 280) {
    this.scene = scene;
    this.capacity = Math.max(maxBudget, 320);
    this.budget = Math.min(maxBudget, this.capacity);
    this.active = 0;

    this.geo = new T.DodecahedronGeometry(0.08, 0);
    this.geo.userData.sharedGeo = true;
    this.mat = new T.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    this.mesh = new T.InstancedMesh(this.geo, this.mat, this.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);

    this._dummy = new T.Object3D();
    this._color = new T.Color(0xffffff);
    this.mesh.setColorAt(0, this._color);
    this.mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.count = 0;
    this.scene.add(this.mesh);

    const n = this.capacity;
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.pz = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.age = new Float32Array(n);
    this.life = new Float32Array(n);
    this.size = new Float32Array(n);
    this.gravity = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.r = new Float32Array(n);
    this.g = new Float32Array(n);
    this.b = new Float32Array(n);
    this.rx = new Float32Array(n);
    this.ry = new Float32Array(n);
    this.spin = new Float32Array(n);
  }

  setBudget(maxBudget) {
    this.budget = Math.max(16, Math.min(this.capacity, maxBudget | 0));
    if (this.active > this.budget) {
      this.active = this.budget;
      this.mesh.count = this.active;
    }
  }

  spawn({
    x = 0,
    y = 0,
    z = 0,
    vx = 0,
    vy = 0,
    vz = 0,
    color = 0xffe4a0,
    size = 1,
    life = 0.45,
    gravity = 5.5,
    drag = 2.2,
    spin = 4,
  } = {}) {
    if (this.active >= this.budget) return false;
    const i = this.active++;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = Math.max(0.05, life);
    this.size[i] = size;
    this.gravity[i] = gravity;
    this.drag[i] = drag;
    this._color.setHex(color);
    this.r[i] = this._color.r;
    this.g[i] = this._color.g;
    this.b[i] = this._color.b;
    this.rx[i] = (i * 1.37) % Math.PI;
    this.ry[i] = (i * 2.13) % Math.PI;
    this.spin[i] = spin;
    return true;
  }

  burst(x, y, z, count, opts = {}) {
    const {
      color = 0xffcf86,
      altColor = null,
      speedMin = 1.2,
      speedMax = 3.4,
      upMin = 1.2,
      upMax = 3.6,
      sizeMin = 0.7,
      sizeMax = 1.4,
      lifeMin = 0.25,
      lifeMax = 0.55,
      gravity = 7,
      drag = 2.4,
      spread = 0.12,
    } = opts;
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const col = altColor !== null && k % 2 === 1 ? altColor : color;
      this.spawn({
        x: x + (Math.random() - 0.5) * spread,
        y: y + (Math.random() - 0.5) * spread * 0.5,
        z: z + (Math.random() - 0.5) * spread,
        vx: Math.cos(a) * spd,
        vy: upMin + Math.random() * (upMax - upMin),
        vz: Math.sin(a) * spd,
        color: col,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        life: lifeMin + Math.random() * (lifeMax - lifeMin),
        gravity,
        drag,
        spin: (Math.random() - 0.5) * 10,
      });
    }
  }

  clear() {
    this.active = 0;
    this.mesh.count = 0;
  }

  update(dt) {
    if (this.active === 0) {
      if (this.mesh.count !== 0) this.mesh.count = 0;
      return;
    }
    const step = Math.max(0, Math.min(0.1, dt));
    let i = 0;
    while (i < this.active) {
      this.age[i] += step;
      if (this.age[i] >= this.life[i]) {
        const last = --this.active;
        if (i !== last) {
          this.px[i] = this.px[last];
          this.py[i] = this.py[last];
          this.pz[i] = this.pz[last];
          this.vx[i] = this.vx[last];
          this.vy[i] = this.vy[last];
          this.vz[i] = this.vz[last];
          this.age[i] = this.age[last];
          this.life[i] = this.life[last];
          this.size[i] = this.size[last];
          this.gravity[i] = this.gravity[last];
          this.drag[i] = this.drag[last];
          this.r[i] = this.r[last];
          this.g[i] = this.g[last];
          this.b[i] = this.b[last];
          this.rx[i] = this.rx[last];
          this.ry[i] = this.ry[last];
          this.spin[i] = this.spin[last];
        }
        continue;
      }

      const damp = Math.exp(-this.drag[i] * step);
      this.vx[i] *= damp;
      this.vz[i] *= damp;
      this.vy[i] = this.vy[i] * damp - this.gravity[i] * step;
      this.px[i] += this.vx[i] * step;
      this.py[i] += this.vy[i] * step;
      this.pz[i] += this.vz[i] * step;
      if (this.py[i] < 0.05 && this.vy[i] < 0) {
        this.py[i] = 0.05;
        this.vy[i] *= -0.35;
        this.vx[i] *= 0.7;
        this.vz[i] *= 0.7;
      }
      this.rx[i] += this.spin[i] * step;
      this.ry[i] += this.spin[i] * 0.7 * step;

      const t = this.age[i] / this.life[i];
      const scale = this.size[i] * Math.max(0.02, 1 - t * t);
      this._dummy.position.set(this.px[i], this.py[i], this.pz[i]);
      this._dummy.rotation.set(this.rx[i], this.ry[i], 0);
      this._dummy.scale.setScalar(scale);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);

      this._color.setRGB(this.r[i], this.g[i], this.b[i]);
      this.mesh.setColorAt(i, this._color);
      i++;
    }

    this.mesh.count = this.active;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}

/**
 * Builds and animates jagged multi-segment lightning bolts in place without allocating new buffers per frame.
 */
export function createLightningBolt(from, to, color, strands = 1, jitter = 0.24) {
  const segments = 7;
  const group = new T.Group();
  const entries = [];
  const dir = V3(to.x - from.x, to.y - from.y, to.z - from.z);
  const perpX = Math.abs(dir.z) > 0.01 ? -dir.z : 1;
  const perpZ = Math.abs(dir.x) > 0.01 ? dir.x : 0;
  const len = Math.hypot(perpX, perpZ) || 1;
  const nx = perpX / len;
  const nz = perpZ / len;

  const fillPoints = (arr, spread) => {
    for (let i = 0; i <= segments; i++) {
      const k = i / segments;
      const mid = i === 0 || i === segments ? 0 : Math.sin(k * Math.PI);
      const offset = (Math.random() - 0.5) * 2 * spread * mid;
      const yLift = (Math.random() - 0.35) * spread * 0.9 * mid;
      arr[i * 3] = from.x + dir.x * k + nx * offset;
      arr[i * 3 + 1] = from.y + dir.y * k + yLift;
      arr[i * 3 + 2] = from.z + dir.z * k + nz * offset;
    }
  };

  for (let s = 0; s < strands; s++) {
    const arr = new Float32Array((segments + 1) * 3);
    const spread = jitter * (s === 0 ? 1 : 1.35);
    fillPoints(arr, spread);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(arr, 3));
    const mat = new T.LineBasicMaterial({
      color: s === 0 ? color : 0xffffff,
      transparent: true,
      opacity: s === 0 ? 0.95 : 0.65,
      depthWrite: false,
    });
    const line = new T.Line(geo, mat);
    group.add(line);
    entries.push({ geo, mat, arr, spread });
  }

  return {
    group,
    age: 0,
    life: 0.21,
    jitterTimer: 0,
    rejitter() {
      for (const e of entries) {
        fillPoints(e.arr, e.spread);
        e.geo.attributes.position.needsUpdate = true;
      }
    },
    setOpacity(k) {
      for (let s = 0; s < entries.length; s++) {
        entries[s].mat.opacity = (s === 0 ? 0.95 : 0.65) * k;
      }
    },
    dispose() {
      for (const e of entries) {
        e.geo.dispose();
        e.mat.dispose();
      }
      group.removeFromParent();
    },
  };
}

/**
 * Builds a sustained, multi-layered volumetric spotlight strike beam from the lighthouse lamp to the target point.
 * Runs purely in visual space (2.2s envelope) without affecting simulation timing or damage.
 */
export function createStrikeBeam(from, to, radius, lowQuality = false) {
  const group = new T.Group();
  const geos = [];
  const mats = [];
  const addGeo = (g) => {
    geos.push(g);
    return g;
  };
  const addMat = (m) => {
    mats.push(m);
    return m;
  };

  const dir = to.clone().sub(from);
  const dist = Math.max(0.25, dir.length());
  const mid = from.clone().add(to).multiplyScalar(0.5);

  const beamAlign = new T.Group();
  beamAlign.position.copy(mid);
  beamAlign.quaternion.setFromUnitVectors(V3(0, 1, 0), dir.clone().normalize());
  group.add(beamAlign);

  // 1. Slanted multi-layer beam from lighthouse lamp (bottom/-Y) to impact zone (top/+Y)
  const outerMat = addMat(new T.MeshBasicMaterial({
    color: 0xffd678,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  }));
  const outerCone = new T.Mesh(addGeo(new T.CylinderGeometry(radius * 0.92, 0.22, dist, 20, 1, true)), outerMat);
  beamAlign.add(outerCone);

  const midMat = addMat(new T.MeshBasicMaterial({
    color: 0xffe9a6,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  }));
  const midBeam = new T.Mesh(addGeo(new T.CylinderGeometry(0.45, 0.14, dist, 14, 1, true)), midMat);
  beamAlign.add(midBeam);

  const coreMat = addMat(new T.MeshBasicMaterial({
    color: 0xfffef4,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  }));
  const coreBeam = new T.Mesh(addGeo(new T.CylinderGeometry(0.15, 0.08, dist, 10, 1, true)), coreMat);
  beamAlign.add(coreBeam);

  // 2. Twin counter-rotating helical energy ribbons along the slanted beam
  const spiralGroup = new T.Group();
  beamAlign.add(spiralGroup);
  const spiralMats = [];
  const segs = 40;
  const turns = 3.5;
  for (let s = 0; s < 2; s++) {
    const pts = [];
    const phase = s * Math.PI;
    for (let i = 0; i <= segs; i++) {
      const k = i / segs;
      const a = k * Math.PI * 2 * turns + phase;
      const r = 0.14 + k * (radius * 0.54);
      const y = (k - 0.5) * dist;
      pts.push(V3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    const sGeo = addGeo(new T.BufferGeometry().setFromPoints(pts));
    const sMat = addMat(new T.LineBasicMaterial({
      color: s === 0 ? 0xfff3c4 : 0xffca6b,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }));
    spiralMats.push(sMat);
    spiralGroup.add(new T.Line(sGeo, sMat));
  }

  // 3. Lighthouse emitter flare
  const flareCoreMat = addMat(new T.MeshBasicMaterial({
    color: 0xfffcf0,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }));
  const flareCore = new T.Mesh(addGeo(new T.SphereGeometry(0.32, 10, 8)), flareCoreMat);
  flareCore.position.copy(from);
  group.add(flareCore);

  const flareHaloMat = addMat(new T.MeshBasicMaterial({
    color: 0xffcf70,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }));
  const flareHalo = new T.Mesh(addGeo(new T.SphereGeometry(0.68, 12, 8)), flareHaloMat);
  flareHalo.position.copy(from);
  group.add(flareHalo);

  // 4. Target impact ground pool, rotating prism rings & rising skylight pillars
  const targetAnchor = new T.Group();
  targetAnchor.position.set(to.x, to.y + 0.02, to.z);
  group.add(targetAnchor);

  const poolMat = addMat(new T.MeshBasicMaterial({
    color: 0xffe49c,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  }));
  const pool = new T.Mesh(addGeo(new T.CircleGeometry(radius * 1.06, 36)), poolMat);
  pool.rotation.x = -Math.PI / 2;
  targetAnchor.add(pool);

  const outerRingMat = addMat(new T.MeshBasicMaterial({
    color: 0xfff0b8,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  }));
  const outerRing = new T.Mesh(addGeo(new T.RingGeometry(radius * 0.78, radius * 0.96, 6)), outerRingMat);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.02;
  targetAnchor.add(outerRing);

  const innerRingMat = addMat(new T.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  }));
  const innerRing = new T.Mesh(addGeo(new T.RingGeometry(radius * 0.34, radius * 0.48, 6)), innerRingMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.03;
  targetAnchor.add(innerRing);

  const skyOuterMat = addMat(new T.MeshBasicMaterial({
    color: 0xffd984,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  }));
  const skyOuter = new T.Mesh(addGeo(new T.CylinderGeometry(radius * 0.46, radius * 0.78, 5.5, 16, 1, true)), skyOuterMat);
  skyOuter.position.y = 2.75;
  targetAnchor.add(skyOuter);

  const skyInnerMat = addMat(new T.MeshBasicMaterial({
    color: 0xfffdf2,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  }));
  const skyInner = new T.Mesh(addGeo(new T.CylinderGeometry(0.18, 0.34, 4.2, 12, 1, true)), skyInnerMat);
  skyInner.position.y = 2.1;
  targetAnchor.add(skyInner);

  let impactLight = null;
  if (!lowQuality) {
    impactLight = new T.PointLight(0xffdf8e, 0, radius * 4.2);
    impactLight.position.set(to.x, to.y + 1.4, to.z);
    group.add(impactLight);
  }

  const life = 2.2;

  return {
    group,
    age: 0,
    life,
    moteTimer: 0,
    update(dt, vfx, isLowQuality) {
      this.age += dt;
      const t = this.age;

      let env = 1;
      let widthScale = 1;
      if (t < 0.16) {
        const u = Math.max(0, t / 0.16);
        env = u;
        widthScale = 0.75 + Math.sin(u * Math.PI * 0.85) * 0.48;
      } else if (t < 1.45) {
        env = 0.92 + 0.08 * Math.sin(t * 22);
        widthScale = 1 + 0.05 * Math.sin(t * 16);
      } else {
        const u = Math.min(1, (t - 1.45) / (life - 1.45));
        env = (1 - u) * (1 - u * 0.35);
        widthScale = Math.max(0.14, 1 - u * 0.85);
      }

      outerCone.scale.set(widthScale, 1, widthScale);
      midBeam.scale.set(widthScale, 1, widthScale);
      coreBeam.scale.set(Math.max(0.25, widthScale * 0.95), 1, Math.max(0.25, widthScale * 0.95));
      spiralGroup.scale.set(widthScale, 1, widthScale);
      spiralGroup.rotation.y += dt * 4.8;

      outerMat.opacity = 0.24 * env;
      midMat.opacity = 0.42 * env;
      coreMat.opacity = 0.78 * env;
      spiralMats[0].opacity = 0.75 * env;
      spiralMats[1].opacity = 0.55 * env;

      flareCoreMat.opacity = 0.9 * env;
      flareHaloMat.opacity = 0.45 * env;
      const flarePulse = 0.9 + 0.2 * Math.sin(t * 26);
      flareCore.scale.setScalar(flarePulse * Math.max(0.2, env));
      flareHalo.scale.setScalar(flarePulse * (1 + 0.15 * Math.sin(t * 18)) * Math.max(0.2, env));

      poolMat.opacity = 0.34 * env;
      outerRingMat.opacity = 0.55 * env;
      innerRingMat.opacity = 0.65 * env;
      outerRing.rotation.z += dt * 1.4;
      innerRing.rotation.z -= dt * 2.4;
      const ringScale = 0.96 + 0.06 * Math.sin(t * 14);
      pool.scale.setScalar(ringScale);
      outerRing.scale.setScalar(ringScale);

      skyOuterMat.opacity = 0.2 * env;
      skyInnerMat.opacity = 0.46 * env;
      skyOuter.scale.set(widthScale, 0.92 + 0.12 * Math.sin(t * 10), widthScale);
      skyInner.scale.set(widthScale, 0.95 + 0.1 * Math.sin(t * 14), widthScale);

      if (impactLight) {
        impactLight.intensity = 6.5 * env;
      }

      // Sustained upward warm-gold light motes inside target pool
      if (vfx && t < 1.55) {
        this.moteTimer += dt;
        const interval = isLowQuality ? 0.11 : 0.045;
        if (this.moteTimer >= interval) {
          this.moteTimer = 0;
          const count = isLowQuality ? 1 : 2;
          for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * radius * 0.85;
            vfx.spawn({
              x: to.x + Math.cos(a) * r,
              y: to.y + 0.15,
              z: to.z + Math.sin(a) * r,
              vx: (Math.random() - 0.5) * 0.35,
              vy: 1.5 + Math.random() * 1.8,
              vz: (Math.random() - 0.5) * 0.35,
              color: i === 0 ? 0xfff0b0 : 0xffcf70,
              size: 0.6 + Math.random() * 0.45,
              life: 0.45 + Math.random() * 0.3,
              gravity: -1.8,
              drag: 0.8,
            });
          }
        }
      }
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      group.removeFromParent();
    },
  };
}
