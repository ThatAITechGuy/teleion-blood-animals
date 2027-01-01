/** node --test tests/*.test.mjs   Every species walks, trots and gallops over rough ground. No graphics needed. */
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { loadWalker, SPECIES } from '../walker.mjs';
const at = (f) => new URL('../' + f, import.meta.url), core = await loadWalker(fs.readFileSync(at('assets/animals.wasm'))), profiles = JSON.parse(fs.readFileSync(at('engine/config/profiles.json')));
const N = 129, W = 40, H = Float32Array.from({ length: N * N }, (_, k) => { const x = ((k % N) / (N - 1) - 0.5) * W, z = (Math.floor(k / N) / (N - 1) - 0.5) * W; return 0.1 * Math.sin(x * 0.9) * Math.cos(z * 0.7); });
const clampAt = (q) => Math.min(N - 1.001, Math.max(0, (q / W + 0.5) * (N - 1))), ground = (x, z) => { const u = clampAt(x), v = clampAt(z), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * N + i; return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + N] * (1 - a) + H[k + N + 1] * a) * b; };
function run(name, froude, seconds = 5) { const s = SPECIES[name], a = core.animal(profiles[name], s), frames = []; a.ground(H, N, W); a.place(0, 4); for (let f = 0; f < seconds * 120; f++) { const o = a.tick(Math.sqrt(froude * 9.81 * s.shoulder * 0.9), 0.35, 1 / 120); frames.push({ ...o, matrices: o.matrices.slice() }); } a.free(); return frames; }
/** When each foot lands, as a share of the stride, counted from the left hind foot. */
function order(frames) { const land = [[], [], [], []]; frames.forEach((o, t) => { if (t > frames.length / 2) for (let i = 0; i < 4; i++) if ((o.landed >> i) & 1) land[i].push(t); }); const h = land[2], T = (h.at(-1) - h[0]) / (h.length - 1); return land.map((l) => { const before = h.filter((t) => t <= l.at(-1)).at(-1); return (((l.at(-1) - before) / T) % 1 + 1) % 1; }); }
const near = (a, b, e = 0.1) => Math.abs(((a - b + 1.5) % 1) - 0.5) < e;
for (const name of Object.keys(SPECIES)) test(`${name}: standing feet stay put and on the ground at every speed`, () => {
  for (const froude of [0.12, 1, 4, 8]) { const F = run(name, froude); F.forEach((o, t) => { assert.ok(o.matrices.every(Number.isFinite)); for (let i = 0; i < 4; i++) if ((o.contacts >> i) & 1) { const p = o.paws[i], q = F[t - 1]; assert.ok(Math.abs(p[1] - ground(p[0], p[2])) < 1e-4, 'on the ground'); if (q && (q.contacts >> i) & 1 && !((o.landed >> i) & 1)) assert.ok(Math.hypot(p[0] - q.paws[i][0], p[2] - q.paws[i][2]) < 1e-5, 'no slide'); } }); }
});
test('each kind of animal lands its feet in its own order', () => {
  let [fl, fr] = order(run('dog', 1)); assert.ok(near(fl, 0.5) && near(fr, 0), 'a dog trots on diagonal pairs');
  [fl, fr] = order(run('dog', 3.6)); assert.ok(fl < fr, 'slow gallop: front feet follow the order of the hind feet'); [fl, fr] = order(run('dog', 9)); assert.ok(fr < fl, 'fast gallop: the opposite order');
  [fl, fr] = order(run('cheetah', 6)); assert.ok(fr < fl, 'a cheetah uses the rotary gallop'); const hare = order(run('hare', 3)); assert.ok(near(hare[3], 0, 0.08) && near(hare[0], 0.46, 0.12), 'a hare lands both hind feet together');
});
test('a walk-only animal never trots', () => { const a = core.animal(profiles.bear, { kind: 6, shoulder: 3 }); let o; for (let i = 0; i < 900; i++) o = a.tick(7, 0, 1 / 120); assert.equal(o.gait, 0); a.free(); });
test('nonsense is refused', () => { assert.throws(() => core.animal({ ...profiles.fox, fore: profiles.fox.fore.map(() => [NaN, 1, 1]) }, SPECIES.fox)); const a = core.animal(profiles.fox, SPECIES.fox); assert.throws(() => a.tick(NaN, 0, 0.01)); assert.throws(() => a.ground(new Float32Array(5), 9, 1)); a.free(); });
