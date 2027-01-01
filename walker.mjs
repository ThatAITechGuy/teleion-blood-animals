/** Drives an animal with the Blood walker (assets/animals.wasm). Works in a page and in Node. Metres, seconds, radians; faces -Z. */
export const JOINTS = 29, OUT = JOINTS * 16 + 24, GAIT = ['walk', 'trot', 'gallop', 'fast gallop'];
/** kind: 0 trot + transverse gallop, 1 canid, 2 cat, 3 half-bound, 4 bound, 5 pace, 6 only walks. shoulder: real height in metres. */
export const SPECIES = { fox: { kind: 1, shoulder: 0.38 }, dog: { kind: 1, shoulder: 0.62 }, cat: { kind: 2, shoulder: 0.25 }, bear: { kind: 0, shoulder: 1.0, roll: 0.3, reach: 0.6 }, squirrel: { kind: 3, shoulder: 0.085 }, otter: { kind: 4, shoulder: 0.22 }, capybara: { kind: 0, shoulder: 0.55 }, wolf: { kind: 1, shoulder: 0.8 }, hare: { kind: 3, shoulder: 0.27 }, cheetah: { kind: 2, shoulder: 0.8 }, polarbear: { kind: 0, shoulder: 1.3, roll: 0.3, reach: 0.6 }, lynx: { kind: 2, shoulder: 0.65 } };
export async function loadWalker(source) { const { instance } = await WebAssembly.instantiate(source instanceof Response ? await source.arrayBuffer() : source, {}); instance.exports.__wasm_call_ctors?.(); return new Core(instance.exports); }
class Core {
  constructor(e) { this.e = e; }
  put(values) { const p = this.e.blood_alloc(values.length * 4, 16) >>> 0; if (!p) throw Error('Out of memory'); new Float32Array(this.e.memory.buffer, p, values.length).set(values); return p; }
  /** profile: an entry of config/profiles.json. */
  animal(profile, { kind, shoulder, reach = 0.7, hang = 0.4, roll = 0.75, fold = 0.75 }) {
    const k = shoulder / profile.fore[0][1], leg = (l, s) => l.flatMap(([x, y, z]) => [x * s * k, y * k, z * k]), v = [...leg(profile.fore, -1), ...leg(profile.fore, 1), ...leg(profile.hind, -1), ...leg(profile.hind, 1), ...profile.neck.base.map((x) => x * k), ...profile.neck.origin.map((x) => x * k), ...profile.tail.base.map((x) => x * k), Math.max(0.01, profile.tail.length) * k, reach, hang, roll, fold];
    const p = this.put(v), h = this.e.animal_new(p, v.length, kind); this.e.blood_free(p, v.length * 4); if (!h) throw Error('These proportions do not make an animal'); return new Animal(this, h, k);
  }
}
class Animal {
  constructor(core, handle, scale) { this.core = core; this.h = handle; this.scale = scale; this.at = core.e.blood_alloc(OUT * 4, 16) >>> 0; }
  ground(heights, side, wide) { const p = this.core.put(heights), ok = this.core.e.animal_ground(this.h, p, heights.length, side, wide); this.core.e.blood_free(p, heights.length * 4); if (!ok) throw Error('Ground was refused'); }
  place(x, z, yaw = 0) { this.core.e.animal_place(this.h, x, z, yaw); }
  tick(forward, turn, dt) {
    if (!this.core.e.animal_tick(this.h, forward, turn, dt, this.at, OUT)) throw Error('Step was refused');
    const o = new Float32Array(this.core.e.memory.buffer, this.at, OUT), e = JOINTS * 16;
    return { matrices: o.subarray(0, e), at: [o[e], o[e + 1], o[e + 2]], yaw: o[e + 3], contacts: o[e + 4], landed: o[e + 5], gait: o[e + 6], phase: o[e + 7], speed: o[e + 8], turn: o[e + 9], paws: [0, 1, 2, 3].map((i) => [o[e + 12 + i * 3], o[e + 13 + i * 3], o[e + 14 + i * 3]]) };
  }
  free() { this.core.e.animal_free(this.h); this.core.e.blood_free(this.at, OUT * 4); }
}
