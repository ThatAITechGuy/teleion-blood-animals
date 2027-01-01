# Teleion Blood Animals

Twelve furred animals that walk, trot and gallop over rough ground in your browser. Each one moves its feet the way its own kind does, and a standing foot never slides.

**[Walk one now](https://thataitechguy.github.io/teleion-blood-animals/)**

![A lynx walking and running](images/lynx.jpg)

![Cheetah, wolf, fox, hare, squirrel, otter, dog, cat and capybara on uneven ground](images/animals.jpg)

Fox, shepherd dog, cat, brown bear, squirrel, otter, capybara, and new here: **wolf, hare, cheetah, polar bear and lynx**. Switch between fur, skin, muscle and bone.

## Use it

```js
import { loadWalker, SPECIES } from './walker.mjs';
const core = await loadWalker(await fetch('assets/animals.wasm'));
const fox = core.animal(profiles.fox, SPECIES.fox);   // profiles: engine/config/profiles.json
fox.ground(heights, 257, 48);                         // your own terrain, 257 x 257 heights over 48 metres
const now = fox.tick(1.5, 0.2, 1 / 60);               // metres a second, turn, seconds
// now.matrices (29 bones), now.paws, now.contacts, now.gait
```

`index.html` shows how to put fur on it. The motion is one 163 KB WebAssembly file with no imports, written in [Blood](https://github.com/anomalyco/blood).

## What we changed

The walker comes from [Bones](https://github.com/spacemandev-git/bones-games-engine), an MIT-licensed game engine. It gives every four-legged animal the same three gaits and its own simple body. This fork adds:

- **Your own skeleton.** The walker takes measured joints instead of building its own (`blood/anim/fitted.blood`).
- **Footfalls by kind.** Diagonal trot, transverse and rotary gallop, half-bound, bound, pace, and animals that only ever walk. Dogs, foxes and wolves change gallop as they speed up.
- **Posture.** Stride length, foot roll and folding per species. With the original settings, hips dropped by up to 13%; now by about 6% at most, and usually 1 to 4%.
- **Real bodies.** The muscle, skin and fur come from [Fieldwork](https://github.com/ThatAITechGuy/fieldwork-quadrupeds) (`engine/`), now moved by the walker (`engine/src/follow.mjs`).

## Measured

`npm test` runs every species at four speeds over uneven ground. A standing foot moves less than 0.01 mm between steps of the simulation and stays within 0.1 mm of the ground. At top speed a leg sometimes can't quite reach: the drawn paw was then up to 3.9% of shoulder height away from its foothold, measured on the first seven species.

## What is known and what is our estimate

- Horses are the textbook case of the transverse gallop and cheetahs of the rotary gallop. Canids mostly use transverse at slow speed and rotary at high speed ([Biancardi and Minetti, 2012](https://doi.org/10.1242/jeb.073031)).
- Fast elephants keep a walking footfall ([Hutchinson and others, 2003](https://spot.colorado.edu/~kram/elephants.pdf)). That is the "only walks" setting. There is no elephant body yet.
- **Our estimates:** the gallops of the domestic cat, lynx, bears and capybara, the bounds of the squirrel and otter, the pace setting, the speeds at which gaits change, and the proportions of the five new species. Please send corrections.

## Make another animal

Describe it as changes to a relative in `engine/tools/species.py`, then, from `engine/`:

    python -m tools.species && python -m tools.envelope wolf && python -m tools.structure

It needs numpy, scipy, scikit-image and fast-simplification. To rebuild the motion: `cd blood && blood build animals --opt 3 --emit cdylib --target wasm32-unknown-unknown -o ../assets/animals.wasm` with Blood 0.0.28.

## Licences

Our code is MIT. Bones is MIT, (c) 2026 spacemandev (`LICENSE.bones`). Notices for the other parts are in `engine/vendor`. Ground and woodland textures are CC0 from Poly Haven.
