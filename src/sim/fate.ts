// How a plane dies. Pure: what was damaged, what struck last and how high it was decide what the wreck does.
import { clamp } from '../util';
import type { Part, Parts } from './damage';
import type { GunKind } from '../planes/guns';
/** burst: blown apart. torch: burning dive. wing / tail: it comes off. ammo: rounds cook off, then it bursts. pilot: nobody is flying. crash: it flew into the ground. */
export const FATES = ['burst', 'torch', 'wing', 'tail', 'ammo', 'pilot', 'crash'] as const;
export type Fate = typeof FATES[number];
export interface Blow { how: string; gun?: GunKind; part?: Part; parts: Parts; /** metres above the ground */ agl: number; /** this plane's previous victims' fate, so the same thing is not seen twice running */ last?: Fate }
export interface Plan { fate: Fate; /** how fiercely it burns, 0..1 */ fire: number; /** wings that tear off: left, right */ off: [boolean, boolean]; /** seconds until the fuel goes up in the air, Infinity = it reaches the ground first */ boomAt: number; /** -1 left, 1 right: the way it rolls */ dir: -1 | 1 }
export const FATE_TEXT: Record<Fate, string> = { burst: 'blown apart', torch: 'going down in flames', wing: 'lost a wing', tail: 'lost the tail', ammo: 'burning, ammunition going off', pilot: 'spinning down, pilot hit', crash: 'hit the ground' };
export function scores(b: Blow): Record<Fate, number> {
  const p = b.parts, blast = b.how === 'rocket' || b.how === 'mine', shell = b.gun === 'cannon' ? .95 : b.gun === 'auto' ? .3 : b.gun === 'heavy' ? .12 : 0, hit = (k: Part, v: number) => b.part === k ? v : 0, small = b.how === 'turret' || b.gun === 'light' || b.gun === 'quad' || b.gun === 'mixed';
  return {
    burst: .1 + (blast ? 1.25 : 0) + shell, torch: (1 - p.engine) * 1.1 + hit('engine', .45), wing: (1 - Math.min(p.wingL, p.wingR)) * 1.05 + hit('wingL', .45) + hit('wingR', .45) + (b.how === 'ram' ? 1.2 : 0),
    tail: (1 - p.tail) * 1.05 + hit('tail', .4) + (b.how === 'mine' ? .4 : 0), ammo: (1 - p.guns) * .75 + hit('guns', .3), pilot: .28 + (small ? .22 : 0), crash: 0 };
}
export function decide(b: Blow, r: () => number): Plan {
  const p = b.parts, dir = p.wingL === p.wingR ? (r() < .5 ? -1 : 1) : p.wingL < p.wingR ? -1 : 1; let fate: Fate = 'crash';
  if (b.how !== 'ground') { let top = -1; const s = scores(b); for (const k of FATES) { if (k === 'crash') continue; const v = s[k] * (.6 + .8 * r()) * (k === b.last ? .5 : 1); if (v > top) { top = v; fate = k; } } }
  const sick = clamp((.55 - p.engine) / .45, 0, 1), fire = fate === 'torch' ? 1 : fate === 'burst' || fate === 'ammo' ? .8 : fate === 'pilot' ? sick * .5 : sick;
  const off: [boolean, boolean] = [p.wingL < .1 && fate !== 'pilot', p.wingR < .1 && fate !== 'pilot']; if (fate === 'wing') off[dir < 0 ? 0 : 1] = true; if (fate === 'pilot' || fate === 'torch') { off[0] = off[1] = false; }
  // up high there is time for the tank to go before the ground does; down low there never is
  const high = clamp((b.agl - 150) / 650, 0, 1), odds = fate === 'torch' ? .35 + .5 * high : fate === 'wing' || fate === 'tail' ? fire * .5 * high + .15 * high : fate === 'pilot' ? .1 * high : 0;
  const boomAt = fate === 'burst' ? 0 : fate === 'ammo' ? .9 + r() * .7 : b.agl > 150 && r() < odds ? 2 + r() * (2 + 3 * high) : Infinity;
  return { fate, fire, off, boomAt, dir };
}
