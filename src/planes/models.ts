import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ROSTER, type PlaneId } from './roster';
import { makeKit, type Kit } from './breakup';
const KEYS = ['body', 'prop', 'aileron_L', 'aileron_R', 'aileron_L2', 'aileron_R2', 'elevator', 'rudder', 'torso', 'head', 'turret', 'tguns'] as const;
export interface PlaneVisual { root: THREE.Group; hi: THREE.Object3D; lo: THREE.Mesh; parts: Record<string, THREE.Object3D>; mats: THREE.MeshStandardMaterial[]; setGhost(a: number): void }
/** One dropped download out of about 30 should not stop the game: try each file up to four times. */
const retry = async <T>(get: () => Promise<T>, left = 3): Promise<T> => { try { return await get(); } catch (e) { if (!left) throw e; await new Promise(r => setTimeout(r, 700 * (4 - left))); return retry(get, left - 1); } };
export class Models {
  private planes = new Map<string, { hi: THREE.Object3D; lo: THREE.Mesh }>(); private props = new Map<string, THREE.Mesh>(); private kits = new Map<string, Kit>();
  async load(progress: (f: number) => void) {
    const L = new GLTFLoader(), ids = Object.keys(ROSTER) as PlaneId[]; let n = 0; const total = ids.length * 2 + 3;
    const get = async (f: string) => { const g = await retry(() => L.loadAsync(`models/${f}.glb`)); progress(++n / total); g.scene.updateMatrixWorld(true); g.scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { const t = m.material as THREE.MeshStandardMaterial; for (const x of [t.map, t.normalMap, t.roughnessMap]) if (x) x.anisotropy = 8; } }); return g.scene; };
    await Promise.all([...ids.map(async id => { const [hi, lo] = await Promise.all([get(id), get(id + '_lod')]), nm = await retry(() => new THREE.TextureLoader().loadAsync(`models/${id}_n.webp`)); nm.flipY = false; nm.wrapS = nm.wrapT = THREE.RepeatWrapping; nm.anisotropy = 8; hi.traverse(o => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m) { m.normalMap = nm; m.normalScale.set(1.6, 1.6); m.needsUpdate = true; } }); hi.traverse(o => { o.castShadow = o.receiveShadow = true; }); let mesh!: THREE.Mesh; lo.traverse(o => { if ((o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; }); this.planes.set(id, { hi, lo: mesh }); this.kits.set(id, makeKit(hi, mesh, ROSTER[id].tip[0])); }),
      ...['pickups', 'scenery', 'trees'].map(async f => { const s = await get(f); s.traverse(o => { if ((o as THREE.Mesh).isMesh) this.props.set(o.name.replace(/[._]?\d{3}$/, ''), o as THREE.Mesh); }); })]);
  }
  prop(name: string) { const m = this.props.get(name); if (!m) throw new Error('missing model ' + name + ' in ' + [...this.props.keys()]); return m; }
  /** the pieces this plane breaks into */
  kit(id: PlaneId) { return this.kits.get(id)!; }
  plane(id: PlaneId): PlaneVisual {
    const src = this.planes.get(id)!, root = new THREE.Group(), hi = src.hi.clone(true), lo = src.lo.clone(), parts: Record<string, THREE.Object3D> = {}, mats: THREE.MeshStandardMaterial[] = []; let mat: THREE.MeshStandardMaterial | null = null;
    hi.traverse(o => { for (const k of KEYS) if (o.name === k) { parts[k] = o; o.userData = { rest: o.quaternion.clone() }; if (k === 'turret' || k === 'tguns' || k === 'head') o.rotation.order = 'YXZ'; } if ((o as THREE.Mesh).isMesh) { mat ??= ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).clone(); (o as THREE.Mesh).material = mat; } });
    lo.material = (lo.material as THREE.MeshStandardMaterial).clone(); mats.push(mat!, lo.material as THREE.MeshStandardMaterial); lo.position.set(0, 0, 0); lo.visible = false; root.add(hi, lo); let cur = 1;
    return { root, hi, lo, parts, mats, setGhost(a) { if (Math.abs(a - cur) < .01) return; const flip = (a < 1) !== (cur < 1); cur = a; for (const m of mats) { m.opacity = a; m.alphaHash = a < 1; if (flip) m.needsUpdate = true; } } };
  }
}
