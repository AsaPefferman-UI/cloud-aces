import type { TimeOfDay } from '../gfx/engine';
export const TIMES: Record<string, TimeOfDay> = {
  golden: { name: 'Golden hour', elev: 0.2, azim: 0.9, mie: 6e-6, sunE: 22, haze: 3.2e-5, exposure: 0.341, sky: 'towers', ambient: 1.15 },
  noon: { name: 'High noon', elev: 0.95, azim: 2.2, mie: 3e-6, sunE: 20, haze: 1.9e-5, exposure: 0.241, sky: 'fair', ambient: 1.2 },
  dawn: { name: 'Dawn patrol', elev: 0.09, azim: -1.3, mie: 7e-6, sunE: 24, haze: 4.5e-5, exposure: 0.511, sky: 'towers', ambient: 1.3 },
  storm: { name: 'Storm front', elev: 0.42, azim: 3.6, mie: 9e-6, sunE: 17, haze: 5e-5, exposure: 0.284, sky: 'storm', ambient: 1.0 },
};
