import { GUNS, type Gun } from './guns';
export type PlaneId = 'camel' | 'se5a' | 'spad' | 'dr1' | 'albatros' | 'd7' | 'bristol';
export type Side = 0 | 1;
export interface Spec { id: PlaneId; name: string; side: Side; blurb: string; vmax: number; vs: number; tw: number; g: number; roll: number; pitch: number; hull: number; armor: number; gun: Gun; turret?: Gun; prop: number; propZ: number; /** top wingtip: half span and height */ tip: [number, number] }
// speeds in m/s, scaled about 1.4x above history so fights stay brisk
export const ROSTER: Record<PlaneId, Spec> = {
  camel: { id: 'camel', name: 'Sopwith Camel', side: 0, blurb: 'Vicious turner. Lives and dies in the knife fight.', vmax: 74, vs: 22, tw: .56, g: 6.4, roll: 2.7, pitch: 1.35, hull: 95, armor: 95, gun: GUNS.quad([[-.13, .72, -1.4], [.62, 1.27, -1.48], [.13, .72, -1.4], [-.62, 1.27, -1.48]]), prop: 1.3, propZ: -1.68, tip: [4.2, .98] },
  se5a: { id: 'se5a', name: 'S.E.5a', side: 0, blurb: 'Fast, steady gun platform. Forgiving to fly.', vmax: 84, vs: 25, tw: .55, g: 5.4, roll: 2.2, pitch: 1.1, hull: 110, armor: 105, gun: GUNS.mixed([[-.12, .5, -1.55], [0, 1.3, -1.47]]), prop: 1.22, propZ: -2, tip: [4, 1.3] },
  spad: { id: 'spad', name: 'SPAD XII', side: 0, blurb: 'Dives like a stone. One cannon shell can end a fight.', vmax: 90, vs: 27, tw: .6, g: 5.0, roll: 2.3, pitch: 1.02, hull: 115, armor: 120, gun: GUNS.cannon([[0, 0, -2.35]]), prop: 1.25, propZ: -2, tip: [4, .92] },
  bristol: { id: 'bristol', name: 'Bristol Fighter', side: 0, blurb: 'Big two-seater. Your gunner covers the tail.', vmax: 80, vs: 25, tw: .53, g: 4.8, roll: 1.8, pitch: .96, hull: 125, armor: 115, gun: GUNS.rockets([[-2, -.62, -.9], [2, -.62, -.9]]), turret: GUNS.turret([[-.075, 0, 1.23], [.075, 0, 1.23]]), prop: 1.4, propZ: -2, tip: [4.9, 1.3] },
  dr1: { id: 'dr1', name: 'Fokker Dr.I', side: 1, blurb: 'Three wings, wild climb, turns on a coin.', vmax: 71, vs: 20, tw: .62, g: 6.6, roll: 2.6, pitch: 1.42, hull: 90, armor: 95, gun: GUNS.light([[-.12, .55, -1.3], [.12, .55, -1.3]]), prop: 1.31, propZ: -1.48, tip: [3.55, 1.18] },
  albatros: { id: 'albatros', name: 'Albatros D.V', side: 1, blurb: 'Sleek plywood shark that hits hard from far away.', vmax: 80, vs: 24, tw: .54, g: 5.5, roll: 2.15, pitch: 1.12, hull: 105, armor: 105, gun: GUNS.heavy([[-.175, .52, -1.75]]), prop: 1.4, propZ: -2.2, tip: [4.45, .93] },
  d7: { id: 'd7', name: 'Fokker D.VII', side: 1, blurb: 'The best all-rounder. Hangs on its propeller.', vmax: 82, vs: 23, tw: .6, g: 5.8, roll: 2.35, pitch: 1.18, hull: 110, armor: 110, gun: GUNS.auto([[-1.55, -.18, -1.36], [1.55, -.18, -1.36]]), prop: 1.37, propZ: -1.95, tip: [4.4, 1] },
};
export const PILOTS: string[][] = [
  ['Hartley', 'Penrose', 'Moreau', 'Whitlock', 'Duval', 'Ashdown', 'Keane', 'Laurent', 'Fairburn', 'Mercier'],
  ['Brandt', 'Keller', 'Voss-Hagen', 'Lindner', 'Adler', 'Reuter', 'Falk', 'Steiner', 'Kranz', 'Hollweg']];
