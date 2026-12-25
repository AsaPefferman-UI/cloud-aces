# Cloud Aces

A third-person WW1 dogfighting game that runs in the browser, somewhere between Crimson Skies and War Thunder. You and five AI wingmen fight six others in and around volumetric clouds.

![An S.E.5a flying toward a cloud with a tunnel through it](showcase/cover.webp)

**[Play it](https://asapefferman.com/cloud-aces/)** · [Read how it was made](https://asapefferman.com/notes/cloud-aces.html)

You need a computer with a mouse or gamepad, and a browser with WebGPU, such as a current Chrome or Edge. The first load downloads about 60 MB. If it runs slowly, set Graphics to Medium in the menu.

## Run it locally

```
npm install
npm run dev      # http://localhost:5191
npm test
npm run build
```

`npm run build -- --base ./` makes a copy that works from any folder of a website.

## How it's put together

- `src/gfx`, `src/world`: the WebGPU renderer, clouds, sky and terrain. Clouds are built from overlapping ellipsoids, eroded with 3D noise, and lit through a cached light volume.
- `src/sim`, `src/planes`: flight, damage, AI pilots, guns and the seven aircraft.
- `src/audio`: engine and impact sounds are synthesized; the guns are recordings.
- `blender`: Python scripts that model, paint and bake every plane and prop.

[NOTES.md](NOTES.md) has the details.

## Credits

- [Cloud Lab](https://github.com/lovisdotio/cloud-lab) by [Lovis Odin](https://github.com/lovisdotio) was the reference for the clouds. The renderer here is separate code.
- Gun recordings are CC0. Sources are in [CREDITS.md](public/sounds/CREDITS.md).
- Built with [three.js](https://threejs.org/) and [Claude Code](https://claude.com/claude-code).
