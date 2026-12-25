export const POWERS = ['missile', 'smoke', 'mine', 'stealth', 'xray'] as const;
export type Power = typeof POWERS[number];
export const POWER_INFO: Record<Power, { name: string; color: string; rgb: [number, number, number]; model: string; gives: number; max: number }> = {
  missile: { name: 'Rockets', color: '#ff7a4d', rgb: [1, .32, .14], model: 'rocket', gives: 2, max: 4 },
  smoke: { name: 'Smoke trail', color: '#d9d4c4', rgb: [.8, .78, .7], model: 'pu_smoke', gives: 1, max: 2 },
  mine: { name: 'Sky mines', color: '#f2c14b', rgb: [1, .68, .16], model: 'mine', gives: 1, max: 2 },
  stealth: { name: 'Stealth', color: '#9db7ff', rgb: [.38, .52, 1], model: 'pu_stealth', gives: 1, max: 2 },
  xray: { name: 'X-ray', color: '#5fe3cf', rgb: [.16, .9, .74], model: 'pu_xray', gives: 1, max: 2 },
};
