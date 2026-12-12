import * as T from '../vendor/three.module.js';
import { TYPES, stats, CONFIG, ENEMIES, DARK, BRANCHES } from './game.js';
import { getMap, pathPositionOn, roadDistanceForPaths, isPointOnIsland } from './maps.js';
import { BOAT_TYPES } from './roguelite.js';
import { PirateKitLoader } from './models.js';
import { ParticlePool, createLightningBolt, createStrikeBeam } from './vfx.js';

const V = (x, y, z) => new T.Vector3(x, y, z);

const SKY_PALETTES = {
  dusk:     { bg: 0x153c4c, fog: 0x244a54, sun: 0xffc98b, sunInt: 3.2, hemiInt: 2.0 },
  sunset:   { bg: 0x243b4b, fog: 0x354d58, sun: 0xffb37a, sunInt: 2.9, hemiInt: 1.9 },
  gloaming: { bg: 0x162f42, fog: 0x203b4a, sun: 0xecb08a, sunInt: 2.35, hemiInt: 1.65 },
  blue:     { bg: 0x10283b, fog: 0x193446, sun: 0xb9c7e4, sunInt: 1.95, hemiInt: 1.45 },
  night:    { bg: 0x091928, fog: 0x102534, sun: 0x8fb3dd, sunInt: 1.25, hemiInt: 1.1 },
  storm:    { bg: 0x0d212b, fog: 0x162d36, sun: 0x9cb9c4, sunInt: 1.45, hemiInt: 1.25 },
  deep:     { bg: 0x071522, fog: 0x0e202d, sun: 0x7da4d2, sunInt: 1.1, hemiInt: 1.0 },
  abyss:    { bg: 0x06111c, fog: 0x0c1b27, sun: 0x769ac8, sunInt: 1.0, hemiInt: 0.95 },
  dawn:     { bg: 0x2b4f5c, fog: 0x3c6169, sun: 0xffdda4, sunInt: 3.5, hemiInt: 2.25 },
};

