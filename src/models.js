import * as T from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

export const PIRATE_KIT_MODELS = Object.freeze([
  'tower-base-door', 'tower-middle-windows', 'tower-watch', 'tower-roof',
  'tower-base', 'tower-middle', 'tower-top', 'tower-complete-small', 'tower-complete-large',
  'castle-gate', 'castle-wall', 'castle-door',
  'cannon', 'cannon-mobile', 'cannon-ball',
  'mast', 'mast-ropes',
  'structure', 'structure-roof', 'structure-fence',
  'structure-platform', 'structure-platform-small',
  'structure-platform-dock', 'structure-platform-dock-small', 'platform', 'platform-planks',
  'palm-straight', 'palm-bend', 'palm-detailed-straight', 'palm-detailed-bend',
  'patch-sand', 'patch-grass',
  'rocks-a', 'rocks-b', 'rocks-c',
  'rocks-sand-a', 'rocks-sand-b', 'rocks-sand-c',
  'grass', 'grass-patch', 'grass-plant',
  'barrel', 'crate', 'crate-bottles', 'chest', 'bottle-large',
  'flag-high', 'flag-pennant', 'flag-high-pennant',
  'flag-pirate', 'flag-pirate-high', 'flag-pirate-pennant',
  'boat-row-small', 'boat-row-large',
  'ship-small', 'ship-medium', 'ship-large',
  'ship-wreck', 'ship-ghost', 'ship-pirate-large', 'ship-pirate-medium', 'ship-pirate-small',
]);

/**
 * Loads CC0 Kenney Pirate Kit GLB models and caches template scenes.
 * Cloned instances share geometry/textures by default so World.dispose never frees cached GPU assets.
 */
export class PirateKitLoader {
  constructor(basePath = './assets/pirate-kit/') {
    this.basePath = basePath;
    this.loader = new GLTFLoader();
    this.templates = new Map();
    this.failed = [];
    this.readyVersion = 0;
    this.ready = null;
  }

  get loadedCount() {
    return this.templates.size;
  }

  has(name) {
    return this.templates.has(name);
  }

  loadAll(names = PIRATE_KIT_MODELS) {
    if (this.ready) return this.ready;
    this.ready = Promise.allSettled(
      names.map((name) =>
        this.loader.loadAsync(`${this.basePath}${name}.glb`).then((gltf) => {
          const root = gltf.scene;
          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
              obj.userData.sharedAsset = true;
              obj.userData.sharedGeo = true;
              if (obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                for (const m of mats) {
                  m.roughness = Math.max(0.65, m.roughness ?? 0.85);
                  m.metalness = Math.min(0.25, m.metalness ?? 0.08);
                  m.userData.sharedAsset = true;
                }
              }
            }
          });
          this.templates.set(name, root);
        }),
      ),
    ).then((results) => {
      this.failed = [];
      results.forEach((res, idx) => {
        if (res.status === 'rejected') {
          this.failed.push({ name: names[idx], reason: String(res.reason) });
        }
      });
      this.readyVersion++;
      return this;
    });
    return this.ready;
  }

  clone(name, opts = {}) {
    const tpl = this.templates.get(name);
    if (!tpl) return null;
    const {
      scale = 1,
      scaleX = null,
      scaleY = null,
      scaleZ = null,
      rotX = 0,
      rotY = 0,
      rotZ = 0,
      x = 0,
      y = 0,
      z = 0,
      tint = null,
      emissive = null,
      emissiveIntensity = 0,
      castShadow = true,
      receiveShadow = true,
    } = opts;
    const instance = tpl.clone(true);
    instance.position.set(x, y, z);
    instance.rotation.set(rotX, rotY, rotZ);
    instance.scale.set(scaleX ?? scale, scaleY ?? scale, scaleZ ?? scale);
    instance.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = castShadow;
      obj.receiveShadow = receiveShadow;
      obj.userData.sharedGeo = true;
      if (tint !== null || emissive !== null) {
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => this.#tintMaterial(m, tint, emissive, emissiveIntensity));
        } else if (obj.material) {
          obj.material = this.#tintMaterial(obj.material, tint, emissive, emissiveIntensity);
        }
      } else {
        obj.userData.sharedAsset = true;
      }
    });
    return instance;
  }

  #tintMaterial(mat, tint, emissive, emissiveIntensity) {
    const cloned = mat.clone();
    cloned.userData.ownedMat = true;
    cloned.userData.sharedAsset = false;
    if (tint !== null) {
      cloned.color.lerp(new T.Color(tint), 0.48);
    }
    if (emissive !== null) {
      cloned.emissive = new T.Color(emissive);
      cloned.emissiveIntensity = emissiveIntensity;
    }
    return cloned;
  }
}
