export type GunKind = 'light' | 'quad' | 'mixed' | 'heavy' | 'cannon' | 'auto' | 'turret' | 'rockets';
/** rof is shots a second over all barrels, heat is added per shot (1 = overheated), cool is lost per second, reach is metres. */
export interface Gun { kind: GunKind; name: string; rof: number; dmg: number; heat: number; cool: number; vel: number; reach: number; spread: number; wide: number; burst: number; every: number; tracer: [number, number]; muzzle: [number, number, number][]; mag?: number; reload?: number; /** camera kick per shot, 1 = 37 mm cannon */ kick: number; /** muzzle smoke, 1 = 37 mm cannon */ puff: number }
type V = [number, number, number][];
export const GUNS = {
  light: (muzzle: V): Gun => ({ kind: 'light', name: 'Twin light guns', rof: 26, dmg: 4.8, heat: .0058, cool: .4, vel: 640, reach: 700, spread: .005, wide: 0, burst: 0, every: 2, tracer: [.07, 4.5], muzzle, kick: 0.05, puff: 0.16 }),
  quad: (muzzle: V): Gun => ({ kind: 'quad', name: 'Four guns, overheat fast', rof: 36, dmg: 3.8, heat: .0155, cool: .36, vel: 660, reach: 740, spread: .0062, wide: 0, burst: 0, every: 3, tracer: [.08, 5.5], muzzle, kick: 0.07, puff: 0.2 }),
  mixed: (muzzle: V): Gun => ({ kind: 'mixed', name: 'Two machine guns', rof: 19, dmg: 6, heat: .0115, cool: .34, vel: 660, reach: 760, spread: .0042, wide: 0, burst: 0, every: 2, tracer: [.085, 5.5], muzzle, kick: 0.1, puff: 0.24 }),
  heavy: (muzzle: V): Gun => ({ kind: 'heavy', name: 'Heavy gun, slow and hard', rof: 5, dmg: 30, heat: .042, cool: .3, vel: 760, reach: 1000, spread: .0018, wide: .3, burst: 0, every: 1, tracer: [.14, 8], muzzle, kick: 0.3, puff: 0.36 }),
  cannon: (muzzle: V): Gun => ({ kind: 'cannon', name: '37 mm cannon, one big shell', rof: .9, dmg: 108, heat: .13, cool: .16, vel: 500, reach: 900, spread: .0012, wide: .9, burst: .42, every: 1, tracer: [.3, 7], muzzle, kick: 1, puff: 1 }),
  auto: (muzzle: V): Gun => ({ kind: 'auto', name: 'Two 20 mm cannons', rof: 5, dmg: 30, heat: .055, cool: .28, vel: 560, reach: 800, spread: .0034, wide: .5, burst: .2, every: 1, tracer: [.18, 6.5], muzzle, kick: 0.48, puff: 0.4 }),
  rockets: (muzzle: V): Gun => ({ kind: 'rockets', name: 'Slow-loading rockets, rear gunner', rof: 1.4, dmg: 0, heat: 0, cool: 1, vel: 150, reach: 700, spread: 0, wide: 0, burst: 0, every: 1, tracer: [0, 0], muzzle, kick: 0.4, puff: 0.8, mag: 2, reload: 16 }),
  turret: (muzzle: V): Gun => ({ kind: 'turret', name: 'Rear gunner', rof: 13, dmg: 1.2, heat: 0, cool: 1, vel: 640, reach: 340, spread: .017, wide: 0, burst: 0, every: 2, tracer: [.07, 4.5], muzzle, kick: 0.02, puff: 0.16 }),
};