const shortestAngleDiff = (from, to) => {
  let d = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new T.Scene();
    this.scene.background = new T.Color('#153c4c');
    this.scene.fog = new T.FogExp2('#244a54', 0.012);
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;

    this.camera = new T.PerspectiveCamera(36, 1, 0.1, 150);
    this.camera.position.set(10, 23, 27);
    this.camera.lookAt(0, 0, -0.6);

    this.ray = new T.Raycaster();
    this.mouse = new T.Vector2();
    this.ground = new T.Plane(V(0, 1, 0), -0.48);

    this.towerMeshes = new Map();
    this.enemyMeshes = new Map();
    this.fx = [];
    this.buoys = [];
    this.ships = [];
    this.swayProps = [];
    this.roadArrows = [];
    this.pickables = [];
    this.visualTime = 0;
    this.lastCombatTime = 0;
    this.castMeshes = new Map();
    this.energy = [];
    this.projectiles = [];
    this.bolts = [];
    this.strikeBeams = [];
    this.dyingEnemies = [];
    this.recentKills = [];
    this.prevTowerIds = new Set();
    this.prevTowerCoords = new Map();
    this.lastHp = null;

    this.zoomLevel = 1;
    this.renderZoom = 1;
    this.focus = { x: 0, z: 0 };
    this.renderFocus = { x: 0, z: 0 };
    this.focusEnemyId = null;
    this.quality = 'high';
    this.lowQuality = false;
    this.materials = new Map();
    this.modelVersion = 0;
    this.camShake = 0;
    this.beamAngle = 0;
    this.onImpact = null;
    this.onCue = null;
    this.highlightPads = new Set();

    // Preallocated scratch objects to eliminate per-frame allocations
    this._tmpColor = new T.Color();
    this._tmpVecA = new T.Vector3();
    this._tmpVecB = new T.Vector3();
    this._projGeos = {
      gun: new T.OctahedronGeometry(0.08, 0),
      mortar: new T.DodecahedronGeometry(0.13, 0),
      blast: new T.IcosahedronGeometry(0.38, 1),
      pillar: new T.CylinderGeometry(0.28, 0.42, 2.8, 12, 1, true),
      muzzle: new T.SphereGeometry(0.13, 6, 4),
    };
    Object.values(this._projGeos).forEach((g) => {
      g.userData.sharedGeo = true;
    });

    this.vfx = new ParticlePool(this.scene, 280);

    this.hemi = new T.HemisphereLight(0xc0dbdc, 0x354537, 2);
    this.scene.add(this.hemi);
    const sun = new T.DirectionalLight(0xffc98b, 3.2);
    sun.position.set(-13, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 70 });
    sun.shadow.normalBias = 0.05;
    this.scene.add(sun);
    this.sun = sun;

    this.propGroup = new T.Group();
    this.scene.add(this.propGroup);
    this.padDeckGroup = new T.Group();
    this.scene.add(this.padDeckGroup);
    this.mapGroup = new T.Group();
    this.scene.add(this.mapGroup);
    this.boatGroup = new T.Group();
    this.scene.add(this.boatGroup);
    this.supportBoatMeshes = new Map();
    this.escortMesh = null;
    this.waterY = -0.35;

    this.currentMap = getMap('classic');

    this.buildSea();
    this.range = this.ring(1, 0xc8deb4, 0.2);
    this.range.visible = false;
    this.scene.add(this.range);

    this.target = this.ring(CONFIG.strike.radius, 0xf7d48b, 0.25);
    this.target.visible = false;
    this.scene.add(this.target);

    this.#buildKeeper();
    this.setMap(this.currentMap);

    this.resize();
    window.addEventListener('resize', () => this.resize());

    this.models = new PirateKitLoader();
    this.models.loadAll().then(() => this.applyKenneyModels());
    this.#loadKeeperModel();
  }

  mat(color, extra = {}) {
    const key = color + JSON.stringify(extra);
    if (!this.materials.has(key)) {
      this.materials.set(key, new T.MeshStandardMaterial({ color, roughness: 0.88, flatShading: true, ...extra }));
    }
    return this.materials.get(key);
  }

  mesh(geo, color, parent, x = 0, y = 0, z = 0, extra = {}) {
    const m = new T.Mesh(geo, this.mat(color, extra));
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  box(parent, x, y, z, sx, sy, sz, color, extra = {}) {
    return this.mesh(new T.BoxGeometry(sx, sy, sz), color, parent, x, y, z, extra);
  }

  cyl(parent, x, y, z, rt, rb, h, color, n = 10, extra = {}) {
    return this.mesh(new T.CylinderGeometry(rt, rb, h, n), color, parent, x, y, z, extra);
  }

  line(points, color, parent = this.scene, opacity = 1) {
    const geo = new T.BufferGeometry().setFromPoints(points);
    const m = new T.Line(geo, new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
    parent.add(m);
    return m;
  }

  setMap(mapDef) {
    this.currentMap = typeof mapDef === 'string' ? getMap(mapDef) : (mapDef || getMap('classic'));
    this.clearCombatEffects();
    for (const g of this.towerMeshes.values()) {
      if (g.userData.netGrid) this.dispose(g.userData.netGrid);
      this.dispose(g);
    }
    this.towerMeshes.clear();
    for (const g of this.enemyMeshes.values()) this.dispose(g);
    this.enemyMeshes.clear();
    this.prevTowerIds.clear();
    this.prevTowerCoords.clear();
    for (const b of this.supportBoatMeshes.values()) this.dispose(b);
    this.supportBoatMeshes.clear();
    if (this.escortMesh) {
      this.dispose(this.escortMesh);
      this.escortMesh = null;
    }

    [...this.mapGroup.children].forEach((c) => this.dispose(c));
    [...this.padDeckGroup.children].forEach((c) => this.dispose(c));
    [...this.propGroup.children].forEach((c) => this.dispose(c));

    this.pickables = [];
    this.roadArrows = [];
    this.ships = [];
    this.swayProps = [];
    this.buoys = [];
    this.padHalos = new Map();

    this.buildIsland();
    this.buildRoad();
    this.buildLighthouse();
    this.buildPads();
    this.decorate();

    if (this.shelterRing) {
      const lh = this.currentMap.lighthouse;
      this.shelterRing.position.set(lh.x, 0.78, lh.z);
    }
    if (this.keeperMesh) {
      const lh = this.currentMap.lighthouse;
      this.keeperMesh.position.set(lh.x, 0.44, lh.z);
    }
    if (this.models && this.models.loadedCount > 0) {
      this.applyKenneyModels();
    }
  }

  buildSea() {
    const geo = new T.PlaneGeometry(160, 160, 100, 100);
    this.waterMaterial = new T.ShaderMaterial({
      uniforms: { time: { value: 0 }, tide: { value: 0 } },
      vertexShader: `uniform float time;uniform float tide;varying vec2 p;varying float h;void main(){p=position.xy;vec3 v=position;h=sin(p.x*.75+time*.7)*cos(p.y*.9-time*.35)+sin(p.x*1.8+p.y*.5-time)*.25;v.z=h*(.035+.025*tide);gl_Position=projectionMatrix*modelViewMatrix*vec4(v,1.);}`,
      fragmentShader: `uniform float time;uniform float tide;varying vec2 p;varying float h;void main(){float coast=length(p/vec2(11.4,10.2));vec3 deep=vec3(.025,.15,.22),shallow=vec3(.075,.39,.39);vec3 col=mix(shallow,deep,smoothstep(.9,1.65,coast));float ripple=pow(max(0.,sin(p.x*2.1+p.y*1.3+time*.65+sin(p.y*.8-time*.4)*.9)),12.);ripple*=.25+.75*pow(sin(p.y*.9-p.x*.6-time*.25),2.);col+=ripple*vec3(.035,.06,.055)*(1.+tide*.4);float reflection=pow(max(0.,sin(p.y*3.-time+sin(p.x*2.))),20.)*exp(-abs(p.x+8.)*.16)*smoothstep(0.,22.,p.y);col+=reflection*vec3(.27,.17,.07);col+=h*.012;gl_FragColor=vec4(col,1.);}`,
    });
    this.water = new T.Mesh(geo, this.waterMaterial);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = -0.35;
    this.scene.add(this.water);

    this.foams = [];
    for (let j = 0; j < 3; j++) {
      const pts = [];
      for (let i = 0; i <= 160; i++) {
        const a = (i / 160) * Math.PI * 2;
        const r = 1 + 0.018 * Math.sin(a * 7) + 0.013 * Math.cos(a * 11);
        pts.push(V(Math.cos(a) * 11 * r, -0.23, Math.sin(a) * 9.8 * r));
      }
      this.foams.push(this.line(pts, 0xc9e1ca, this.scene, 0.27));
    }
  }

  buildIsland() {
    const map = this.currentMap;
    const biomeColors = {
      classic: { top: 0x71855a, side: 0x797b65, beach: 0xc5b68a },
      rock: { top: 0x6c7571, side: 0x555e5c, beach: 0x8e938a },
      sand: { top: 0xd1bd8a, side: 0x9c8b64, beach: 0xdccaa0 },
      sandRock: { top: 0xb7a77b, side: 0x74766b, beach: 0xcab88e },
      sandGrass: { top: 0x889962, side: 0x857f61, beach: 0xd4c291 },
      mist: { top: 0x4b6359, side: 0x3b4d49, beach: 0x7c8b7e },
    };

    for (const isl of map.islands) {
      const shape = new T.Shape();
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const wobble = isl.organic ? 1 + 0.018 * Math.sin(a * 7) + 0.013 * Math.cos(a * 11) : 1 + 0.025 * Math.sin(a * 5 + isl.cx);
        const x = isl.cx + Math.cos(a) * isl.rx * wobble;
        const z = isl.cz + Math.sin(a) * isl.rz * wobble;
        if (i === 0) shape.moveTo(x, -z);
        else shape.lineTo(x, -z);
      }
      shape.closePath();

      const pal = biomeColors[isl.biome] || biomeColors.classic;
      const geo = new T.ExtrudeGeometry(shape, { depth: 0.8 + (isl.y || 0), bevelEnabled: true, bevelSegments: 1, steps: 1, bevelSize: 0.35, bevelThickness: 0.22, curveSegments: 1 });
      geo.rotateX(-Math.PI / 2);
      const land = new T.Mesh(geo, [this.mat(pal.top), this.mat(pal.side)]);
      land.position.y = -0.65;
      land.receiveShadow = true;
      this.mapGroup.add(land);

      const beach = new T.Mesh(geo, this.mat(pal.beach));
      beach.scale.set(1.035, 0.55, 1.035);
      beach.position.set(-isl.cx * 0.035, -0.65, -isl.cz * 0.035);
      beach.receiveShadow = true;
      this.mapGroup.add(beach);

      if (map.islands.length > 1) {
        const lagoonGeo = new T.CircleGeometry(1, 32);
        lagoonGeo.rotateX(-Math.PI / 2);
        const lagoon = new T.Mesh(
          lagoonGeo,
          new T.MeshBasicMaterial({
            color: 0x2ad2cf,
            transparent: true,
            opacity: 0.22,
            depthWrite: false,
          }),
        );
        lagoon.position.set(isl.cx, -0.32, isl.cz);
        lagoon.scale.set(isl.rx + 1.35, 1, isl.rz + 1.15);
        this.mapGroup.add(lagoon);
      }
    }

    const lh = map.lighthouse;
    const baseY = lh.style === 'fortress' ? 0.52 : 0.38;
    this.cyl(this.mapGroup, lh.x, baseY, lh.z, 1.65, 2.15, 0.55, lh.style === 'fortress' || lh.style === 'ruin' ? 0x7b817c : 0x92957c, 9);
    this.cyl(this.mapGroup, lh.x, baseY + 0.28, lh.z, 1.45, 1.65, 0.2, lh.style === 'stilt' ? 0x9f835a : 0xafa78b, 9);
  }

  buildRoad() {
    const map = this.currentMap;
    this.roadArrows = [];

    for (const pathObj of map.paths) {
      const ptsList = pathObj.points;
      const vertices = [];
      const colors = [];
      for (let i = 0; i < ptsList.length - 1; i++) {
        const a = ptsList[i];
        const b = ptsList[i + 1];
        const edge = (j) => {
          const prev = ptsList[Math.max(0, j - 1)];
          const next = ptsList[Math.min(ptsList.length - 1, j + 1)];
          const len = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
          return { x: (-(next.z - prev.z) / len) * 0.62, z: ((next.x - prev.x) / len) * 0.62 };
        };
        const n = edge(i);
        const m = edge(i + 1);
        const onWater = !isPointOnIsland(map.islands, (a.x + b.x) * 0.5, (a.z + b.z) * 0.5, 0.15);
        const y = onWater ? 0.43 : 0.415;
        const pts = [
          [a.x + n.x, a.z + n.z],
          [a.x - n.x, a.z - n.z],
          [b.x + m.x, b.z + m.z],
          [a.x - n.x, a.z - n.z],
          [b.x - m.x, b.z - m.z],
          [b.x + m.x, b.z + m.z],
        ];
        for (const [x, z] of pts) {
          vertices.push(x, y, z);
          const hex = onWater ? (i % 4 < 2 ? 0x9b744b : 0x825d39) : (i % 11 < 4 ? 0xb6a47a : 0xb1a078);
          const c = this._tmpColor.setHex(hex);
          colors.push(c.r, c.g, c.b);
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
      g.computeVertexNormals();
      const m = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: T.DoubleSide }));
      m.receiveShadow = true;
      this.mapGroup.add(m);

      // Wooden bridge pilings for water segments
      for (let i = 0; i < ptsList.length; i += 6) {
        const pt = ptsList[i];
        if (!isPointOnIsland(map.islands, pt.x, pt.z, 0.1)) {
          this.cyl(this.mapGroup, pt.x, 0.05, pt.z, 0.12, 0.14, 0.78, 0x5d452d, 6);
        }
      }

      const idxs = [Math.floor(ptsList.length * 0.12), Math.floor(ptsList.length * 0.5), Math.floor(ptsList.length * 0.82)];
      idxs.forEach((index, idx) => {
        const p = ptsList[Math.max(0, Math.min(ptsList.length - 2, index))];
        const q = ptsList[Math.max(1, Math.min(ptsList.length - 1, index + 1))];
        const arrow = new T.Mesh(new T.ConeGeometry(0.15, 0.45, 3), new T.MeshStandardMaterial({ color: 0xe7dfb2, roughness: 0.7, flatShading: true, emissive: 0xffe09c, emissiveIntensity: 0.15 }));
        arrow.rotation.x = Math.PI / 2;
        arrow.rotation.z = -Math.atan2(q.z - p.z, q.x - p.x) + Math.PI / 2;
        arrow.position.set(p.x, 0.46, p.z);
        this.mapGroup.add(arrow);
        this.roadArrows.push({ mesh: arrow, phase: idx * 1.1 });
      });
    }
  }

  buildLighthouse() {
    const lh = this.currentMap.lighthouse;
    const g = new T.Group();
    g.position.set(lh.x, lh.style === 'fortress' ? 0.9 : 0.76, lh.z);
    this.mapGroup.add(g);
    this.lighthouse = g;

    this.lighthouseBody = new T.Group();
    g.add(this.lighthouseBody);
    this.#buildProceduralLighthouse(this.lighthouseBody, lh.style);

    this.lamp = this.mesh(new T.SphereGeometry(0.36, 12, 8), lh.style === 'ruin' ? 0x9cf0ea : 0xffe4a0, g, 0, 4.15, 0, { emissive: lh.style === 'ruin' ? 0x4cc4be : 0xe6ad51, emissiveIntensity: 0.25 });
    this.lampLight = new T.PointLight(lh.style === 'ruin' ? 0x8beae2 : 0xffd276, 0, 14);
    this.lampLight.position.set(lh.x, 4.9, lh.z);
    this.mapGroup.add(this.lampLight);

    const beamGeo = new T.ConeGeometry(2.3, 14, 20, 1, true);
    beamGeo.translate(0, -7, 0);
    beamGeo.rotateX(-Math.PI / 2);
    this.victoryBeam = new T.Mesh(
      beamGeo,
      new T.MeshBasicMaterial({ color: lh.style === 'ruin' ? 0xa2f2ec : 0xffe9a8, transparent: true, opacity: 0.12, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending }),
    );
    this.victoryBeam.position.set(lh.x, 4.9, lh.z);
    this.victoryBeam.visible = false;
    this.mapGroup.add(this.victoryBeam);

    this.beamCircle = this.ring(4, 0xffdf8c, 0.08);
    this.beamCircle.position.set(lh.x, 0.44, lh.z);
    this.mapGroup.add(this.beamCircle);
    this.beamCircle.visible = false;
  }

  #buildProceduralLighthouse(parent, style = 'classic') {
    if (style === 'fortress') {
      this.cyl(parent, 0, 0.2, 0, 1.35, 1.48, 0.4, 0x8f9692, 8);
      this.cyl(parent, 0, 2.0, 0, 0.72, 1.0, 3.2, 0xc8ccd0, 8);
      this.cyl(parent, 0, 3.6, 0, 0.95, 0.95, 0.22, 0x2c5697, 8);
      this.cyl(parent, 0, 4.1, 0, 0.65, 0.65, 0.8, 0xffe298, 8);
      this.cyl(parent, 0, 4.75, 0, 0, 1.05, 0.95, 0x2c63b8, 8);
      return;
    }
    if (style === 'stilt') {
      for (const sx of [-0.6, 0.6]) {
        for (const sz of [-0.6, 0.6]) {
          this.cyl(parent, sx, 1.4, sz, 0.11, 0.14, 2.8, 0x7b5636, 6);
        }
      }
      this.box(parent, 0, 2.5, 0, 1.55, 0.2, 1.55, 0x9b744a);
      this.box(parent, 0, 3.3, 0, 1.15, 1.3, 1.15, 0xc6a36e);
      const roof = this.mesh(new T.ConeGeometry(1.15, 0.9, 4), 0xd8b468, parent, 0, 4.5, 0);
      roof.rotation.y = Math.PI / 4;
      return;
    }
    if (style === 'ruin') {
      this.cyl(parent, 0, 0.15, 0, 1.25, 1.4, 0.3, 0x656c69, 8);
      this.cyl(parent, 0, 1.8, 0, 0.75, 0.95, 3.2, 0x7e8783, 8);
      this.cyl(parent, 0, 3.6, 0, 0.95, 0.95, 0.28, 0x4e5958, 8);
      this.cyl(parent, 0, 4.15, 0, 0.58, 0.58, 0.7, 0x8ef2ea, 8);
      return;
    }
    this.cyl(parent, 0, 0.12, 0, 1.18, 1.3, 0.24, 0xd2c8a7);
    this.cyl(parent, 0, 1.85, 0, 0.57, 0.86, 3.5, 0xe9e0c4, 12);
    this.cyl(parent, 0, 1.8, 0, 0.71, 0.75, 0.55, 0xb56c51, 12);
    this.cyl(parent, 0, 2.8, 0, 0.63, 0.67, 0.35, 0xb56c51, 12);
    this.cyl(parent, 0, 3.65, 0, 0.9, 0.88, 0.18, 0x465747, 12);
    this.cyl(parent, 0, 4.1, 0, 0.63, 0.63, 0.8, 0xd8b86a, 10);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      this.cyl(parent, Math.cos(a) * 0.69, 4.1, Math.sin(a) * 0.69, 0.035, 0.035, 0.85, 0x3f5148, 5);
    }
    this.cyl(parent, 0, 4.57, 0, 0, 0.95, 0.6, 0x3f574a, 8);
    this.cyl(parent, 0, 5, 0, 0.025, 0.025, 0.4, 0xefd398, 6);
    this.box(parent, 0, 0.53, 0.79, 0.36, 0.8, 0.08, 0x42554d);
    for (const y of [1.2, 2.5]) this.box(parent, 0.05, y, 0.76, 0.18, 0.3, 0.06, 0x344c4f);
  }

  buildPads() {
    for (const p of this.currentMap.pads) {
      const g = new T.Group();
      g.position.set(p.x, 0.42, p.z);
      this.mapGroup.add(g);
      if (p.kind === 'stilt') {
        for (const sx of [-0.36, 0.36]) {
          for (const sz of [-0.36, 0.36]) {
            this.cyl(g, sx, -0.35, sz, 0.06, 0.07, 0.8, 0x6b4e33, 6);
          }
        }
        this.box(g, 0, 0.08, 0, 1.15, 0.14, 1.15, 0x9b744b);
      } else if (p.kind === 'stone' || p.kind === 'islet') {
        this.cyl(g, 0, 0.08, 0, 0.62, 0.72, 0.2, p.kind === 'islet' ? 0x6e7874 : 0x8d928c, 8);
      } else {
        this.cyl(g, 0, 0.08, 0, 0.55, 0.65, 0.16, 0xbbb7a0, 16);
      }
      const capColor = p.kind === 'stilt' ? 0xb58b58 : p.kind === 'islet' ? 0xc2b27c : p.kind === 'stone' ? 0x9ea59d : 0x878e7d;
      const cap = this.cyl(g, 0, 0.19, 0, 0.49, 0.49, 0.07, capColor, 16);
      cap.userData.pad = p.id;
      this.pickables.push(cap);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        this.cyl(g, Math.cos(a) * 0.43, 0.24, Math.sin(a) * 0.43, 0.035, 0.035, 0.04, 0xe1c88d, 6);
      }
      const halo = this.ring(0.67, p.kind === 'islet' ? 0xffdf7a : 0xeed694, 0.2);
      halo.position.set(p.x, 0.43, p.z);
      this.mapGroup.add(halo);
      this.padHalos.set(p.id, halo);
    }
  }

  ring(radius, color, opacity) {
    const g = new T.Group();
    const disc = new T.Mesh(
      new T.CircleGeometry(radius, 48),
      new T.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: T.DoubleSide }),
    );
    disc.rotation.x = -Math.PI / 2;
    g.add(disc);
    const pts = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      pts.push(V(Math.cos(a) * radius, 0.005, Math.sin(a) * radius));
    }
    this.line(pts, color, g, 0.7);
    return g;
  }

  decorate() {
    const map = this.currentMap;
    const lh = map.lighthouse;
    this.swayProps = [];
    let seed = 191 + map.id.length * 37;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 200; i++) {
      const x = (rand() - 0.5) * 20;
      const z = (rand() - 0.5) * 18;
      if (
        !isPointOnIsland(map.islands, x, z, -0.5) ||
        roadDistanceForPaths(map.paths, x, z) < 1 ||
        Math.hypot(x - lh.x, z - lh.z) < 2.4 ||
        map.pads.some((p) => Math.hypot(x - p.x, z - p.z) < 1.0)
      ) {
        continue;
      }
      if (i % 4 === 0) {
        const h = 0.7 + rand() * 1.1;
        this.cyl(this.propGroup, x, 0.5 + h * 0.25, z, 0.06, 0.1, h * 0.5, 0x655941, 5);
        const tree = this.mesh(new T.ConeGeometry(0.4 + rand() * 0.2, h, 5), i % 3 ? 0x3f6950 : 0x7f955c, this.propGroup, x, 0.65 + h * 0.62, z);
        tree.rotation.y = rand() * 5;
        this.swayProps.push({ mesh: tree, baseX: tree.rotation.x, baseZ: tree.rotation.z, phase: rand() * 6.28, speed: 1.2, amp: 0.025, isFlag: false });
      } else if (i % 6 === 0) {
        const r = this.mesh(new T.DodecahedronGeometry(0.18 + rand() * 0.24, 0), 0x8e9785, this.propGroup, x, 0.47, z);
        r.scale.y = 0.75;
        r.rotation.set(rand(), rand(), rand());
      } else {
        const grass = this.mesh(new T.ConeGeometry(0.05, 0.2 + rand() * 0.2, 3), i % 3 ? 0x8da35b : 0xb2ae71, this.propGroup, x, 0.5, z);
        grass.castShadow = false;
      }
    }
    for (const [x, z] of [[-12, 3], [8, 12], [12, -5]]) {
      const g = new T.Group();
      g.position.set(x, -0.1, z);
      this.mapGroup.add(g);
      this.cyl(g, 0, 0.1, 0, 0.22, 0.3, 0.25, 0x324d4e);
      this.cyl(g, 0, 0.5, 0, 0.04, 0.18, 0.7, 0xd08356, 6);
      this.mesh(new T.SphereGeometry(0.055, 6, 4), 0xffdd83, g, 0, 0.9, 0, { emissive: 0xffd277, emissiveIntensity: 1 });
      this.buoys.push(g);
    }
    if (map.gate) {
      const gateG = new T.Group();
      gateG.position.set(map.gate.x, 0.45, map.gate.z);
      gateG.rotation.y = map.gate.rotY;
      this.propGroup.add(gateG);
      this.box(gateG, -1.1, 0.65, 0, 0.7, 1.3, 0.6, 0x7b8382);
      this.box(gateG, 1.1, 0.65, 0, 0.7, 1.3, 0.6, 0x7b8382);
    }
  }

  applyKenneyModels() {
    if (!this.models || this.models.loadedCount === 0) return;
    this.modelVersion = this.models.readyVersion;
    for (const b of this.supportBoatMeshes.values()) this.dispose(b);
    this.supportBoatMeshes.clear();
    if (this.escortMesh) {
      this.dispose(this.escortMesh);
      this.escortMesh = null;
    }
    const map = this.currentMap;
    const lh = map.lighthouse;

    // 1. Distinctive Lighthouse by map style
    [...this.lighthouseBody.children].forEach((c) => this.dispose(c));
    if (lh.style === 'fortress' && this.models.has('tower-complete-large')) {
      this.lighthouseBody.add(this.models.clone('tower-complete-large', { scale: 0.72, y: 0.02, tint: 0xd0d6db }));
      if (this.models.has('tower-roof')) {
        this.lighthouseBody.add(this.models.clone('tower-roof', { scale: 0.54, y: 4.15, tint: 0x2b62b8 }));
      }
      if (this.models.has('structure')) {
        this.lighthouseBody.add(this.models.clone('structure', { scale: 0.46, x: 1.65, y: 0.05, z: -0.35, tint: 0xb98d59 }));
      }
      if (this.models.has('structure-fence')) {
        this.lighthouseBody.add(this.models.clone('structure-fence', { scale: 0.46, x: 1.65, y: 0.95, z: -0.35, tint: 0xc2955e }));
      }
      if (this.models.has('structure-roof')) {
        this.lighthouseBody.add(this.models.clone('structure-roof', { scale: 0.48, x: 1.65, y: 1.75, z: -0.35 }));
      }
      if (this.models.has('flag-high')) {
        const lhFlag = this.models.clone('flag-high', { scale: 0.52, x: 1.65, y: 2.55, z: -0.35 });
        if (lhFlag) {
          this.lighthouseBody.add(lhFlag);
          this.swayProps.push({ mesh: lhFlag, baseX: lhFlag.rotation.x, baseZ: lhFlag.rotation.z, phase: 0.6, speed: 2.4, amp: 0.06, isFlag: true });
        }
      }
      this.lamp.position.set(0, 3.85, 0);
    } else if (lh.style === 'stilt' && this.models.has('structure')) {
      this.lighthouseBody.add(this.models.clone('structure', { scale: 0.62, y: 0.02, tint: 0xb58650 }));
      this.lighthouseBody.add(this.models.clone('structure-fence', { scale: 0.6, y: 1.35, tint: 0xc2955e }));
      this.lighthouseBody.add(this.models.clone('structure-roof', { scale: 0.62, y: 2.35 }));
      if (this.models.has('mast')) {
        this.lighthouseBody.add(this.models.clone('mast', { scale: 0.35, y: 3.1 }));
      }
      if (this.models.has('flag-high-pennant')) {
        this.lighthouseBody.add(this.models.clone('flag-high-pennant', { scale: 0.55, x: 0.6, y: 2.4, z: -0.4 }));
      }
      this.lamp.position.set(0, 3.3, 0);
    } else if (lh.style === 'ruin' && this.models.has('tower-base-door')) {
      this.lighthouseBody.add(this.models.clone('tower-base-door', { scale: 0.68, y: 0.02, tint: 0x8a9492 }));
      this.lighthouseBody.add(this.models.clone('tower-middle-windows', { scale: 0.64, y: 1.25, tint: 0x7a8584 }));
      if (this.models.has('tower-top')) {
        this.lighthouseBody.add(this.models.clone('tower-top', { scale: 0.62, y: 2.5, tint: 0x687474 }));
      }
      if (this.models.has('flag-pirate-high')) {
        this.lighthouseBody.add(this.models.clone('flag-pirate-high', { scale: 0.52, x: 0.9, y: 0.2, z: 0.9 }));
      }
      this.lamp.position.set(0, 3.85, 0);
    } else if (this.models.has('tower-base-door') && this.models.has('tower-watch') && this.models.has('tower-roof')) {
      this.lighthouseBody.add(this.models.clone('tower-base-door', { scale: 0.62, y: 0.02, tint: 0xe6ddc2 }));
      this.lighthouseBody.add(this.models.clone('tower-middle-windows', { scale: 0.58, y: 1.18, tint: 0xd9cbb1 }));
      this.lighthouseBody.add(this.models.clone('tower-watch', { scale: 0.54, y: 2.28, tint: 0xcab999 }));
      this.cyl(this.lighthouseBody, 0, 3.75, 0, 0.88, 0.88, 0.14, 0x465747, 10);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        this.cyl(this.lighthouseBody, Math.cos(a) * 0.66, 4.15, Math.sin(a) * 0.66, 0.035, 0.035, 0.82, 0x3b4d46, 5);
      }
      this.lighthouseBody.add(this.models.clone('tower-roof', { scale: 0.44, y: 4.46, tint: 0x3f5d52 }));
      this.lamp.position.set(0, 4.18, 0);
    }

    // 2. Pad Decks (varied by pad.kind)
    [...this.padDeckGroup.children].forEach((c) => this.dispose(c));
    for (const p of map.pads) {
      const modelName =
        p.kind === 'stilt'
          ? (this.models.has('structure-platform-small') ? 'structure-platform-small' : 'platform')
          : p.kind === 'stone'
            ? (this.models.has('tower-base') ? 'tower-base' : 'platform')
            : 'platform';
      if (this.models.has(modelName)) {
        const deck = this.models.clone(modelName, {
          scale: modelName === 'tower-base' ? 0.34 : 0.42,
          x: p.x,
          y: p.kind === 'stilt' ? 0.25 : 0.44,
          z: p.z,
          rotY: (p.id * 0.5) % Math.PI,
        });
        if (deck) this.padDeckGroup.add(deck);
      }
    }

    // 3. Props, Gates, Bridges, and Spawn Ships
    [...this.propGroup.children].forEach((c) => this.dispose(c));
    this.ships = [];
    this.swayProps = [];

    if (map.gate && this.models.has('castle-gate')) {
      const gateG = new T.Group();
      gateG.position.set(map.gate.x, 0.42, map.gate.z);
      gateG.rotation.y = map.gate.rotY;
      this.propGroup.add(gateG);
      gateG.add(this.models.clone('castle-gate', { scale: 0.52 }));
      if (this.models.has('castle-wall')) {
        gateG.add(this.models.clone('castle-wall', { scale: 0.5, x: -1.45, rotY: 0.15 }));
        gateG.add(this.models.clone('castle-wall', { scale: 0.5, x: 1.45, rotY: -0.15 }));
      }
    }

    // Wooden bridge plank overlays along water segments
    if (this.models.has('platform-planks')) {
      for (const pathObj of map.paths) {
        const pts = pathObj.points;
        for (let i = 0; i < pts.length - 1; i += 4) {
          const p = pts[i];
          const q = pts[Math.min(pts.length - 1, i + 1)];
          if (!isPointOnIsland(map.islands, p.x, p.z, 0.05)) {
            const rotY = Math.atan2(q.x - p.x, q.z - p.z);
            const plank = this.models.clone('platform-planks', { scale: 0.48, x: p.x, y: 0.38, z: p.z, rotY });
            if (plank) this.propGroup.add(plank);
          }
        }
      }
    }

    let seed = 191 + map.id.length * 37;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const palms = ['palm-straight', 'palm-bend', 'palm-detailed-straight', 'palm-detailed-bend'];
    const sandRocks = ['rocks-sand-a', 'rocks-sand-b', 'rocks-sand-c'];
    const coastRocks = ['rocks-a', 'rocks-b', 'rocks-c'];
    const grasses = ['grass', 'grass-patch', 'grass-plant'];

    for (let i = 0; i < 200; i++) {
      const x = (rand() - 0.5) * 20;
      const z = (rand() - 0.5) * 18;
      if (
        !isPointOnIsland(map.islands, x, z, -0.55) ||
        roadDistanceForPaths(map.paths, x, z) < 1.05 ||
        Math.hypot(x - lh.x, z - lh.z) < 2.5 ||
        map.pads.some((p) => Math.hypot(x - p.x, z - p.z) < 1.05) ||
        (map.gate && Math.hypot(x - map.gate.x, z - map.gate.z) < 2.0)
      ) {
        continue;
      }
      if (i % 5 === 0) {
        const palm = this.models.clone(palms[i % palms.length], { scale: 0.34 + rand() * 0.16, x, y: 0.38, z, rotY: rand() * Math.PI * 2 });
        if (palm) {
          this.propGroup.add(palm);
          this.swayProps.push({ mesh: palm, baseX: palm.rotation.x, baseZ: palm.rotation.z, phase: rand() * 6.28, speed: 1.15, amp: 0.028, isFlag: false });
        }
      } else if (i % 9 === 0) {
        const rockList = map.id === 'fortress-bay' || map.id === 'ghost-atoll' ? coastRocks : sandRocks;
        const rock = this.models.clone(rockList[i % rockList.length], { scale: 0.22 + rand() * 0.12, x, y: 0.36, z, rotY: rand() * Math.PI * 2 });
        if (rock) this.propGroup.add(rock);
      } else if (i % 2 === 0) {
        const g = this.models.clone(grasses[i % grasses.length], { scale: 0.5 + rand() * 0.24, x, y: 0.38, z, rotY: rand() * Math.PI * 2, castShadow: false });
        if (g) this.propGroup.add(g);
      }
    }

    // Spawn & landmark ships from map config
    for (const sp of map.spawnShips || []) {
      const m = this.models.clone(sp.model, {
        scale: sp.scale || 0.45,
        x: sp.x,
        y: sp.y ?? -0.28,
        z: sp.z,
        rotY: sp.rotY || 0,
        rotZ: sp.rotZ || 0,
        emissive: sp.ghost || sp.alwaysVisible ? 0x57d6c1 : null,
        emissiveIntensity: sp.ghost || sp.alwaysVisible ? 0.25 : 0,
      });
      if (m) {
        this.propGroup.add(m);
        if (!sp.static) {
          this.ships.push({
            mesh: m,
            baseY: sp.y ?? -0.28,
            amp: 0.07,
            speed: 0.95,
            phase: this.ships.length * 1.3,
            rotAmp: 0.025,
            ghost: !!sp.ghost && !sp.alwaysVisible,
          });
        }
      }
    }

    if (map.id === 'classic') {
      const outpost = new T.Group();
      outpost.position.set(7.2, 0.4, 4.2);
      outpost.rotation.y = -0.35;
      this.propGroup.add(outpost);
      const hut = this.models.clone('structure-roof', { scale: 0.56 });
      const fence = this.models.clone('structure-fence', { scale: 0.52, x: -1.1, z: 0.65, rotY: 0.4 });
      const crate = this.models.clone('crate', { scale: 0.45, x: 0.95, z: 0.6, rotY: 0.2 });
      const barrel = this.models.clone('barrel', { scale: 0.45, x: 1.4, z: 0.25 });
      const chest = this.models.clone('chest', { scale: 0.42, x: -0.85, z: -0.55, rotY: 0.6 });
      const flag = this.models.clone('flag-high', { scale: 0.55, x: -1.15, z: -0.95, rotY: -0.4 });
      for (const part of [hut, fence, crate, barrel, chest, flag]) if (part) outpost.add(part);
      if (flag) this.swayProps.push({ mesh: flag, baseX: flag.rotation.x, baseZ: flag.rotation.z, phase: 0.4, speed: 2.5, amp: 0.065, isFlag: true });
    } else if (map.id === 'fortress-bay') {
      if (this.models.has('structure-platform-dock')) {
        const dock = this.models.clone('structure-platform-dock', { scale: 0.58, x: 9.1, y: 0.32, z: -4.45, rotY: -1.25 });
        if (dock) this.propGroup.add(dock);
      }
      if (this.models.has('castle-wall')) {
        for (const w of [
          { x: -8.4, z: -3.5, rotY: 1.45 },
          { x: -6.8, z: -1.6, rotY: 0.25 },
          { x: -4.8, z: -6.9, rotY: -0.25 },
        ]) {
          const wall = this.models.clone('castle-wall', { scale: 0.5, x: w.x, y: 0.44, z: w.z, rotY: w.rotY });
          if (wall) this.propGroup.add(wall);
        }
      }
      const sandCliffs = [
        { model: 'rocks-sand-a', x: 4.2, z: -4.6, scale: 0.45, rotY: 0.4 },
        { model: 'rocks-sand-b', x: 3.6, z: -3.9, scale: 0.36, rotY: -0.7 },
        { model: 'crate', x: 5.0, z: -4.4, scale: 0.42, rotY: 0.2 },
        { model: 'barrel', x: 5.35, z: -4.15, scale: 0.42, rotY: 0.8 },
      ];
      for (const item of sandCliffs) {
        if (this.models.has(item.model)) {
          const prop = this.models.clone(item.model, { scale: item.scale, x: item.x, y: 0.38, z: item.z, rotY: item.rotY });
          if (prop) this.propGroup.add(prop);
        }
      }
    }
  }

  makeTower(t) {
    const g = new T.Group();
    const p = this.currentMap.pads[t.pad];
    g.position.set(p.x, 0.68, p.z);
    this.scene.add(g);

    const s = stats(t);
    const branch = t.level >= 3 ? s.branch : null;
    const useKenney = !!this.models && this.models.loadedCount > 0;

    this.cyl(g, 0, 0.09, 0, 0.34, 0.44, 0.18, branch ? BRANCHES[t.type]?.[branch]?.color || 0x4e6256 : 0x4e6256);

    const head = new T.Group();
    head.position.y = 0.22;
    g.add(head);
    g.userData.head = head;
    g.userData.headBaseY = 0.22;
    g.userData.targetYaw = 0;
    g.userData.currentYaw = 0;
    g.userData.recoil = 0;
    g.userData.gunParity = 0;
    g.userData.spawnAnim = 1;
    g.userData.smokeCD = 0.4;
    g.userData.rampStacks = t.rampStacks || 0;

    if (useKenney) {
      this.#buildKenneyTower(t, g, head, branch);
    } else {
      this.#buildFallbackTower(t, g, head);
    }
    g.userData.headBaseY = head.position.y;

    if (t.type === 'gun' || t.type === 'mortar') {
      const mf = new T.Mesh(
        this._projGeos.muzzle,
        new T.MeshBasicMaterial({
          color: t.type === 'mortar' ? 0xffbb6e : 0xfff0b0,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      );
      mf.userData.sharedGeo = true;
      mf.position.set(0, t.type === 'mortar' ? 0.56 : 0.36, -0.52);
      mf.visible = false;
      head.add(mf);
      g.userData.muzzleFlash = mf;
      g.userData.flashTimer = 0;
    }

    if (t.type === 'net') {
      const netGrid = new T.Group();
      netGrid.position.set(p.x, 0.44, p.z);
      this.scene.add(netGrid);
      g.userData.netGrid = netGrid;
      const range = s.range;
      const gridColor = branch === 'freeze' ? 0x8de8ff : branch === 'deepSlow' ? 0x57e3c9 : 0x9be5cc;
      for (let x = -range; x <= range; x += 0.38) {
        for (let z = -range; z <= range; z += 0.38) {
          if (Math.hypot(x, z) > range || roadDistanceForPaths(this.currentMap.paths, p.x + x, p.z + z) > 0.65) continue;
          this.line([V(x, 0, z), V(x + 0.25, 0, z), V(x + 0.25, 0, z + 0.25), V(x, 0, z + 0.25), V(x, 0, z)], gridColor, netGrid, 0.65);
        }
      }
      netGrid.visible = false;
    }

    if (t.type === 'relay') {
      const lightRing = this.ring(DARK.relayRadius + (t.level - 1) * 0.4, 0xffe09c, 0.1);
      lightRing.position.y = -0.22;
      g.add(lightRing);
      lightRing.visible = false;
      g.userData.lightRing = lightRing;
    }

    const aura = this.ring(0.52, 0xffd772, 0.25);
    aura.position.y = -0.19;
    g.add(aura);
    g.userData.aura = aura;

    const jamAura = this.ring(0.62, 0xdf88d1, 0.28);
    jamAura.position.y = -0.17;
    jamAura.visible = false;
    g.add(jamAura);
    g.userData.jamAura = jamAura;

    g.userData.level = t.level;
    g.userData.type = t.type;
    g.userData.branch = branch;
    g.userData.sig = `${t.type}:${t.level}:${branch || ''}:${this.modelVersion}`;
    return g;
  }

  #buildKenneyTower(t, g, head, branch) {
    const m = this.models;
    if (t.type === 'gun') {
      if (t.level === 1) {
        head.add(m.clone('cannon', { scale: 0.44, rotY: Math.PI }));
      } else if (t.level === 2) {
        head.add(m.clone('cannon-mobile', { scale: 0.46, rotY: Math.PI }));
        head.add(m.clone('cannon-ball', { scale: 0.34, x: 0.36, y: 0.1, z: 0.2 }));
      } else if (branch === 'rapid') {
        head.add(m.clone('platform', { scale: 0.32, y: -0.05, tint: 0xf4cf76 }));
        head.add(m.clone('cannon', { scale: 0.36, x: -0.2, y: 0.04, rotY: Math.PI, tint: 0xf5d786 }));
        head.add(m.clone('cannon', { scale: 0.36, x: 0.2, y: 0.04, rotY: Math.PI, tint: 0xf5d786 }));
        head.add(m.clone('flag-pennant', { scale: 0.32, x: 0, y: 0.22, z: 0.25, rotY: Math.PI }));
      } else {
        head.add(m.clone('structure-platform-small', { scale: 0.34, y: -0.04, tint: 0xe29760 }));
        head.add(m.clone('cannon-mobile', { scale: 0.46, y: 0.26, rotY: Math.PI, tint: 0xc97b50 }));
        this.cyl(head, 0, 0.56, -0.58, 0.055, 0.075, 0.42, 0x3b4448, 8).rotation.x = Math.PI / 2;
      }
    } else if (t.type === 'mortar') {
      if (t.level === 1) {
        head.add(m.clone('cannon-mobile', { scale: 0.44, rotX: 0.44, rotY: Math.PI, y: 0.04 }));
        head.add(m.clone('barrel', { scale: 0.32, x: 0.35, y: 0.02, z: 0.2 }));
      } else if (t.level === 2) {
        head.add(m.clone('structure-platform-small', { scale: 0.34, y: -0.05 }));
        head.add(m.clone('cannon-mobile', { scale: 0.46, y: 0.25, rotX: 0.46, rotY: Math.PI }));
        head.add(m.clone('barrel', { scale: 0.3, x: -0.34, y: 0.26, z: 0.16 }));
      } else if (branch === 'cluster') {
        head.add(m.clone('structure-platform', { scale: 0.34, y: -0.05, tint: 0xf2875e }));
        head.add(m.clone('cannon-mobile', { scale: 0.46, y: 0.27, rotX: 0.48, rotY: Math.PI, tint: 0xf2875e }));
        head.add(m.clone('crate-bottles', { scale: 0.34, x: 0.34, y: 0.28, z: 0.2 }));
      } else {
        g.add(m.clone('tower-watch', { scale: 0.25, y: 0.1, tint: 0xd96b54 }));
        head.position.y = 0.65;
        head.add(m.clone('cannon-mobile', { scale: 0.52, rotX: 0.5, rotY: Math.PI, tint: 0xc95543 }));
        this.cyl(head, 0, 0.42, -0.32, 0.16, 0.18, 0.18, 0x2e3b3e, 10).rotation.x = 0.5;
      }
    } else if (t.type === 'net') {
      if (t.level <= 2) {
        head.add(m.clone('structure-platform-dock-small', { scale: 0.32, y: -0.04 }));
        if (t.level === 2) head.add(m.clone('barrel', { scale: 0.32, x: 0.25, y: 0.22, z: 0.18 }));
        this.box(head, 0, 0.62, 0, 0.78, 0.06, 0.08, 0x9c825c);
        for (let i = -2; i <= 2; i++) this.line([V(i * 0.15, 0.22, 0), V(i * 0.15, 0.6, 0)], 0x8fd0b5, head);
      } else if (branch === 'deepSlow') {
        head.add(m.clone('structure-platform-dock', { scale: 0.34, y: -0.04, tint: 0x57d6c1 }));
        head.add(m.clone('mast-ropes', { scale: 0.18, y: 0.2, tint: 0x72e2cf }));
        head.add(m.clone('barrel', { scale: 0.32, x: -0.25, y: 0.24, z: 0.2 }));
      } else {
        head.add(m.clone('tower-watch', { scale: 0.24, y: -0.05, tint: 0x8de8ff }));
        g.userData.iceShards = [];
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          const shard = this.mesh(new T.OctahedronGeometry(0.14, 0), 0x8de8ff, head, Math.cos(a) * 0.28, 0.76, Math.sin(a) * 0.28, { emissive: 0x5ccdf2, emissiveIntensity: 0.6 });
          shard.scale.y = 1.7;
          g.userData.iceShards.push({ mesh: shard, baseAngle: a });
        }
      }
    } else if (t.type === 'arc') {
      if (t.level === 1) {
        head.add(m.clone('tower-base', { scale: 0.25, y: -0.06 }));
        head.add(m.clone('mast', { scale: 0.15, y: 0.35 }));
        g.userData.arcOrb = this.mesh(new T.SphereGeometry(0.16, 8, 6), 0xc7c0ed, head, 0, 1.05, 0, { emissive: 0x8f8ac0, emissiveIntensity: 0.7 });
      } else if (t.level === 2) {
        head.add(m.clone('tower-middle', { scale: 0.26, y: -0.06 }));
        for (const y of [0.55, 0.78]) this.cyl(head, 0, y, 0, 0.24, 0.24, 0.04, 0xb8b0d9, 10);
        g.userData.arcOrb = this.mesh(new T.SphereGeometry(0.18, 8, 6), 0xd4ccff, head, 0, 1.05, 0, { emissive: 0x998fe6, emissiveIntensity: 0.8 });
      } else if (branch === 'chain') {
        head.add(m.clone('tower-watch', { scale: 0.26, y: -0.06, tint: 0x99b8ff }));
        g.userData.arcOrbs = [];
        for (const sx of [-0.24, 0.24]) {
          this.cyl(head, sx, 0.85, 0, 0.04, 0.07, 0.45, 0x88a8ff, 6);
          const orb = this.mesh(new T.SphereGeometry(0.09, 6, 4), 0xb7d4ff, head, sx, 1.12, 0, { emissive: 0x70a2ff, emissiveIntensity: 1.1 });
          g.userData.arcOrbs.push(orb);
        }
      } else {
        head.add(m.clone('tower-complete-small', { scale: 0.18, y: -0.06, tint: 0xf1a7ff }));
        g.userData.arcOrb = this.mesh(new T.OctahedronGeometry(0.21, 0), 0xffc6ff, head, 0, 1.25, 0, { emissive: 0xd96cff, emissiveIntensity: 1.1 });
      }
      if (g.userData.arcOrb) g.userData.arcOrbBaseY = g.userData.arcOrb.position.y;
    } else if (t.type === 'relay') {
      const modelName = t.level >= 3 ? 'structure-roof' : 'structure';
      head.add(m.clone(modelName, { scale: 0.3, y: -0.05, tint: 0xbad29b }));
      head.add(m.clone(t.level >= 2 ? 'flag-high-pennant' : 'flag-high', { scale: 0.34, x: 0.16, y: 0.35, z: -0.1 }));
      g.userData.relayOrb = this.mesh(new T.SphereGeometry(0.11 + t.level * 0.02, 8, 6), 0xffe49c, head, 0, 1.08, 0, { emissive: 0xffd26b, emissiveIntensity: 0.9 + t.level * 0.3 });
    } else if (t.type === 'factory') {
      const tint = t.level >= 4 ? 0xf2c96b : t.level === 3 ? 0xe5b869 : t.level === 2 ? 0xd9aa5d : 0xcfa05a;
      if (t.level === 1) {
        head.add(m.clone('structure-platform-small', { scale: 0.33, y: -0.04, tint }));
        head.add(m.clone('crate', { scale: 0.34, x: -0.18, y: 0.22, z: 0.12 }));
        head.add(m.clone('barrel', { scale: 0.3, x: 0.2, y: 0.2, z: -0.12 }));
      } else if (t.level === 2) {
        head.add(m.clone('structure', { scale: 0.31, y: -0.05, tint }));
        head.add(m.clone('crate', { scale: 0.34, x: -0.28, y: 0.02, z: 0.24 }));
        head.add(m.clone('barrel', { scale: 0.3, x: 0.28, y: 0.02, z: 0.22 }));
      } else if (t.level === 3) {
        head.add(m.clone('structure-roof', { scale: 0.33, y: -0.05, tint }));
        head.add(m.clone('chest', { scale: 0.34, x: -0.28, y: 0.02, z: 0.24, tint: 0xf4cf76 }));
        head.add(m.clone('crate-bottles', { scale: 0.32, x: 0.28, y: 0.02, z: 0.22 }));
      } else {
        head.add(m.clone('tower-base', { scale: 0.26, y: -0.06, tint }));
        head.add(m.clone('structure-roof', { scale: 0.31, x: 0.14, y: 0.22, z: -0.06, tint: 0xf6d57a }));
        head.add(m.clone('chest', { scale: 0.36, x: -0.28, y: 0.02, z: 0.26, tint: 0xffe08c }));
        head.add(m.clone('barrel', { scale: 0.32, x: 0.3, y: 0.02, z: 0.24 }));
      }
      const chimneyH = 0.28 + t.level * 0.1;
      this.cyl(head, -0.2, 0.45 + chimneyH * 0.5, -0.2, 0.06, 0.08, chimneyH, 0x455054, 8);
      const glow = this.mesh(new T.SphereGeometry(0.11 + t.level * 0.025, 8, 6), 0xffdfa0, head, -0.2, 0.48 + chimneyH, -0.2, {
        emissive: 0xf2b94e,
        emissiveIntensity: 0.9 + t.level * 0.25,
      });
      g.userData.factoryGlow = glow;
      g.userData.chimneyTopY = 0.72 + 0.48 + chimneyH;
    }
  }

  #buildFallbackTower(t, g, head) {
    if (t.type === 'gun') {
      this.box(head, 0, 0.15, 0, 0.35, 0.35, 0.45, 0x9a7750);
      this.box(head, 0, 0.32, -0.2, 0.16, 0.12, 0.95, 0x576763);
      this.box(head, 0, 0.3, -0.5, 0.95, 0.09, 0.14, 0xb6b598);
      this.line([V(-0.47, 0.3, -0.5), V(0, 0.3, -0.05), V(0.47, 0.3, -0.5)], 0xd3bb83, head);
    } else if (t.type === 'mortar') {
      this.cyl(head, 0, 0.12, 0, 0.35, 0.36, 0.2, 0x5b625a);
      const tube = this.cyl(head, 0, 0.4, -0.12, 0.19, 0.23, 0.55, 0x879188, 10);
      tube.rotation.x = -0.55;
    } else if (t.type === 'net') {
      for (const x of [-0.4, 0.4]) this.cyl(head, x, 0.35, 0, 0.045, 0.06, 0.8, 0x9c825c, 6);
      this.box(head, 0, 0.74, 0, 0.94, 0.08, 0.09, 0xa39268);
    } else if (t.type === 'arc') {
      this.cyl(head, 0, 0.5, 0, 0.12, 0.2, 1, 0x6a7977, 8);
      for (const y of [0.3, 0.55, 0.8]) this.cyl(head, 0, y, 0, 0.27, 0.27, 0.05, 0xb8b0d9, 10);
      g.userData.arcOrb = this.mesh(new T.SphereGeometry(0.17, 8, 6), 0xc7c0ed, head, 0, 1, 0, { emissive: 0x8f8ac0, emissiveIntensity: 0.6 });
      g.userData.arcOrbBaseY = 1;
    } else if (t.type === 'relay') {
      this.cyl(head, 0, 0.6, 0, 0.04, 0.11, 1.2, 0x95ab9a, 6);
      g.userData.relayOrb = this.mesh(new T.SphereGeometry(0.09, 6, 4), 0xd9da9e, head, 0, 1.2, 0, { emissive: 0xc2d387, emissiveIntensity: 0.8 });
    } else if (t.type === 'factory') {
      const h = 0.32 + t.level * 0.1;
      this.box(head, 0, h * 0.5, 0, 0.76, h, 0.7, 0xc79a52);
      this.box(head, 0, h + 0.06, 0, 0.82, 0.12, 0.76, 0x6f5a44);
      this.cyl(head, -0.2, h + 0.3, -0.18, 0.07, 0.09, 0.4, 0x455054, 8);
      const glow = this.mesh(new T.SphereGeometry(0.11 + t.level * 0.02, 8, 6), 0xffdfa0, head, -0.2, h + 0.52, -0.18, {
        emissive: 0xf2b94e,
        emissiveIntensity: 1,
      });
      g.userData.factoryGlow = glow;
      g.userData.chimneyTopY = 0.72 + h + 0.52;
    }
  }

  link(parent, a, b, r, color) {
    const d = b.clone().sub(a);
    const m = this.mesh(new T.CylinderGeometry(r, r, d.length(), 6), color, parent);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    return m;
  }

  makeEnemy(e) {
    const g = new T.Group();
    g.userData.kind = e.kind;
    g.userData.sig = `${e.kind}:${this.modelVersion}`;
    g.userData.hitSquash = 0;
    g.userData.prevShield = e.shield || 0;
    g.userData.burnTimer = 0;
    g.userData.wakeTimer = 0;
    g.userData.prevHeading = 0;
    this.scene.add(g);

    const def = ENEMIES[e.kind] || ENEMIES.green;
    const color = def.color;
    const body = new T.Group();
    g.add(body);
    g.userData.body = body;
    const useKenney = !!this.models && this.models.loadedCount > 0;

    if (e.kind === 'boss') {
      const shell = this.mesh(new T.IcosahedronGeometry(0.72, 1), 0x101923, body, 0, 0.65, 0, { metalness: 0.35, roughness: 0.55 });
      shell.scale.set(0.8, 0.7, 1.45);
      shell.add(new T.LineSegments(new T.EdgesGeometry(shell.geometry), new T.LineBasicMaterial({ color: 0x7296b1, transparent: true, opacity: 0.36 })));
      if (useKenney && this.models.has('ship-ghost')) {
        body.add(this.models.clone('ship-ghost', { scale: 0.12, y: 0.96, rotY: Math.PI, tint: 0x7ab9cf, emissive: 0x2f6c8a, emissiveIntensity: 0.35 }));
      }
      g.userData.bossLegs = [];
      for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
          const z = (i - 2) * 0.39;
          const leg = new T.Group();
          leg.position.set(side * 0.35, 0.65, z);
          leg.userData.part = 'leg';
          leg.userData.side = side;
          leg.userData.idx = i;
          body.add(leg);
          this.link(leg, V(0, 0, 0), V(side * 0.65, -0.25, 0.16), 0.07, 0x182835);
          this.link(leg, V(side * 0.65, -0.25, 0.16), V(side * 0.87, -0.58, 0.3), 0.055, 0x16232e);
          this.mesh(new T.SphereGeometry(0.08, 6, 4), 0x7592a3, leg, side * 0.65, -0.25, 0.16, { emissive: 0x376d87, emissiveIntensity: 0.35 });
          g.userData.bossLegs.push(leg);
        }
      }
      g.userData.bossHeads = [];
      for (let i = 0; i < 8; i++) {
        const a = -1.3 + (i / 7) * 2.6;
        const x = Math.sin(a) * 0.98;
        const z = 0.5 + Math.cos(a) * 0.68;
        const y = 1.05 + (i % 2) * 0.4;
        const hx = x * 0.4;
        const hy = 0.65;
        const hz = 0.1;
        const rx = x - hx;
        const ry = y - hy;
        const rz = z - hz;
        const head = new T.Group();
        head.position.set(hx, hy, hz);
        head.userData.part = 'head';
        head.userData.idx = i;
        body.add(head);
        this.link(head, V(0, 0, 0), V(rx, ry, rz), 0.065, 0x203441);
        const skull = this.mesh(new T.DodecahedronGeometry(0.17, 0), 0x14222d, head, rx, ry + 0.12, rz + 0.08, { metalness: 0.25, emissive: 0x1b3c51, emissiveIntensity: 0.25 });
        skull.scale.set(0.9, 1, 1.15);
        skull.add(new T.LineSegments(new T.EdgesGeometry(skull.geometry), new T.LineBasicMaterial({ color: 0x8db9cc, transparent: true, opacity: 0.6 })));
        for (const dx of [-0.055, 0.055]) {
          this.mesh(new T.SphereGeometry(0.025, 6, 4), 0x93def2, head, rx + dx, ry + 0.15, rz + 0.26, { emissive: 0x66c6ef, emissiveIntensity: 2 });
        }
        g.userData.bossHeads.push(head);
      }
    } else if (e.kind === 'raider') {
      if (useKenney && this.models.has('boat-row-small')) {
        body.add(this.models.clone('boat-row-small', { scale: 0.32, y: 0.08, tint: 0xf0b868 }));
        if (this.models.has('flag-pirate-pennant')) {
          body.add(this.models.clone('flag-pirate-pennant', { scale: 0.3, y: 0.22, z: -0.1, rotY: Math.PI / 2 }));
        }
      } else {
        const hull = this.mesh(new T.ConeGeometry(0.24, 0.72, 5), 0xf0b868, body, 0, 0.25, 0);
        hull.rotation.x = Math.PI / 2;
      }
    } else if (e.kind === 'shield') {
      const shell = this.mesh(new T.IcosahedronGeometry(0.36, 0), 0x4b748a, body, 0, 0.34, 0);
      shell.scale.set(1.05, 0.9, 1.15);
      if (useKenney && this.models.has('chest')) {
        body.add(this.models.clone('chest', { scale: 0.4, y: 0.25, tint: 0x77c8e6 }));
      }
      const bubble = new T.Mesh(
        new T.SphereGeometry(0.54, 12, 8),
        new T.MeshBasicMaterial({ color: 0x74dcff, transparent: true, opacity: 0.26, depthWrite: false }),
      );
      bubble.position.y = 0.38;
      body.add(bubble);
      g.userData.shieldBubble = bubble;
      g.userData.shieldFlash = 0;
    } else if (e.kind === 'healer') {
      this.mesh(new T.IcosahedronGeometry(0.3, 1), 0x3c8f73, body, 0, 0.3, 0);
      if (useKenney && this.models.has('bottle-large')) {
        g.userData.healerOrb = this.models.clone('bottle-large', { scale: 0.45, y: 0.26, tint: 0x65e5a8, emissive: 0x3ec98e, emissiveIntensity: 0.45 });
        body.add(g.userData.healerOrb);
      }
      const healRing = this.ring(0.55, 0x65d6a4, 0.25);
      healRing.position.y = 0.05;
      body.add(healRing);
      g.userData.healRing = healRing;
      const silenceRing = this.ring(0.65, 0xe47762, 0.38);
      silenceRing.position.y = 0.08;
      silenceRing.visible = false;
      body.add(silenceRing);
      g.userData.silenceRing = silenceRing;
    } else if (e.kind === 'jammer') {
      g.userData.jamDome = this.mesh(new T.OctahedronGeometry(0.3, 0), 0xa84b9d, body, 0, 0.38, 0, { emissive: 0x822579, emissiveIntensity: 0.4 });
      if (useKenney && this.models.has('cannon-ball')) {
        body.add(this.models.clone('cannon-ball', { scale: 0.72, y: 0.4, tint: 0xdf88d1, emissive: 0x9c3799, emissiveIntensity: 0.5 }));
      }
      const jamRing = this.ring(0.62, 0xdf88d1, 0.28);
      jamRing.position.y = 0.06;
      body.add(jamRing);
      g.userData.jamRing = jamRing;
    } else {
      const purple = e.kind === 'purple';
      const red = e.kind === 'red';
      const r = purple ? 0.43 : red ? 0.29 : 0.26;
      const shell = this.mesh(new T.IcosahedronGeometry(r, purple ? 0 : 1), color, body, 0, purple ? 0.46 : 0.3, 0);
      shell.scale.set(red ? 0.7 : 1, purple ? 1 : 0.8, red ? 1.7 : 1.12);
      g.userData.legs = [];
      for (const side of [-1, 1]) {
        for (const z of [-0.19, 0.19]) {
          const leg = this.box(body, side * (purple ? 0.38 : 0.24), 0.12, z, purple ? 0.3 : 0.2, 0.08, 0.08, purple ? 0x66517c : red ? 0x8e4b47 : 0x4c6d43);
          leg.rotation.z = side * 0.3;
          g.userData.legs.push({ mesh: leg, side, z });
        }
      }
      if (red) {
        g.userData.fins = [];
        for (const side of [-1, 1]) {
          const fin = this.mesh(new T.ConeGeometry(0.16, 0.45, 3), 0xf19a7c, body, side * 0.22, 0.38, -0.05);
          fin.rotation.z = -side * 0.8;
          g.userData.fins.push({ mesh: fin, side });
        }
        this.mesh(new T.ConeGeometry(0.1, 0.3, 4), 0xf2ba98, body, 0, 0.52, 0.12);
      }
      if (purple) {
        for (const z of [-0.22, 0, 0.22]) {
          const armor = this.box(body, 0, 0.65, z, 0.68, 0.13, 0.17, 0x9575c3);
          armor.rotation.x = -0.15;
        }
        this.mesh(new T.ConeGeometry(0.16, 0.35, 4), 0xc4a6df, body, 0, 0.85, -0.1);
      }
      for (const x of [-0.09, 0.09]) {
        this.mesh(new T.SphereGeometry(0.04, 6, 4), 0xffe6aa, body, x, purple ? 0.48 : 0.32, purple ? 0.4 : red ? 0.43 : 0.25, { emissive: 0xffce84, emissiveIntensity: 1 });
      }
    }

    const boss = e.kind === 'boss';
    const hp = new T.Group();
    hp.position.y = boss ? 1.85 : e.kind === 'purple' ? 1.15 : 0.92;
    g.add(hp);
    const width = boss ? 1.7 : 0.68;
    const bg = new T.Mesh(new T.PlaneGeometry(width, 0.065), new T.MeshBasicMaterial({ color: 0x173337, depthTest: false }));
    hp.add(bg);
    const bar = new T.Mesh(new T.PlaneGeometry(width - 0.025, 0.045), new T.MeshBasicMaterial({ color: def.color, depthTest: false }));
    bar.position.z = 0.005;
    hp.add(bar);
    g.userData.bar = bar;
    g.userData.hp = hp;

    if ((e.maxShield || 0) > 0) {
      const sbg = new T.Mesh(new T.PlaneGeometry(width, 0.045), new T.MeshBasicMaterial({ color: 0x102836, depthTest: false }));
      sbg.position.y = 0.07;
      hp.add(sbg);
      const sbar = new T.Mesh(new T.PlaneGeometry(width - 0.025, 0.03), new T.MeshBasicMaterial({ color: 0x74dcff, depthTest: false }));
      sbar.position.set(0, 0.07, 0.005);
      hp.add(sbar);
      g.userData.shieldBar = sbar;
    }

    const net = new T.Group();
    for (let i = -2; i <= 2; i++) {
      this.line([V(i * 0.14, 0.04, -0.35), V(i * 0.14, 0.04, 0.35)], 0xa8f2d5, net);
      this.line([V(-0.35, 0.04, i * 0.14), V(0.35, 0.04, i * 0.14)], 0xa8f2d5, net);
    }
    if (boss) net.scale.setScalar(2);
    g.add(net);
    g.userData.net = net;

    const ice = new T.Mesh(
      new T.OctahedronGeometry(boss ? 1.05 : 0.45, 0),
      new T.MeshBasicMaterial({ color: 0x99ecff, transparent: true, opacity: 0.42, wireframe: true, depthWrite: false }),
    );
    ice.position.y = boss ? 0.7 : 0.38;
    ice.visible = false;
    g.add(ice);
    g.userData.ice = ice;

    const flash = new T.Mesh(
      new T.IcosahedronGeometry(boss ? 0.88 : e.kind === 'purple' ? 0.5 : 0.34, 1),
      new T.MeshBasicMaterial({ color: 0xffe5b0, transparent: true, opacity: 0, wireframe: true, depthWrite: false }),
    );
    flash.position.y = boss ? 0.7 : 0.4;
    g.add(flash);
    g.userData.flash = flash;

    const halo = this.ring(boss ? 1.3 : 0.58, 0xf5d28d, 0.1);
    halo.position.y = 0.015;
    g.add(halo);
    g.userData.halo = halo;
    return g;
  }

  clearCombatEffects() {
    for (const f of this.fx) this.dispose(f.mesh);
    this.fx = [];
    for (const g of this.castMeshes.values()) this.dispose(g);
    this.castMeshes.clear();
    for (const f of this.energy) this.dispose(f.mesh);
    this.energy = [];
    for (const pr of this.projectiles) this.dispose(pr.mesh);
    this.projectiles = [];
    for (const b of this.bolts) b.dispose();
    this.bolts = [];
    for (const sb of this.strikeBeams) sb.dispose();
    this.strikeBeams = [];
    for (const d of this.dyingEnemies) this.dispose(d.mesh);
    this.dyingEnemies = [];
    this.recentKills = [];
    this.vfx.clear();
    this.flash = 0;
    this.shake = 0;
    this.camShake = 0;
  }

  chargeMesh(c) {
    const lh = this.currentMap.lighthouse;
    const g = new T.Group();
    this.scene.add(g);
    const from = V(lh.x, 4.9, lh.z);
    const to = V(c.x, 0.5, c.z);

    // Outer translucent guide cone + crisp inner core beam
    const dir = to.clone().sub(from);
    const dist = Math.max(0.2, dir.length());
    const mid = from.clone().add(to).multiplyScalar(0.5);
    const beamAlign = new T.Group();
    beamAlign.position.copy(mid);
    beamAlign.quaternion.setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
    g.add(beamAlign);

    const outerGuideMat = new T.MeshBasicMaterial({
      color: 0xffd97d,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
    });
    const outerGuide = new T.Mesh(new T.CylinderGeometry(0.45, 0.12, dist, 12, 1, true), outerGuideMat);
    beamAlign.add(outerGuide);

    const beamMat = new T.MeshBasicMaterial({
      color: 0xfff3c8,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    const beam = new T.Mesh(new T.CylinderGeometry(0.055, 0.04, dist, 8, 1, true), beamMat);
    beamAlign.add(beam);

    // Lighthouse emitter prism ring
    const lampRingMat = new T.MeshBasicMaterial({
      color: 0xffe49c,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
    });
    const lampRing = new T.Mesh(new T.RingGeometry(0.42, 0.58, 6), lampRingMat);
    lampRing.position.copy(from);
    g.add(lampRing);

    const ring = this.ring(CONFIG.strike.radius, 0xffd680, 0.22);
    ring.position.copy(to);
    g.add(ring);

    // Inward-contracting focus ring + rotating hex reticle on target ground
    const focusRingMat = new T.MeshBasicMaterial({
      color: 0xfff0b4,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
    });
    const innerFocus = new T.Mesh(new T.RingGeometry(CONFIG.strike.radius * 0.86, CONFIG.strike.radius * 0.96, 32), focusRingMat);
    innerFocus.rotation.x = -Math.PI / 2;
    innerFocus.position.set(to.x, to.y + 0.02, to.z);
    g.add(innerFocus);

    const reticleMat = new T.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
    });
    const reticle = new T.Mesh(new T.RingGeometry(CONFIG.strike.radius * 0.36, CONFIG.strike.radius * 0.45, 4), reticleMat);
    reticle.rotation.x = -Math.PI / 2;
    reticle.position.set(to.x, to.y + 0.03, to.z);
    g.add(reticle);

    const core = new T.Mesh(new T.SphereGeometry(0.24, 12, 8), new T.MeshBasicMaterial({ color: 0xfff8de }));
    g.add(core);
    const glow = new T.Mesh(
      new T.SphereGeometry(0.5, 12, 8),
      new T.MeshBasicMaterial({ color: 0xffc370, transparent: true, opacity: 0.32, depthWrite: false, blending: T.AdditiveBlending }),
    );
    core.add(glow);
    g.userData = {
      from,
      to,
      core,
      ring,
      outerGuide,
      outerGuideMat,
      beamMat,
      innerFocus,
      focusRingMat,
      reticle,
      reticleMat,
      lampRing,
      lampRingMat,
      chargeTimer: 0,
    };
    return g;
  }

  #towerByPad(pad) {
    const p = this.currentMap.pads[pad];
    if (!p) return null;
    for (const m of this.towerMeshes.values()) {
      if (Math.abs(m.position.x - p.x) < 0.02 && Math.abs(m.position.z - p.z) < 0.02) return m;
    }
    return null;
  }

  #spawnMortarImpact(x, z, branch) {
    const isCluster = branch === 'cluster';
    const isHeavy = branch === 'heavy';
    const splashRadius = isCluster ? 2.35 : isHeavy ? 1.35 : 1.5;
    const color = isHeavy ? 0xf2715a : isCluster ? 0xff9a52 : 0xf3b87c;

    const ring = this.ring(splashRadius, color, isHeavy ? 0.52 : 0.36);
    ring.position.set(x, 0.5, z);
    this.scene.add(ring);
    this.fx.push({ mesh: ring, age: 0, life: isHeavy ? 0.48 : 0.4, expand: true });

    const blast = new T.Mesh(
      this._projGeos.blast,
      new T.MeshBasicMaterial({ color: isHeavy ? 0xff9b6a : 0xffd68a, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    blast.userData.sharedGeo = true;
    blast.position.set(x, 0.62, z);
    this.scene.add(blast);
    this.fx.push({ mesh: blast, age: 0, life: 0.22, expand: true });

    this.vfx.burst(x, 0.65, z, this.lowQuality ? 6 : isCluster ? 16 : 12, {
      color,
      altColor: 0xffe49c,
      speedMin: 1.8,
      speedMax: isCluster ? 4.8 : 3.6,
      upMin: 1.6,
      upMax: isHeavy ? 4.8 : 3.8,
      sizeMin: 0.8,
      sizeMax: isHeavy ? 1.6 : 1.3,
      lifeMin: 0.25,
      lifeMax: 0.5,
      gravity: 9,
    });
    if (isHeavy) {
      this.camShake = Math.max(this.camShake, 0.14);
    }
  }

  effect(ev) {
    if (ev.type === 'shot') {
      const p = this.currentMap.pads[ev.pad];
      if (!p) return;
      const tower = this.#towerByPad(ev.pad);
      const yaw = Math.atan2(p.x - ev.x, p.z - ev.z);
      let sideOffset = 0;
      if (tower) {
        tower.userData.targetYaw = yaw;
        tower.userData.recoil = 1;
        tower.userData.flashTimer = 0.075;
        if (ev.kind === 'gun' && ev.branch === 'rapid') {
          sideOffset = (tower.userData.gunParity++ % 2 === 0 ? -0.18 : 0.18);
        }
      }

      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const mx = p.x + fwdX * 0.45 + rightX * sideOffset;
      const mz = p.z + fwdZ * 0.45 + rightZ * sideOffset;
      const my = ev.kind === 'mortar' ? 1.18 : 1.05;

      // Muzzle sparks / puff
      this.vfx.burst(mx, my, mz, this.lowQuality ? 1 : 3, {
        color: ev.kind === 'mortar' ? 0xd9d2c0 : 0xffe8a3,
        speedMin: 0.5,
        speedMax: 1.5,
        upMin: 0.4,
        upMax: 1.3,
        sizeMin: 0.45,
        sizeMax: 0.75,
        lifeMin: 0.12,
        lifeMax: 0.22,
        gravity: 1.5,
      });

      if (ev.kind === 'mortar') {
        const dist = Math.hypot(ev.x - mx, ev.z - mz);
        const col = ev.branch === 'heavy' ? 0xf2715a : ev.branch === 'cluster' ? 0xffa65c : 0xffba77;
        const shell = new T.Mesh(
          this._projGeos.mortar,
          new T.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.55, roughness: 0.5, flatShading: true }),
        );
        shell.userData.sharedGeo = true;
        shell.position.set(mx, my, mz);
        this.scene.add(shell);
        this.projectiles.push({
          kind: 'mortar',
          mesh: shell,
          fromX: mx,
          fromY: my,
          fromZ: mz,
          toX: ev.x,
          toY: 0.55,
          toZ: ev.z,
          arcHeight: 1.85 + Math.min(2.2, dist * 0.24),
          age: 0,
          life: 0.24,
          smokeTimer: 0,
          branch: ev.branch || null,
        });
      } else {
        const isPierce = ev.branch === 'pierce';
        const isRapid = ev.branch === 'rapid';
        const col = isPierce ? 0xff9a5c : isRapid ? 0xffe885 : 0xf4dc9a;
        const bolt = new T.Mesh(
          this._projGeos.gun,
          new T.MeshBasicMaterial({ color: col }),
        );
        bolt.userData.sharedGeo = true;
        bolt.scale.set(isPierce ? 1.0 : 0.75, isPierce ? 1.0 : 0.75, isPierce ? 3.2 : 2.3);
        bolt.position.set(mx, my, mz);
        bolt.lookAt(ev.x, 0.62, ev.z);
        this.scene.add(bolt);
        this.projectiles.push({
          kind: 'gun',
          mesh: bolt,
          fromX: mx,
          fromY: my,
          fromZ: mz,
          toX: ev.x,
          toY: 0.62,
          toZ: ev.z,
          age: 0,
          life: 0.09,
          color: col,
          pierce: isPierce,
        });
      }
    }
    if (ev.type === 'arc') {
      const col = ev.branch === 'overload' ? 0xf4a8ff : ev.branch === 'chain' ? 0x99ccff : 0xcfbdff;
      let strands = 1;
      if (ev.branch === 'overload') {
        let stacks = 0;
        for (const tMesh of this.towerMeshes.values()) {
          if (Math.hypot(tMesh.position.x - ev.from.x, tMesh.position.z - ev.from.z) < 0.15) {
            stacks = tMesh.userData.rampStacks || 0;
            break;
          }
        }
        strands = stacks >= 3 ? 3 : 2;
      }
      const bolt = createLightningBolt(V(ev.from.x, 0.95, ev.from.z), V(ev.to.x, 0.68, ev.to.z), col, strands, ev.branch === 'overload' ? 0.18 : 0.26);
      this.scene.add(bolt.group);
      this.bolts.push(bolt);
      this.vfx.burst(ev.to.x, 0.7, ev.to.z, this.lowQuality ? 2 : 4, {
        color: col,
        altColor: 0xffffff,
        speedMin: 1.0,
        speedMax: 2.5,
        upMin: 0.8,
        upMax: 2.2,
        sizeMin: 0.5,
        sizeMax: 0.85,
        lifeMin: 0.14,
        lifeMax: 0.25,
        gravity: 4,
      });
    }
    if (ev.type === 'hurt' && ev.id) {
      const em = this.enemyMeshes.get(ev.id);
      if (em) em.userData.hitSquash = 1;
    }
    if (ev.type === 'kill') {
      this.recentKills.push({ x: ev.x, z: ev.z, kind: ev.kind });
      if (ev.kind === 'boss') {
        this.onCue?.({ text: '深海漩涡击破 +15', x: ev.x, y: 2.2, z: ev.z, color: '#9ee8ff' });
      }
    }
    if (ev.type === 'freezePulse') {
      const ring = this.ring(ev.range, 0x8ce8ff, 0.48);
      ring.position.set(ev.x, 0.52, ev.z);
      this.scene.add(ring);
      this.fx.push({ mesh: ring, age: 0, life: 0.55, expand: true });
      this.vfx.burst(ev.x, 0.7, ev.z, this.lowQuality ? 6 : 16, {
        color: 0x99f0ff,
        altColor: 0xffffff,
        speedMin: 2.0,
        speedMax: 4.5,
        upMin: 1.0,
        upMax: 2.8,
        sizeMin: 0.65,
        sizeMax: 1.15,
        lifeMin: 0.3,
        lifeMax: 0.55,
        gravity: 5,
      });
    }
    if (ev.type === 'heal') {
      const ring = this.ring(ev.radius || 2.4, 0x65e5a8, 0.35);
      ring.position.set(ev.x, 0.52, ev.z);
      this.scene.add(ring);
      this.fx.push({ mesh: ring, age: 0, life: 0.55, expand: true });
      this.vfx.burst(ev.x, 0.75, ev.z, this.lowQuality ? 4 : 9, {
        color: 0x76f0b5,
        altColor: 0xd9ffe8,
        speedMin: 0.6,
        speedMax: 1.8,
        upMin: 1.5,
        upMax: 2.8,
        sizeMin: 0.55,
        sizeMax: 0.9,
        lifeMin: 0.35,
        lifeMax: 0.6,
        gravity: -1.5,
      });
    }
    if (ev.type === 'shieldHit') {
      const ring = this.ring(0.58, 0x74dcff, 0.45);
      ring.position.set(ev.x, 0.65, ev.z);
      this.scene.add(ring);
      this.fx.push({ mesh: ring, age: 0, life: 0.2 });
      const em = ev.id ? this.enemyMeshes.get(ev.id) : null;
      if (em) em.userData.shieldFlash = 1;
    }
    if (ev.type === 'strikeImpact') {
      const lh = this.currentMap.lighthouse;
      const beamFx = createStrikeBeam(
        V(lh.x, 4.9, lh.z),
        V(ev.x, 0.5, ev.z),
        CONFIG.strike.radius,
        this.lowQuality,
      );
      this.scene.add(beamFx.group);
      this.strikeBeams.push(beamFx);

      // Triple-rhythm impact shockwaves (crisp white -> warm gold -> wide aftershock)
      const innerRing = this.ring(CONFIG.strike.radius * 0.6, 0xfff8df, 0.8);
      innerRing.position.set(ev.x, 0.54, ev.z);
      this.scene.add(innerRing);
      this.fx.push({ mesh: innerRing, age: 0, life: 0.28, expand: true });

      const midRing = this.ring(CONFIG.strike.radius * 1.05, 0xffd68a, 0.65);
      midRing.position.set(ev.x, 0.52, ev.z);
      this.scene.add(midRing);
      this.fx.push({ mesh: midRing, age: 0, life: 0.55, expand: true });

      const afterRing = this.ring(CONFIG.strike.radius * 1.45, 0xffbe66, 0.42);
      afterRing.position.set(ev.x, 0.5, ev.z);
      this.scene.add(afterRing);
      this.fx.push({ mesh: afterRing, age: 0, life: 0.85, expand: true });

      const blast = new T.Mesh(
        this._projGeos.blast,
        new T.MeshBasicMaterial({ color: 0xfff3cc, transparent: true, opacity: 0.9, depthWrite: false, blending: T.AdditiveBlending }),
      );
      blast.userData.sharedGeo = true;
      blast.position.set(ev.x, 0.72, ev.z);
      this.scene.add(blast);
      this.fx.push({ mesh: blast, age: 0, life: 0.34, expand: true });

      this.vfx.burst(ev.x, 0.75, ev.z, this.lowQuality ? 10 : 26, {
        color: 0xffe39a,
        altColor: 0xffffff,
        speedMin: 2.2,
        speedMax: 5.5,
        upMin: 2.0,
        upMax: 5.8,
        sizeMin: 0.75,
        sizeMax: 1.45,
        lifeMin: 0.35,
        lifeMax: 0.7,
        gravity: 7,
      });

      this.flash = Math.max(this.flash || 0, 1.35);
      this.camShake = Math.max(this.camShake, 0.28);
    }
    if (ev.type === 'overdrive') {
      const lh = this.currentMap.lighthouse;
      for (const target of ev.targets) {
        const p = this.currentMap.pads[target.pad];
        if (!p) continue;
        for (let i = 0; i < 4; i++) {
          const g = new T.Group();
          const core = new T.Mesh(new T.SphereGeometry(0.045, 6, 4), new T.MeshBasicMaterial({ color: 0x38203e }));
          const glow = new T.Mesh(
            new T.SphereGeometry(0.14, 8, 6),
            new T.MeshBasicMaterial({ color: 0xff8bcb, transparent: true, opacity: 0.5, depthWrite: false, blending: T.AdditiveBlending }),
          );
          g.add(glow, core);
          this.scene.add(g);
          this.energy.push({ mesh: g, age: -i * 0.09, life: 1.1, from: V(lh.x, 4.9, lh.z), to: V(p.x, 1.2, p.z), seed: i });
        }
        const beam = this.line([V(lh.x, 4.9, lh.z), V(p.x, 1.2, p.z)], 0xf5a4d3, this.scene, 0.25);
        this.fx.push({ mesh: beam, age: 0, life: 0.7 });
      }
    }
    if (ev.type === 'factoryProduce') {
      const p = this.currentMap.pads[ev.pad];
      if (p) {
        const ring = this.ring(1.05, 0xf2c96b, 0.65);
        ring.position.set(p.x, 0.55, p.z);
        this.scene.add(ring);
        this.fx.push({ mesh: ring, age: 0, life: 0.75, expand: true });
        this.vfx.burst(p.x, 1.2, p.z, this.lowQuality ? 6 : 14, {
          color: 0xffe082,
          altColor: 0xffffff,
          speedMin: 1.0,
          speedMax: 2.6,
          upMin: 2.2,
          upMax: 4.4,
          sizeMin: 0.65,
          sizeMax: 1.05,
          lifeMin: 0.4,
          lifeMax: 0.75,
          gravity: 5,
        });
        this.onCue?.({ text: `+${ev.amount} 零件`, x: p.x, y: 1.65, z: p.z, color: '#ffe08a' });
      }
    }
    if (ev.type === 'keeperSwing') {
      const ud = this.keeperMesh?.userData;
      if (ud?.useGlb && ud.actions?.attack) {
        const atk = ud.actions.attack;
        const cur = ud.actions[ud.activeLocomotion || 'idle'];
        atk.reset().setEffectiveWeight(1).setEffectiveTimeScale(1.75).play();
        if (!ud.attackPlaying && cur && cur !== atk) {
          cur.crossFadeTo(atk, 0.06, false);
        }
        ud.attackPlaying = true;
      }
      const mx = (ev.x + ev.tx) * 0.5;
      const mz = (ev.z + ev.tz) * 0.5;
      const ring = this.ring(0.75, 0xffe49c, 0.55);
      ring.position.set(mx, 0.72, mz);
      this.scene.add(ring);
      this.fx.push({ mesh: ring, age: 0, life: 0.22, expand: true });
      this.vfx.burst(ev.tx, 0.75, ev.tz, this.lowQuality ? 3 : 6, {
        color: 0xffe08c,
        altColor: 0xffffff,
        speedMin: 1.0,
        speedMax: 2.5,
        upMin: 0.8,
        upMax: 2.1,
        sizeMin: 0.45,
        sizeMax: 0.8,
        lifeMin: 0.16,
        lifeMax: 0.3,
        gravity: 6,
      });
    }
    if (ev.type === 'start' || ev.type === 'lost') {
      this.clearCombatEffects();
    } else if (ev.type === 'clear' || ev.type === 'won') {
      for (const g of this.castMeshes.values()) this.dispose(g);
      this.castMeshes.clear();
      for (const f of this.energy) this.dispose(f.mesh);
      this.energy = [];
      this.flash = 0;
      this.shake = 0;
    }
    if (ev.type === 'boatShot') {
      const ball = new T.Mesh(this._projGeos.gun, new T.MeshBasicMaterial({ color: 0xffe49c }));
      ball.userData.sharedGeo = true;
      ball.scale.set(0.95, 0.95, 2.5);
      ball.position.set(ev.from.x, 0.45, ev.from.z);
      ball.lookAt(ev.to.x, 0.6, ev.to.z);
      this.scene.add(ball);
      this.projectiles.push({
        kind: 'gun',
        mesh: ball,
        fromX: ev.from.x,
        fromY: 0.45,
        fromZ: ev.from.z,
        toX: ev.to.x,
        toY: 0.6,
        toZ: ev.to.z,
        age: 0,
        life: 0.14,
        color: 0xffe49c,
        pierce: true,
      });
    }
    if (ev.type === 'weatherLightning') {
      const bolt = createLightningBolt(V(ev.x, 9.5, ev.z), V(ev.x, 0.5, ev.z), 0xaee6ff, 2, 0.35);
      this.scene.add(bolt.group);
      this.bolts.push(bolt);
      const ring = this.ring(1.65, 0x99e2ff, 0.65);
      ring.position.set(ev.x, 0.52, ev.z);
      this.scene.add(ring);
      this.fx.push({ mesh: ring, age: 0, life: 0.42, expand: true });
      this.vfx.burst(ev.x, 0.75, ev.z, this.lowQuality ? 6 : 14, {
        color: 0xaee6ff,
        altColor: 0xffffff,
        speedMin: 1.5,
        speedMax: 4.0,
        upMin: 1.4,
        upMax: 3.8,
        sizeMin: 0.6,
        sizeMax: 1.15,
        lifeMin: 0.25,
        lifeMax: 0.48,
        gravity: 6,
      });
    }
    if (ev.type === 'escortSuccess') {
      const lh = this.currentMap.lighthouse;
      this.onCue?.({
        text: ev.bonusBoat ? `珍宝护航 +${ev.parts} 零件 +援船` : `商船过境 +${ev.parts} 零件`,
        x: lh.x,
        y: 5.4,
        z: lh.z,
        color: '#ffe48a',
      });
    }
    if (ev.type === 'impact') {
      const lh = this.currentMap.lighthouse;
      this.shake = 0.35;
      this.camShake = Math.max(this.camShake, 0.34);
      this.onImpact?.();
      this.onCue?.({ text: `-${CONFIG.impact}%`, x: lh.x, y: 5.6, z: lh.z, color: '#ff9e8a' });
    }
  }

  dispose(g) {
    const sharedMats = new Set(this.materials.values());
    g.traverse((o) => {
      if (o.geometry && !o.userData.sharedAsset && !o.userData.sharedGeo) {
        o.geometry.dispose();
      }
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (m && !sharedMats.has(m) && !m.userData?.sharedAsset) {
          m.dispose();
        }
      }
    });
    g.removeFromParent();
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    const narrow = w / h < 1;
    this.baseCamera = V(narrow ? 15 : 10, narrow ? 33 : 23, narrow ? 42 : 27);
    this.baseLook = V(0, 0, narrow ? 1 : -0.6);
    this.camera.fov = narrow ? 42 : 36;
    this.applyCamera();
  }

  applyCamera() {
    const zoom = Math.max(1, Math.min(2.5, this.renderZoom || this.zoomLevel));
    const offset = this._tmpVecA.copy(this.baseCamera).sub(this.baseLook).divideScalar(zoom);
    const shakeX = this.camShake > 0 ? (Math.random() - 0.5) * this.camShake * 0.45 : 0;
    const shakeZ = this.camShake > 0 ? (Math.random() - 0.5) * this.camShake * 0.45 : 0;
    const target = this._tmpVecB.set(
      this.baseLook.x + this.renderFocus.x + shakeX,
      this.baseLook.y,
      this.baseLook.z + this.renderFocus.z + shakeZ,
    );
    this.camera.position.copy(target).add(offset);
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  zoomTo(value) {
    this.zoomLevel = Math.max(1, Math.min(2.5, value));
    if (this.zoomLevel === 1) this.focus = { x: 0, z: 0 };
    return this.zoomLevel;
  }

  pan(dx, dz) {
    if (this.zoomLevel === 1) return;
    this.focus.x = Math.max(-7, Math.min(7, this.focus.x + dx));
    this.focus.z = Math.max(-7, Math.min(7, this.focus.z + dz));
    this.renderFocus.x = this.focus.x;
    this.renderFocus.z = this.focus.z;
    this.renderZoom = this.zoomLevel;
    this.applyCamera();
  }

  locate(x, z) {
    this.focus = { x: Math.max(-7, Math.min(7, x)), z: Math.max(-7, Math.min(7, z)) };
    this.zoomLevel = Math.max(this.zoomLevel, 1.8);
  }

  overview() {
    this.zoomLevel = 1;
    this.focus = { x: 0, z: 0 };
    this.focusEnemyId = null;
  }

  point(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.camera);
    const p = new T.Vector3();
    return this.ray.ray.intersectPlane(this.ground, p) ? { x: p.x, z: p.z } : null;
  }

  padAt(x, z) {
    const p = this.currentMap.pads.find((p) => Math.hypot(p.x - x, p.z - z) < 0.78);
    return p?.id ?? null;
  }

  project(x, y, z) {
    const v = V(x, y, z).project(this.camera);
    return { x: ((v.x + 1) * innerWidth) / 2, y: ((1 - v.y) * innerHeight) / 2 };
  }

  showRange(pad, type, level = 1, branch = null) {
    if (pad === null || pad === undefined || !TYPES[type]?.range) {
      this.range.visible = false;
      return;
    }
    const p = this.currentMap.pads[pad];
    if (!p) {
      this.range.visible = false;
      return;
    }
    const r = stats({ type, level, branch }).range;
    this.range.visible = true;
    this.range.position.set(p.x, 0.46, p.z);
    this.range.scale.set(r, 1, r);
  }

  setTarget(p, active) {
    this.target.visible = !!p && active;
    if (p) {
      this.target.position.set(p.x, 0.48, p.z);
      const color = roadDistanceForPaths(this.currentMap.paths, p.x, p.z) <= 0.85 ? 0xf2d58d : 0xc57e70;
      this.target.children.forEach((m) => m.material.color.setHex(color));
    }
  }

  setHighlightPads(padIds = []) {
    this.highlightPads = new Set(padIds);
  }

  screenMoveDir(ix, iy) {
    this.camera.getWorldDirection(this._tmpVecA);
    const fx = this._tmpVecA.x;
    const fz = this._tmpVecA.z;
    const flen = Math.hypot(fx, fz) || 1;
    const fwdX = fx / flen;
    const fwdZ = fz / flen;
    const rightX = -fwdZ;
    const rightZ = fwdX;
    return {
      x: rightX * ix + fwdX * iy,
      z: rightZ * ix + fwdZ * iy,
    };
  }

  #buildKeeper() {
    const lh = this.currentMap.lighthouse;
    const g = new T.Group();
    g.position.set(lh.x, 0.44, lh.z);
    this.scene.add(g);

    const body = new T.Group();
    g.add(body);
    const proceduralBody = new T.Group();
    body.add(proceduralBody);
    // Boots & legs (fallback while GLB loads)
    this.box(proceduralBody, -0.09, 0.14, 0, 0.1, 0.28, 0.12, 0x3b352c);
    this.box(proceduralBody, 0.09, 0.14, 0, 0.1, 0.28, 0.12, 0x3b352c);
    // Warm amber keeper raincoat torso
    this.cyl(proceduralBody, 0, 0.44, 0, 0.19, 0.24, 0.42, 0xe8b54c, 8);
    // Head + knitted watch cap
    this.mesh(new T.SphereGeometry(0.16, 10, 8), 0xf4d2b0, proceduralBody, 0, 0.77, 0);
    this.cyl(proceduralBody, 0, 0.88, 0, 0.14, 0.18, 0.15, 0x2f5361, 8);
    this.mesh(new T.SphereGeometry(0.05, 6, 4), 0xe6cfa0, proceduralBody, 0, 0.97, 0);
    for (const dx of [-0.055, 0.055]) {
      this.mesh(new T.SphereGeometry(0.025, 6, 4), 0x1e2c33, proceduralBody, dx, 0.78, 0.145);
    }

    // Arm pivot holding wooden stick
    const arm = new T.Group();
    arm.position.set(0.24, 0.56, 0.04);
    proceduralBody.add(arm);
    this.box(arm, 0, -0.1, 0.08, 0.08, 0.24, 0.08, 0xd8a33e);
    const stick = this.cyl(arm, 0.02, -0.08, 0.42, 0.03, 0.04, 0.82, 0x8a5b32, 6);
    stick.rotation.x = Math.PI / 2 - 0.35;

    // Overhead HP bar
    const hpGroup = new T.Group();
    hpGroup.position.y = 1.28;
    g.add(hpGroup);
    const hpBg = new T.Mesh(new T.PlaneGeometry(0.76, 0.08), new T.MeshBasicMaterial({ color: 0x173337, depthTest: false }));
    hpGroup.add(hpBg);
    const hpMat = new T.MeshBasicMaterial({ color: 0x9be392, depthTest: false });
    const hpBar = new T.Mesh(new T.PlaneGeometry(0.72, 0.055), hpMat);
    hpBar.position.z = 0.005;
    hpGroup.add(hpBar);

    this.shelterRing = this.ring(1.72, 0x8be6a2, 0.22);
    this.shelterRing.position.set(this.currentMap.lighthouse.x, 0.78, this.currentMap.lighthouse.z);
    this.shelterRing.visible = false;
    this.scene.add(this.shelterRing);

    g.userData = {
      body,
      proceduralBody,
      arm,
      hpGroup,
      hpBar,
      hpMat,
      useGlb: false,
      glbRoot: null,
      glbMaterials: [],
      actions: null,
      activeLocomotion: 'idle',
      desiredLocomotion: 'idle',
      attackPlaying: false,
    };
    this.keeperMesh = g;
  }

  #loadKeeperModel() {
    if (!this.models?.loader || !this.keeperMesh) return;
    this.models.loader
      .loadAsync('./assets/keeper/island-defender-with-stick.glb')
      .then((gltf) => {
        if (!this.keeperMesh) return;
        const ud = this.keeperMesh.userData;
        const root = gltf.scene;
        const ownedMats = [];
        root.traverse((obj) => {
          if (!obj.isMesh) return;
          obj.castShadow = true;
          obj.receiveShadow = true;
          const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
          const clonedMats = mats.map((m) => {
            const c = m.clone();
            c.userData.ownedMat = true;
            c.roughness = Math.max(0.72, c.roughness ?? 0.85);
            c.metalness = Math.min(0.15, c.metalness ?? 0.05);
            ownedMats.push(c);
            return c;
          });
          if (Array.isArray(obj.material)) obj.material = clonedMats;
          else if (clonedMats.length) obj.material = clonedMats[0];
        });
        root.scale.setScalar(1.42);
        ud.body.add(root);
        ud.proceduralBody.visible = false;
        ud.glbRoot = root;
        ud.glbMaterials = ownedMats;

        const clips = new Map((gltf.animations || []).map((c) => [c.name, c]));
        const mixer = new T.AnimationMixer(root);
        const idleClip = clips.get('idle') || gltf.animations?.[0] || null;
        const runClip = clips.get('sprint') || clips.get('walk') || idleClip;
        const attackClip = clips.get('attack-melee-right') || clips.get('attack-melee-left') || null;

        const actions = {
          idle: idleClip ? mixer.clipAction(idleClip) : null,
          run: runClip ? mixer.clipAction(runClip) : null,
          attack: attackClip ? mixer.clipAction(attackClip) : null,
        };
        if (actions.idle) actions.idle.setLoop(T.LoopRepeat, Infinity);
        if (actions.run) {
          actions.run.setLoop(T.LoopRepeat, Infinity);
          actions.run.setEffectiveTimeScale(1.15);
        }
        if (actions.attack) {
          actions.attack.setLoop(T.LoopOnce, 1);
          actions.attack.clampWhenFinished = false;
          actions.attack.setEffectiveTimeScale(1.75);
        }
        if (actions.idle) actions.idle.play();

        mixer.addEventListener('finished', (e) => {
          if (actions.attack && e.action === actions.attack) {
            ud.attackPlaying = false;
            const targetName = ud.desiredLocomotion || 'idle';
            const next = actions[targetName] || actions.idle;
            if (next) {
              next.reset().setEffectiveWeight(1).play();
              actions.attack.crossFadeTo(next, 0.1, false);
              ud.activeLocomotion = targetName;
            }
          }
        });

        this.keeperMixer = mixer;
        ud.actions = actions;
        ud.activeLocomotion = 'idle';
        ud.desiredLocomotion = 'idle';
        ud.attackPlaying = false;
        ud.useGlb = true;
      })
      .catch((err) => {
        console.warn('Failed to load keeper GLB, using procedural fallback.', err);
      });
  }

  setQuality(low) {
    this.lowQuality = !!low;
    this.quality = low ? 'low' : 'high';
    this.renderer.setPixelRatio(low ? 1 : Math.min(devicePixelRatio, 1.7));
    this.renderer.shadowMap.enabled = !low;
    this.sun.castShadow = !low;
    this.vfx.setBudget(low ? 90 : 280);
  }

  #startEnemyDeath(g, delay = 0) {
    if (g.userData.hp) g.userData.hp.visible = false;
    if (g.userData.net) g.userData.net.visible = false;
    if (g.userData.ice) g.userData.ice.visible = false;
    if (g.userData.halo) g.userData.halo.visible = false;
    if (g.userData.shieldBubble) g.userData.shieldBubble.visible = false;
    const isBoss = g.userData.kind === 'boss';
    this.dyingEnemies.push({
      mesh: g,
      kind: g.userData.kind,
      age: 0,
      delay,
      life: isBoss ? 0.88 : 0.3,
      bursted: false,
      stageTimer: 0,
      stages: 0,
      startY: g.position.y,
      tiltDir: Math.random() > 0.5 ? 1 : -1,
    });
  }

  #emitDeathBurst(x, y, z, kind) {
    const def = ENEMIES[kind] || ENEMIES.green;
    const baseCol = parseInt(def.color.slice(1), 16);
    if (kind === 'boss') {
      const ring = this.ring(1.9, 0x99e2ff, 0.65);
      ring.position.set(x, 0.55, z);
      this.scene.add(ring);
      this.fx.push({ mesh: ring, age: 0, life: 0.65, expand: true });
      this.vfx.burst(x, y + 0.6, z, this.lowQuality ? 12 : 26, {
        color: 0x99e2ff,
        altColor: 0xffe49c,
        speedMin: 2.2,
        speedMax: 5.5,
        upMin: 2.0,
        upMax: 5.8,
        sizeMin: 0.85,
        sizeMax: 1.75,
        lifeMin: 0.4,
        lifeMax: 0.75,
        gravity: 7,
      });
      this.camShake = Math.max(this.camShake, 0.25);
      return;
    }
    this.vfx.burst(x, y + 0.35, z, this.lowQuality ? 5 : 11, {
      color: baseCol,
      altColor: 0xffe4aa,
      speedMin: 1.4,
      speedMax: 3.4,
      upMin: 1.4,
      upMax: 3.6,
      sizeMin: 0.6,
      sizeMax: 1.15,
      lifeMin: 0.25,
      lifeMax: 0.48,
      gravity: 8.5,
    });
  }

  update(game, dt) {
    const realDt = Math.max(0, Math.min(dt, 0.1));
    const combatDt = Math.max(0, Math.min(0.25, game.elapsed - this.lastCombatTime));
    if (game.elapsed < this.lastCombatTime) {
      this.clearCombatEffects();
      this.lastHp = game.hp;
    }
    this.lastCombatTime = game.elapsed;
    this.visualTime += realDt;
    const time = this.visualTime;

    // Combat FX delta: paused during wave = 0; scales with 2x during wave; plays smoothly during build/won celebration
    const fxDt = game.phase === 'wave' ? combatDt : game.phase === 'build' || game.phase === 'won' ? realDt : 0;

    // Smooth camera damping + shake
    const camK = 1 - Math.exp(-10 * realDt);
    this.renderZoom += (this.zoomLevel - this.renderZoom) * camK;
    this.renderFocus.x += (this.focus.x - this.renderFocus.x) * camK;
    this.renderFocus.z += (this.focus.z - this.renderFocus.z) * camK;
    if (Math.abs(this.zoomLevel - this.renderZoom) < 0.001) this.renderZoom = this.zoomLevel;
    this.camShake = Math.max(0, this.camShake - realDt * 1.4);
    this.applyCamera();

    // Sky mood transition for day / twilight / storm / night / dawn
    const moodName = game.skyMood?.() || 'dusk';
    const mood = SKY_PALETTES[moodName] || SKY_PALETTES.dusk;
    const lerpK = Math.min(1, realDt * 1.8);
    this.scene.background.lerp(this._tmpColor.setHex(mood.bg), lerpK);
    this.scene.fog.color.lerp(this._tmpColor.setHex(mood.fog), lerpK);
    this.sun.color.lerp(this._tmpColor.setHex(mood.sun), lerpK);
    this.sun.intensity += (mood.sunInt + (game.od > 0 ? 0.25 : 0) - this.sun.intensity) * lerpK;
    this.hemi.intensity += (mood.hemiInt - this.hemi.intensity) * lerpK;

    const lh = this.currentMap.lighthouse;
    // Repair visual detection
    if (this.lastHp === null) this.lastHp = game.hp;
    if (game.hp > this.lastHp) {
      const gained = game.hp - this.lastHp;
      const ring = this.ring(1.9, 0x8fe898, 0.55);
      ring.position.set(lh.x, 0.9, lh.z);
      this.scene.add(ring);
      this.fx.push({ mesh: ring, age: 0, life: 0.65, expand: true });
      this.vfx.burst(lh.x, 1.4, lh.z, this.lowQuality ? 6 : 16, {
        color: 0x9df0a0,
        altColor: 0xffe49c,
        speedMin: 0.8,
        speedMax: 2.0,
        upMin: 2.0,
        upMax: 4.0,
        sizeMin: 0.65,
        sizeMax: 1.05,
        lifeMin: 0.45,
        lifeMax: 0.8,
        gravity: -1.5,
      });
      this.onCue?.({ text: `+${gained}% 修复`, x: lh.x, y: 5.6, z: lh.z, color: '#a6e8a0' });
    }
    this.lastHp = game.hp;

    // Sea, tide level, fog density, buoys, ships, coastal support boats & escort ship
    const weather = game.activeWeather;
    const targetWaterY = game.phase === 'wave' && weather?.id === 'springTide' ? -0.14 : game.phase === 'wave' ? -0.26 : -0.35;
    this.waterY += (targetWaterY - this.waterY) * Math.min(1, realDt * 2.5);
    this.water.position.y = this.waterY;
    this.waterMaterial.uniforms.time.value = time;
    this.waterMaterial.uniforms.tide.value = game.phase === 'wave' ? (weather?.tideHeight || 1) : 0;
    const targetFogDensity = weather?.forcesFog ? 0.024 : weather?.id === 'thunderstorm' ? 0.017 : 0.012;
    this.scene.fog.density += (targetFogDensity - this.scene.fog.density) * Math.min(1, realDt * 2);

    // Sync coastal support boats
    const boatIds = new Set((game.supportBoats || []).map((b) => b.id));
    for (const [bid, mesh] of this.supportBoatMeshes) {
      if (!boatIds.has(bid)) {
        this.dispose(mesh);
        this.supportBoatMeshes.delete(bid);
      }
    }
    for (const b of game.supportBoats || []) {
      if (!this.supportBoatMeshes.has(b.id)) {
        const bg = new T.Group();
        bg.position.set(b.x, -0.22, b.z);
        bg.rotation.y = b.rotY || 0;
        const modelMap = {
          gunboat: 'ship-small',
          searchboat: 'boat-row-large',
          trawler: 'boat-row-small',
          repairship: 'ship-medium',
        };
        const mdlName = modelMap[b.type] || 'boat-row-large';
        if (this.models?.has(mdlName)) {
          const tint = b.type === 'gunboat' ? 0xe59d6c : b.type === 'searchboat' ? 0xffe49c : b.type === 'repairship' ? 0x8be6a2 : 0x8ad6c5;
          bg.add(this.models.clone(mdlName, { scale: b.type === 'gunboat' || b.type === 'repairship' ? 0.28 : 0.55, tint }));
        } else {
          this.box(bg, 0, 0.15, 0, 0.9, 0.3, 1.5, 0xc99c5d);
        }
        if (b.type === 'searchboat') {
          const sRing = this.ring(BOAT_TYPES.searchboat.radius, 0xffe49c, 0.09);
          sRing.position.y = 0.22;
          bg.add(sRing);
        }
        this.boatGroup.add(bg);
        this.supportBoatMeshes.set(b.id, bg);
      }
      const mesh = this.supportBoatMeshes.get(b.id);
      mesh.position.y = this.waterY + 0.12 + Math.sin(time * 1.4 + b.id) * 0.06;
      mesh.rotation.z = Math.sin(time * 1.1 + b.id) * 0.05;
    }

    // Sync sailing escort ship
    const escort = game.escortShip;
    if (escort && escort.active) {
      if (!this.escortMesh) {
        const eg = new T.Group();
        const isTreas = escort.kind === 'treasure';
        const mdl = this.models?.has('ship-large') ? this.models.clone('ship-large', { scale: 0.36, tint: isTreas ? 0xffdf7a : 0xebd9b8 }) : null;
        if (mdl) eg.add(mdl);
        else this.box(eg, 0, 0.25, 0, 1.1, 0.5, 2.4, isTreas ? 0xffd26b : 0xdccbb0);
        const beacon = this.ring(1.25, isTreas ? 0xffd76b : 0x9be6c0, 0.28);
        beacon.position.y = 0.22;
        eg.add(beacon);
        this.boatGroup.add(eg);
        this.escortMesh = eg;
      }
      const lane = this.currentMap.escortLane;
      const ex = lane.from.x + (lane.to.x - lane.from.x) * escort.progress;
      const ez = lane.from.z + (lane.to.z - lane.from.z) * escort.progress;
      this.escortMesh.position.set(ex, this.waterY + 0.16 + Math.sin(time * 1.8) * 0.07, ez);
      this.escortMesh.rotation.y = Math.atan2(lane.to.x - lane.from.x, lane.to.z - lane.from.z);
    } else if (this.escortMesh) {
      this.dispose(this.escortMesh);
      this.escortMesh = null;
    }
    this.foams.forEach((f, i) => {
      f.visible = this.currentMap.islands.length === 1;
      if (!f.visible) return;
      const progress = (time * (game.phase === 'wave' ? 0.18 : 0.11) + i / 3) % 1;
      f.scale.setScalar(1.025 - progress * 0.055);
      f.material.opacity = Math.sin(progress * Math.PI) * 0.38;
    });
    this.buoys.forEach((b, i) => {
      b.position.y = -0.12 + Math.sin(time * 1.2 + i) * 0.08;
      b.rotation.z = Math.sin(time * 0.8 + i) * 0.06;
    });
    for (const s of this.ships) {
      s.mesh.position.y = s.baseY + Math.sin(time * s.speed + s.phase) * s.amp;
      s.mesh.rotation.z = Math.sin(time * s.speed * 0.7 + s.phase) * s.rotAmp;
      if (s.ghost) {
        s.mesh.visible = game.isNight?.() || game.wave >= 9 || game.phase === 'won';
      }
    }
    if (!this.lowQuality) {
      const windMult = moodName === 'storm' || moodName === 'abyss' ? 1.75 : moodName === 'night' ? 1.25 : 1;
      for (const sp of this.swayProps) {
        sp.mesh.rotation.x = sp.baseX + Math.sin(time * sp.speed + sp.phase) * sp.amp * windMult;
        sp.mesh.rotation.z = sp.baseZ + Math.cos(time * sp.speed * 0.85 + sp.phase) * sp.amp * 0.8 * windMult;
      }
    }
    for (const ra of this.roadArrows) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.8 - ra.phase);
      ra.mesh.position.y = 0.43 + pulse * 0.035;
      ra.mesh.material.emissiveIntensity = 0.12 + pulse * 0.35;
    }

    // Towers sync, build/upgrade/sell pop, turret rotation, recoil & idle animations
    const towerMap = new Map(game.towers.map((t) => [t.id, t]));
    const isFreshReset = game.towers.length === 1 && game.towers[0].id === 1 && game.wave === 0 && this.prevTowerIds.size > 1;
    if (isFreshReset) {
      this.prevTowerIds.clear();
      this.prevTowerCoords.clear();
    }
    for (const [id, g] of this.towerMeshes) {
      const t = towerMap.get(id);
      const expectedSig = t ? `${t.type}:${t.level}:${(t.level >= 3 ? stats(t).branch : '') || ''}:${this.modelVersion}` : '';
      if (!t || g.userData.sig !== expectedSig) {
        if (!t && !isFreshReset && this.prevTowerIds.has(id)) {
          const old = this.prevTowerCoords.get(id);
          if (old) {
            const ring = this.ring(0.85, 0xe9cb84, 0.45);
            ring.position.set(old.x, 0.52, old.z);
            this.scene.add(ring);
            this.fx.push({ mesh: ring, age: 0, life: 0.35, expand: true });
            this.vfx.burst(old.x, 0.9, old.z, this.lowQuality ? 4 : 10, {
              color: 0xe9cb84,
              altColor: 0xd0e2d8,
              speedMin: 1.0,
              speedMax: 2.4,
              upMin: 1.2,
              upMax: 2.6,
              sizeMin: 0.6,
              sizeMax: 1.0,
              lifeMin: 0.25,
              lifeMax: 0.45,
              gravity: 4,
            });
          }
          this.prevTowerIds.delete(id);
          this.prevTowerCoords.delete(id);
        }
        if (g.userData.netGrid) this.dispose(g.userData.netGrid);
        this.dispose(g);
        this.towerMeshes.delete(id);
      }
    }

    const night = !!game.isNight?.();
    for (const t of game.towers) {
      const p = this.currentMap.pads[t.pad];
      if (!p) continue;
      if (!this.towerMeshes.has(t.id)) {
        const g = this.makeTower(t);
        this.towerMeshes.set(t.id, g);
        const wasKnown = this.prevTowerIds.has(t.id);
        this.prevTowerIds.add(t.id);
        this.prevTowerCoords.set(t.id, { x: p.x, z: p.z });

        if (wasKnown) {
          // Upgraded!
          const branch = t.level >= 3 ? stats(t).branch : null;
          const upColor = branch ? BRANCHES[t.type]?.[branch]?.color || 0xffe08a : 0xffe08a;
          const ring = this.ring(0.95, upColor, 0.6);
          ring.position.set(p.x, 0.55, p.z);
          this.scene.add(ring);
          this.fx.push({ mesh: ring, age: 0, life: 0.45, expand: true });
          if (t.level >= 3) {
            const pillar = new T.Mesh(
              this._projGeos.pillar,
              new T.MeshBasicMaterial({ color: upColor, transparent: true, opacity: 0.45, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending }),
            );
            pillar.userData.sharedGeo = true;
            pillar.scale.set(0.65, 0.8, 0.65);
            pillar.position.set(p.x, 1.4, p.z);
            this.scene.add(pillar);
            this.fx.push({ mesh: pillar, age: 0, life: 0.4 });
          }
          this.vfx.burst(p.x, 0.95, p.z, this.lowQuality ? 5 : 12, {
            color: upColor,
            altColor: 0xffffff,
            speedMin: 1.2,
            speedMax: 2.8,
            upMin: 1.8,
            upMax: 3.6,
            sizeMin: 0.65,
            sizeMax: 1.05,
            lifeMin: 0.3,
            lifeMax: 0.55,
            gravity: 5,
          });
        } else if (game.elapsed > 0 || t.id > 1) {
          // Built by player
          const ring = this.ring(0.75, 0xd8cdb0, 0.45);
          ring.position.set(p.x, 0.52, p.z);
          this.scene.add(ring);
          this.fx.push({ mesh: ring, age: 0, life: 0.35, expand: true });
          this.vfx.burst(p.x, 0.72, p.z, this.lowQuality ? 4 : 8, {
            color: 0xe2d4ad,
            speedMin: 1.2,
            speedMax: 2.4,
            upMin: 0.8,
            upMax: 2.0,
            sizeMin: 0.55,
            sizeMax: 0.9,
            lifeMin: 0.25,
            lifeMax: 0.4,
            gravity: 5,
          });
        }
      }

      const g = this.towerMeshes.get(t.id);
      g.userData.rampStacks = t.rampStacks || 0;

      // Spawn spring animation (real time so build feels snappy even if paused)
      if (g.userData.spawnAnim > 0) {
        g.userData.spawnAnim = Math.max(0, g.userData.spawnAnim - realDt / 0.28);
        const u = 1 - g.userData.spawnAnim;
        const spring = 1 + Math.sin(u * Math.PI * 1.4) * 0.24 * (1 - u);
        const xz = 0.65 + 0.35 * u + (spring - 1) * -0.45;
        g.scale.set(xz, Math.max(0.2, u < 0.15 ? u / 0.15 : spring), xz);
      } else {
        g.scale.set(1, 1, 1);
      }

      // Smooth turret yaw & recoil
      const head = g.userData.head;
      const yawDiff = shortestAngleDiff(g.userData.currentYaw, g.userData.targetYaw);
      g.userData.currentYaw += yawDiff * (1 - Math.exp(-18 * fxDt));
      head.rotation.y = g.userData.currentYaw;

      if (g.userData.recoil > 0) {
        g.userData.recoil = Math.max(0, g.userData.recoil - fxDt * 5.2);
        const rec = Math.sin(g.userData.recoil * Math.PI);
        head.position.x = Math.sin(g.userData.currentYaw) * rec * 0.14;
        head.position.z = Math.cos(g.userData.currentYaw) * rec * 0.14;
        head.position.y = g.userData.headBaseY;
        const sq = 1 - rec * 0.08;
        head.scale.set(1 + (1 - sq) * 0.5, sq, 1 + (1 - sq) * 0.5);
      } else {
        head.position.set(0, g.userData.headBaseY, 0);
        head.scale.set(1, 1, 1);
      }

      if (g.userData.muzzleFlash) {
        if (g.userData.flashTimer > 0) {
          g.userData.flashTimer = Math.max(0, g.userData.flashTimer - fxDt);
        }
        g.userData.muzzleFlash.visible = g.userData.flashTimer > 0;
      }

      // Facility idle animations
      const odSpin = game.od > 0 ? 2.4 : 1;
      if (g.userData.arcOrb) {
        g.userData.arcOrb.position.y = g.userData.arcOrbBaseY + Math.sin(time * 3.2 * odSpin + t.id) * 0.05;
        g.userData.arcOrb.rotation.y = time * 1.4 * odSpin;
      }
      if (g.userData.arcOrbs) {
        g.userData.arcOrbs.forEach((orb, idx) => {
          orb.position.y = 1.12 + Math.sin(time * 4 * odSpin + idx * 1.6) * 0.04;
        });
      }
      if (g.userData.iceShards) {
        g.userData.iceShards.forEach((item, idx) => {
          const a = item.baseAngle + time * 0.7;
          item.mesh.position.set(Math.cos(a) * 0.28, 0.76 + Math.sin(time * 2.5 + idx) * 0.04, Math.sin(a) * 0.28);
          item.mesh.rotation.y = a;
        });
      }
      if (g.userData.relayOrb?.material) {
        g.userData.relayOrb.material.emissiveIntensity = (night ? 1.2 : 0.7) + Math.sin(time * 2.6 + t.id) * 0.35;
      }
      if (g.userData.factoryGlow?.material) {
        g.userData.factoryGlow.material.emissiveIntensity = 0.85 + t.level * 0.2 + Math.sin(time * 3.5) * 0.25;
        g.userData.smokeCD -= realDt;
        if (g.userData.smokeCD <= 0) {
          g.userData.smokeCD = this.lowQuality ? 0.95 : 0.42;
          this.vfx.spawn({
            x: p.x - 0.2 + (Math.random() - 0.5) * 0.06,
            y: g.userData.chimneyTopY || 1.7,
            z: p.z - 0.2 + (Math.random() - 0.5) * 0.06,
            vx: (Math.random() - 0.5) * 0.22,
            vy: 0.7 + Math.random() * 0.35,
            vz: (Math.random() - 0.5) * 0.22,
            color: 0xd8dfd5,
            size: 0.55 + t.level * 0.1,
            life: 0.75,
            gravity: -0.3,
            drag: 1.2,
          });
        }
      }

      g.userData.aura.visible = game.od > 0 && stats(t).damage > 0;
      g.userData.aura.children[0].material.color.setHex(0xf29bcf);
      g.userData.aura.children[0].material.opacity = 0.2 + Math.sin(game.elapsed * 8) * 0.08;
      if (g.userData.jamAura) {
        g.userData.jamAura.visible = !!t.jammed && stats(t).damage > 0;
        g.userData.jamAura.children[0].material.opacity = 0.22 + Math.sin(time * 9) * 0.1;
      }
      if (g.userData.netGrid) {
        g.userData.netGrid.visible = game.phase === 'wave';
        if (g.userData.netGrid.visible) {
          g.userData.netGrid.position.y = 0.44 + Math.sin(time * 3 + t.id) * 0.015;
        }
      }
      if (g.userData.lightRing) g.userData.lightRing.visible = night;
    }

    // Enemies sync, procedural movement, shield shatter & death transitions
    const enemyMap = new Map(game.enemies.map((e) => [e.id, e]));
    for (const [id, g] of this.enemyMeshes) {
      const e = enemyMap.get(id);
      if (!e || g.userData.sig !== `${e.kind}:${this.modelVersion}`) {
        this.enemyMeshes.delete(id);
        if (!e && g.userData.sig) {
          // Check if killed
          const killIdx = this.recentKills.findIndex(
            (k) => k.kind === g.userData.kind && Math.hypot(k.x - g.position.x, k.z - g.position.z) < 0.85,
          );
          if (killIdx >= 0) {
            this.recentKills.splice(killIdx, 1);
            let delay = 0;
            for (const pr of this.projectiles) {
              if (pr.kind === 'mortar' && Math.hypot(pr.toX - g.position.x, pr.toZ - g.position.z) < 1.7) {
                const rem = pr.life - pr.age;
                if (rem > 0.02 && rem < 0.2) delay = Math.max(delay, rem);
              }
            }
            this.#startEnemyDeath(g, Math.min(0.18, delay));
            continue;
          }
        }
        this.dispose(g);
      }
    }
    this.recentKills.length = 0;

    for (const e of game.enemies) {
      if (!this.enemyMeshes.has(e.id)) this.enemyMeshes.set(e.id, this.makeEnemy(e));
      const g = this.enemyMeshes.get(e.id);
      const body = g.userData.body;
      const frozen = (e.freeze || 0) > 0;
      const moving = !e.atTower && !frozen;
      const pace = (game.elapsed * (e.speed || 1) * (1 - (e.slow || 0)) * 7.5) + e.id * 1.3;

      let baseY = 0.43;
      if (e.kind === 'healer' || e.kind === 'jammer') {
        baseY = 0.48 + Math.sin(game.elapsed * 3.5 + e.id) * 0.06;
      } else if (moving) {
        baseY = 0.43 + Math.abs(Math.sin(pace)) * (e.kind === 'purple' ? 0.045 : e.kind === 'boss' ? 0.035 : 0.025);
      }
      g.position.set(e.x, baseY, e.z);

      const lanePath = this.currentMap.paths[e.lane || 0] || this.currentMap.paths[0];
      const next = pathPositionOn(lanePath, e.distance + 0.15);
      const ahead = pathPositionOn(lanePath, e.distance + 0.5);
      const heading = Math.atan2(next.x - e.x, next.z - e.z);
      if (moving) {
        body.rotation.y = heading;
      }

      // Per-species procedural movement
      if (e.kind === 'boss') {
        if (g.userData.bossLegs) {
          g.userData.bossLegs.forEach((leg) => {
            const { side, idx } = leg.userData;
            if (moving) {
              const stride = Math.sin(pace * 0.7 + idx * 1.15 + (side > 0 ? 0 : Math.PI));
              leg.rotation.z = side * Math.max(0, stride) * 0.22;
              leg.rotation.y = Math.cos(pace * 0.7 + idx * 1.15) * 0.16 * side;
            } else {
              leg.rotation.z = 0;
              leg.rotation.y = 0;
            }
          });
        }
        if (g.userData.bossHeads) {
          g.userData.bossHeads.forEach((head) => {
            const idx = head.userData.idx;
            const tPhase = game.elapsed * 2.6 + idx * 0.85;
            if (!frozen) {
              head.rotation.x = Math.sin(tPhase) * 0.14 + (e.atTower ? Math.max(0, 1 - (e.impactCD || 0) / CONFIG.bossImpactInterval) * 0.25 : 0);
              head.rotation.y = Math.cos(tPhase * 0.75) * 0.18;
            }
          });
        }
        if (e.atTower && !frozen) {
          const charge = 1 - Math.max(0, Math.min(1, (e.impactCD || 0) / CONFIG.bossImpactInterval));
          body.rotation.x = charge > 0.85 ? (charge - 0.85) * 1.5 : -charge * 0.12;
        } else {
          body.rotation.x = 0;
          body.rotation.z = moving ? Math.sin(pace * 0.7) * 0.04 : 0;
        }
      } else if (e.kind === 'raider') {
        const aheadHeading = Math.atan2(ahead.x - next.x, ahead.z - next.z);
        const turnRate = shortestAngleDiff(heading, aheadHeading);
        body.rotation.z = moving ? Math.max(-0.32, Math.min(0.32, -turnRate * 1.8)) : 0;
        body.rotation.x = moving ? -0.05 + Math.sin(game.elapsed * 10 + e.id) * 0.03 : 0;
        if (moving && !this.lowQuality) {
          g.userData.wakeTimer -= fxDt;
          if (g.userData.wakeTimer <= 0) {
            g.userData.wakeTimer = 0.09;
            this.vfx.spawn({
              x: e.x - Math.sin(heading) * 0.32 + (Math.random() - 0.5) * 0.12,
              y: 0.45,
              z: e.z - Math.cos(heading) * 0.32 + (Math.random() - 0.5) * 0.12,
              vx: (Math.random() - 0.5) * 0.4,
              vy: 0.35,
              vz: (Math.random() - 0.5) * 0.4,
              color: 0xe6f4ef,
              size: 0.5,
              life: 0.3,
              gravity: 1.2,
            });
          }
        }
      } else if (e.kind === 'jammer') {
        const pulse = Math.sin(game.elapsed * 4.5 + e.id);
        body.scale.set(1 + pulse * 0.08, 1 - pulse * 0.07, 1 + pulse * 0.08);
        if (g.userData.jamRing) {
          const s = 0.92 + Math.sin(game.elapsed * 5 + e.id) * 0.12;
          g.userData.jamRing.scale.setScalar(s);
        }
      } else if (e.kind === 'healer') {
        if (g.userData.healerOrb) g.userData.healerOrb.rotation.y = game.elapsed * 1.5;
        if (g.userData.healRing) g.userData.healRing.rotation.y = -game.elapsed * 0.9;
        if (g.userData.silenceRing) {
          const silenced = (e.healSilence || 0) > 0;
          g.userData.silenceRing.visible = silenced;
          if (silenced) {
            g.userData.silenceRing.rotation.y = game.elapsed * 3.5;
            g.userData.silenceRing.scale.setScalar(0.9 + Math.sin(game.elapsed * 10) * 0.1);
          }
        }
      } else if (e.kind === 'shield') {
        if (g.userData.shieldBubble && (e.shield || 0) > 0) {
          if (g.userData.shieldFlash > 0) g.userData.shieldFlash = Math.max(0, g.userData.shieldFlash - fxDt * 5);
          const breath = 1 + Math.sin(game.elapsed * 3.2 + e.id) * 0.04 + g.userData.shieldFlash * 0.15;
          g.userData.shieldBubble.scale.setScalar(breath);
          g.userData.shieldBubble.material.opacity = 0.24 + g.userData.shieldFlash * 0.35;
        }
      } else {
        if (g.userData.legs) {
          g.userData.legs.forEach((l, idx) => {
            l.mesh.rotation.y = moving ? Math.sin(pace * 1.3 + idx * 1.6) * 0.35 : 0;
          });
        }
        if (g.userData.fins) {
          g.userData.fins.forEach((f, idx) => {
            f.mesh.rotation.z = -f.side * 0.8 + (moving ? Math.sin(pace * 1.6 + idx) * 0.12 : 0);
          });
        }
        if (e.kind === 'red' && moving) body.rotation.x = 0.16;
        else if (e.kind === 'green' && moving) body.rotation.z = Math.sin(pace) * 0.08;
        else if (e.kind === 'purple' && moving) body.rotation.z = Math.sin(pace * 0.7) * 0.05;
        else body.rotation.set(0, body.rotation.y, 0);
      }

      // Hit squash elastic recovery (without mutating shared asset materials)
      if (g.userData.hitSquash > 0) {
        g.userData.hitSquash = Math.max(0, g.userData.hitSquash - fxDt * 6.5);
        const sq = Math.sin(g.userData.hitSquash * Math.PI);
        if (e.kind !== 'jammer') {
          body.scale.set(1 + sq * 0.16, Math.max(0.65, 1 - sq * 0.18), 1 + sq * 0.16);
        }
      } else if (e.kind !== 'jammer') {
        body.scale.set(1, 1, 1);
      }

      // Burn embers
      if ((e.burnUntil || 0) > game.elapsed && !this.lowQuality) {
        g.userData.burnTimer -= fxDt;
        if (g.userData.burnTimer <= 0) {
          g.userData.burnTimer = 0.16;
          this.vfx.spawn({
            x: e.x + (Math.random() - 0.5) * 0.25,
            y: 0.7,
            z: e.z + (Math.random() - 0.5) * 0.25,
            vx: (Math.random() - 0.5) * 0.4,
            vy: 1.2 + Math.random() * 0.6,
            vz: (Math.random() - 0.5) * 0.4,
            color: Math.random() > 0.5 ? 0xff7b3b : 0xffcd66,
            size: 0.6,
            life: 0.35,
            gravity: -0.8,
          });
        }
      }

      // Shield shatter burst detection
      const curShield = e.shield || 0;
      if (g.userData.prevShield > 0 && curShield <= 0) {
        const ring = this.ring(0.95, 0x74dcff, 0.7);
        ring.position.set(e.x, 0.75, e.z);
        this.scene.add(ring);
        this.fx.push({ mesh: ring, age: 0, life: 0.35, expand: true });
        this.vfx.burst(e.x, 0.75, e.z, this.lowQuality ? 7 : 16, {
          color: 0x74dcff,
          altColor: 0xffffff,
          speedMin: 1.8,
          speedMax: 4.2,
          upMin: 1.4,
          upMax: 3.6,
          sizeMin: 0.65,
          sizeMax: 1.1,
          lifeMin: 0.28,
          lifeMax: 0.5,
          gravity: 7,
        });
      }
      g.userData.prevShield = curShield;

      g.userData.bar.scale.x = Math.max(0, e.hp / e.maxHp);
      g.userData.hp.quaternion.copy(this.camera.quaternion);
      if (g.userData.shieldBar && e.maxShield > 0) {
        g.userData.shieldBar.scale.x = Math.max(0, curShield / e.maxShield);
        g.userData.shieldBar.visible = curShield > 0;
      }
      if (g.userData.shieldBubble) {
        g.userData.shieldBubble.visible = curShield > 0;
      }
      g.userData.net.visible = e.slow > 0;
      if (g.userData.ice) g.userData.ice.visible = frozen;
      g.userData.flash.material.opacity = e.hit > 0 ? 0.8 : 0;
      g.userData.halo.visible = game.enemies.length === 1 || e.id === this.focusEnemyId;
    }

    // Update dying enemies (collapse + delayed mortar sync + Boss multi-stage explosion)
    this.dyingEnemies = this.dyingEnemies.filter((d) => {
      if (d.delay > 0) {
        d.delay -= fxDt;
        d.mesh.position.x += (Math.random() - 0.5) * 0.03;
        return true;
      }
      if (!d.bursted) {
        d.bursted = true;
        this.#emitDeathBurst(d.mesh.position.x, d.startY, d.mesh.position.z, d.kind);
      }
      d.age += fxDt;
      const k = Math.min(1, d.age / d.life);
      if (d.kind === 'boss') {
        d.stageTimer += fxDt;
        if (d.stageTimer >= 0.16 && d.stages < 4) {
          d.stageTimer = 0;
          d.stages++;
          const ox = (Math.random() - 0.5) * 1.4;
          const oz = (Math.random() - 0.5) * 1.4;
          this.vfx.burst(d.mesh.position.x + ox, 0.85 + Math.random() * 0.7, d.mesh.position.z + oz, this.lowQuality ? 5 : 10, {
            color: d.stages % 2 ? 0xffe49c : 0x74dcff,
            altColor: 0xffffff,
            speedMin: 1.5,
            speedMax: 3.8,
            upMin: 1.6,
            upMax: 4.2,
            sizeMin: 0.75,
            sizeMax: 1.35,
            lifeMin: 0.3,
            lifeMax: 0.55,
            gravity: 6,
          });
        }
        d.mesh.position.y = d.startY - k * 0.55 + Math.sin(d.age * 42) * 0.04 * (1 - k);
        d.mesh.rotation.z = k * 0.25 * d.tiltDir;
        d.mesh.scale.setScalar(Math.max(0.05, 1 - k * 0.85));
      } else {
        d.mesh.position.y = d.startY - k * 0.28;
        d.mesh.rotation.z = k * 0.9 * d.tiltDir;
        d.mesh.scale.set(1 + k * 0.2, Math.max(0.05, 1 - k * 0.9), 1 + k * 0.2);
      }
      if (d.age >= d.life) {
        this.dispose(d.mesh);
        return false;
      }
      return true;
    });

    // Update projectiles (gun bolts & parabolic mortar shells)
    this.projectiles = this.projectiles.filter((pr) => {
      pr.age += fxDt;
      const k = Math.max(0, Math.min(1, pr.age / pr.life));
      if (pr.kind === 'mortar') {
        const px = pr.fromX + (pr.toX - pr.fromX) * k;
        const pz = pr.fromZ + (pr.toZ - pr.fromZ) * k;
        const py = pr.fromY + (pr.toY - pr.fromY) * k + Math.sin(k * Math.PI) * pr.arcHeight;
        pr.mesh.position.set(px, py, pz);
        pr.mesh.rotation.x += fxDt * 12;
        pr.mesh.rotation.z += fxDt * 9;
        pr.smokeTimer += fxDt;
        if (pr.smokeTimer >= (this.lowQuality ? 0.08 : 0.04)) {
          pr.smokeTimer = 0;
          this.vfx.spawn({
            x: px,
            y: py,
            z: pz,
            vx: (Math.random() - 0.5) * 0.25,
            vy: 0.35,
            vz: (Math.random() - 0.5) * 0.25,
            color: 0xd8d5c5,
            size: 0.55,
            life: 0.28,
            gravity: -0.4,
            drag: 1.5,
          });
        }
        if (pr.age >= pr.life) {
          this.#spawnMortarImpact(pr.toX, pr.toZ, pr.branch);
          this.dispose(pr.mesh);
          return false;
        }
      } else {
        pr.mesh.position.set(
          pr.fromX + (pr.toX - pr.fromX) * k,
          pr.fromY + (pr.toY - pr.fromY) * k,
          pr.fromZ + (pr.toZ - pr.fromZ) * k,
        );
        if (pr.age >= pr.life) {
          this.vfx.burst(pr.toX, pr.toY, pr.toZ, this.lowQuality ? 2 : pr.pierce ? 5 : 3, {
            color: pr.color,
            altColor: 0xffffff,
            speedMin: 1.2,
            speedMax: pr.pierce ? 3.2 : 2.2,
            upMin: 0.6,
            upMax: 2.0,
            sizeMin: 0.45,
            sizeMax: pr.pierce ? 0.9 : 0.7,
            lifeMin: 0.14,
            lifeMax: 0.26,
            gravity: 5,
          });
          this.dispose(pr.mesh);
          return false;
        }
      }
      return true;
    });

    // Update jagged lightning bolts
    this.bolts = this.bolts.filter((b) => {
      b.age += fxDt;
      b.jitterTimer += fxDt;
      if (b.jitterTimer >= 0.045) {
        b.jitterTimer = 0;
        b.rejitter();
      }
      b.setOpacity(Math.max(0, 1 - b.age / b.life));
      if (b.age >= b.life) {
        b.dispose();
        return false;
      }
      return true;
    });

    // Strike casts & converging charge particles
    const cids = new Set(game.casts.map((c) => c.id));
    for (const [id, g] of this.castMeshes) {
      if (!cids.has(id)) {
        this.dispose(g);
        this.castMeshes.delete(id);
      }
    }
    for (const c of game.casts) {
      if (!this.castMeshes.has(c.id)) this.castMeshes.set(c.id, this.chargeMesh(c));
      const ud = this.castMeshes.get(c.id).userData;
      const {
        from,
        to,
        core,
        ring,
        outerGuide,
        outerGuideMat,
        beamMat,
        innerFocus,
        focusRingMat,
        reticle,
        reticleMat,
        lampRing,
        lampRingMat,
      } = ud;
      const chargeP = Math.max(0, Math.min(1, c.age / CONFIG.strike.charge));
      const travel = Math.max(0, Math.min(1, (c.age - CONFIG.strike.charge) / CONFIG.strike.travel));
      core.position.lerpVectors(from, to, travel);
      core.scale.setScalar(c.age < CONFIG.strike.charge ? 0.65 + chargeP * 1.15 : 1.5 + travel * 0.4);
      ring.children[0].material.opacity = 0.14 + 0.1 * Math.sin(c.age * 16) + chargeP * 0.12;

      outerGuideMat.opacity = 0.1 + chargeP * 0.22;
      outerGuide.scale.set(0.75 + chargeP * 0.55, 1, 0.75 + chargeP * 0.55);
      beamMat.opacity = 0.48 + chargeP * 0.42;

      const focusScale = Math.max(0.14, 1 - chargeP * 0.84);
      innerFocus.scale.setScalar(focusScale);
      focusRingMat.opacity = (0.35 + chargeP * 0.55) * (1 - travel * 0.6);
      reticle.rotation.z += fxDt * (2.5 + chargeP * 6.5);
      reticle.scale.setScalar(1.15 - chargeP * 0.3);
      reticleMat.opacity = 0.35 + chargeP * 0.5;

      lampRing.quaternion.copy(this.camera.quaternion);
      lampRing.rotation.z += c.age * (3.5 + chargeP * 6);
      lampRing.scale.setScalar(Math.max(0.45, 1.35 - chargeP * 0.75));
      lampRingMat.opacity = 0.4 + chargeP * 0.5;

      if (c.age < CONFIG.strike.charge) {
        this.flash = Math.max(this.flash || 0, 0.2 + chargeP * 0.45);
        ud.chargeTimer += fxDt;
        if (ud.chargeTimer >= (this.lowQuality ? 0.09 : 0.045)) {
          ud.chargeTimer = 0;
          const a = Math.random() * Math.PI * 2;
          const r = CONFIG.strike.radius * (0.95 - chargeP * 0.25);
          this.vfx.spawn({
            x: c.x + Math.cos(a) * r,
            y: 0.65,
            z: c.z + Math.sin(a) * r,
            vx: -Math.cos(a) * 3.0,
            vy: 1.15,
            vz: -Math.sin(a) * 3.0,
            color: 0xffe49c,
            size: 0.72,
            life: 0.32,
            gravity: -1.0,
            drag: 0.5,
          });
          if (!this.lowQuality) {
            const la = Math.random() * Math.PI * 2;
            this.vfx.spawn({
              x: from.x + Math.cos(la) * 0.65,
              y: from.y + (Math.random() - 0.5) * 0.35,
              z: from.z + Math.sin(la) * 0.65,
              vx: -Math.cos(la) * 2.1,
              vy: (Math.random() - 0.5) * 0.8,
              vz: -Math.sin(la) * 2.1,
              color: 0xfff3c8,
              size: 0.55,
              life: 0.24,
              gravity: 0,
              drag: 0.4,
            });
          }
        }
      }
    }

    // Update sustained volumetric strike beams
    this.strikeBeams = this.strikeBeams.filter((sb) => {
      sb.update(fxDt, this.vfx, this.lowQuality);
      if (sb.age >= sb.life) {
        sb.dispose();
        return false;
      }
      return true;
    });

    for (const f of this.energy) {
      f.age += fxDt;
      const k = Math.max(0, Math.min(1, f.age / f.life));
      f.mesh.visible = f.age >= 0;
      f.mesh.position.lerpVectors(f.from, f.to, k);
      f.mesh.position.y += Math.sin(k * Math.PI) * (0.7 + f.seed * 0.15);
      f.mesh.scale.setScalar(1 - k * 0.6);
    }
    this.energy = this.energy.filter((f) => {
      if (f.age > f.life) {
        this.dispose(f.mesh);
        return false;
      }
      return true;
    });

    this.renderer.toneMappingExposure = 1.24 + (game.od > 0 ? 0.1 : 0);
    for (const p of this.currentMap.pads) {
      const halo = this.padHalos.get(p.id);
      if (!halo) continue;
      const empty = !game.towers.some((t) => t.pad === p.id);
      if (empty && this.highlightPads.has(p.id)) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 5.5);
        halo.visible = true;
        halo.scale.setScalar(1.15 + pulse * 0.18);
        halo.children[0].material.color.setHex(0xffe985);
        halo.children[0].material.opacity = 0.34 + pulse * 0.24;
      } else {
        halo.visible = empty && game.phase === 'build';
        halo.scale.setScalar(1);
        halo.children[0].material.color.setHex(p.kind === 'islet' ? 0xffdf7a : 0xeed694);
        halo.children[0].material.opacity = 0.2;
      }
    }

    // Controllable keeper character sync
    if (this.keeperMesh && game.keeper) {
      const k = game.keeper;
      const km = this.keeperMesh;
      const ud = km.userData;
      const hiddenInTower = k.inLighthouse || k.dead;
      km.visible = !hiddenInTower;
      if (!hiddenInTower) {
        if (ud.useGlb) {
          km.position.set(k.x, 0.44, k.z);
          ud.body.rotation.set(0, k.facing, 0);
          const targetLoc = k.moving ? 'run' : 'idle';
          ud.desiredLocomotion = targetLoc;
          if (!ud.attackPlaying && targetLoc !== ud.activeLocomotion && ud.actions) {
            const from = ud.actions[ud.activeLocomotion];
            const to = ud.actions[targetLoc];
            if (to) {
              to.reset().setEffectiveWeight(1).play();
              if (from && from !== to) from.crossFadeTo(to, 0.12, false);
              ud.activeLocomotion = targetLoc;
            }
          }
          if (this.keeperMixer) {
            this.keeperMixer.update(game.paused ? 0 : realDt);
          }
          const flashRatio = k.hitFlash > 0 ? Math.min(1, k.hitFlash / 0.28) : 0;
          for (const m of ud.glbMaterials) {
            if (flashRatio > 0) {
              m.emissive.setHex(0xff3b30);
              m.emissiveIntensity = 0.65 * flashRatio;
            } else if (m.emissiveIntensity !== 0) {
              m.emissiveIntensity = 0;
            }
          }
        } else {
          const walkBob = k.moving ? Math.abs(Math.sin(time * 14)) * 0.08 : 0;
          km.position.set(k.x, 0.44 + walkBob, k.z);
          ud.body.rotation.y = k.facing;
          ud.body.rotation.z = k.moving ? Math.sin(time * 14) * 0.08 : 0;
          if (k.swingAnim > 0) {
            const swingP = 1 - k.swingAnim / 0.24;
            ud.arm.rotation.y = Math.sin(swingP * Math.PI) * 1.6 - 0.5;
            ud.arm.rotation.x = -Math.sin(swingP * Math.PI) * 0.85;
          } else {
            ud.arm.rotation.set(0, 0, 0);
          }
        }
        ud.hpGroup.quaternion.copy(this.camera.quaternion);
        const ratio = Math.max(0, Math.min(1, k.hp / k.maxHp));
        ud.hpBar.scale.x = Math.max(0.01, ratio);
        ud.hpBar.position.x = -0.36 * (1 - ratio);
        if (k.hp <= 15) {
          ud.hpMat.color.setHex(Math.sin(time * 16) > 0 ? 0xff4f45 : 0xffb3a7);
        } else {
          ud.hpMat.color.setHex(0x9be392);
        }
      }
      if (this.shelterRing) {
        const healing = k.inLighthouse && !k.dead && k.hp < k.maxHp;
        const beckon = !k.inLighthouse && !k.dead && k.hp <= 15;
        this.shelterRing.visible = healing || beckon;
        if (healing || beckon) {
          const speed = beckon ? 8 : 4;
          const amp = beckon ? 0.14 : 0.07;
          this.shelterRing.scale.setScalar((beckon ? 1.04 : 0.95) + Math.sin(time * speed) * amp);
        }
      }
    }

    for (const f of this.fx) {
      f.age += fxDt;
      if (f.expand) f.mesh.scale.setScalar(0.6 + (f.age / f.life) * 0.8);
      const k = Math.max(0, 1 - f.age / f.life);
      f.mesh.traverse((m) => {
        if (m.material) {
          m.material.transparent = true;
          m.material.opacity = k * 0.7;
        }
      });
    }
    this.fx = this.fx.filter((f) => {
      if (f.age >= f.life) {
        this.dispose(f.mesh);
        return false;
      }
      return true;
    });

    this.vfx.update(fxDt);

    this.flash = Math.max(0, (this.flash || 0) - fxDt);
    this.shake = Math.max(0, (this.shake || 0) - fxDt);
    this.lighthouse.rotation.z = this.shake ? Math.sin(time * 60) * 0.012 : 0;
    const flashK = Math.min(1, this.flash || 0);
    const baseEmissive = game.phase === 'won' ? 3 : game.beam ? 1.8 : night ? 1.35 : 0.2;
    const baseIntensity = game.phase === 'won' ? 14 : game.beam ? 2.4 : night ? 1.8 : 0;
    this.lamp.material.emissiveIntensity = Math.max(baseEmissive, 3.2 * flashK);
    this.lampLight.intensity = Math.max(baseIntensity, 13 * flashK);
    this.beamCircle.visible = game.beam;

    // Rotating volumetric lighthouse searchlight beam (active during victory, beam toggle, or night waves)
    const showBeam = game.phase === 'won' || game.beam || night;
    this.victoryBeam.visible = showBeam;
    if (showBeam) {
      const beamSpeed = game.phase === 'won' ? 0.25 : game.beam ? 0.42 : 0.28;
      this.beamAngle += realDt * beamSpeed;
      this.victoryBeam.rotation.y = this.beamAngle;
      this.victoryBeam.material.opacity = game.phase === 'won' ? 0.14 : game.beam ? 0.11 : 0.065;
    }

    this.renderer.render(this.scene, this.camera);
  }
}
