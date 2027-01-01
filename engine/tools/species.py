"""New animals, described as changes to a relative. Writes them into config/, then bake with tools.envelope and tools.structure.

Proportions are judged by eye from general knowledge of each animal. They are not measurements.
"""
import copy, json
from pathlib import Path
CFG = Path(__file__).resolve().parents[1] / "config"
load = lambda n: json.loads((CFG / f"{n}.json").read_text()); save = lambda n, d: (CFG / f"{n}.json").write_text(json.dumps(d, indent=1) + "\n")
P = load("profiles")


def longer_legs(s, up):
    """Lift the body and share the extra length among the leg bones."""
    for t in s["torso"]: t["center"][1] += up
    s["spine"][0] += up
    for k in ("base", "origin"): s["neck"][k][1] += up
    s["tail"]["base"][1] += up
    for leg in ("fore", "hind"):
        for joint, share in zip(s[leg], (1, 0.62, 0.24, 0)): joint[1] += up * share


def slimmer(s, body, legs):
    for t in s["torso"]: t["radii"][0] *= body; t["radii"][1] *= (1 + body) / 2
    for leg in ("fore", "hind"): s["widths"][leg] = [[w * legs for w in row] for row in s["widths"][leg]]


def smaller_head(s, k):
    s["skull"] = [v * k for v in s["skull"]]
    for part in s["face"] + s["cheeks"]: part["center"] = [v * k for v in part["center"]]; part["radii"] = [v * k for v in part["radii"]]
    for key in ("root", "tip"): s["ears"][key] = [v * k for v in s["ears"][key]]
    for key in ("rootWidth", "tipWidth", "basin"): s["ears"][key] *= k
    e = s["eyes"]; e["pivot"] = [v * k for v in e["pivot"]]; e["width"] *= k; e["rise"] *= k
    n = s["nose"]; n["center"] = [v * k for v in n["center"]]; n["radii"] = [v * k for v in n["radii"]]
    m = s["mouth"]; m["end"] = [v * k for v in m["end"]]; m["curvature"] *= k; m["depth"] *= k


def coat(name, body, warm, low, dark, pale, ear, tips, pattern): return dict(name=name, body=body, warm=warm, low=low, dark=dark, pale=pale, ear=ear, tips=tips, pattern=pattern)


def wolf(s):
    s.update(label="Grey wolf", scientific="Canis lupus", description="Long legs, a level head and a thick winter ruff."); longer_legs(s, 0.06); s["neck"]["origin"][1] -= 0.09; s["neck"]["origin"][2] -= 0.03
    s["ears"]["tip"] = [0.185, 0.335, 0.06]; s["ears"]["rootWidth"] = 0.098; s["tail"].update(fullness=0.105, length=0.92); s["hair"].update(length=0.041, chest=0.078, cheek=0.05, tail=0.085, mask=0.1, bib=0.62, socks=0.02, back=0.72); s["eyes"].update(tint="#b98a35", pupil=0.5)
    s["styles"] = [coat("Grey", "#8d857b", "#b9a88e", "#4c4a4a", "#29282a", "#ece4d4", "#8a7460", "#2b2a2c", "grizzled"), coat("Black", "#2c2b2e", "#4b4643", "#1b1b1e", "#131316", "#6b655e", "#4a413c", "#202024", "solid"), coat("Arctic", "#e3dccb", "#efe4cb", "#b9ae9c", "#8d8274", "#fbf7ec", "#c9a98f", "#cfc5b2", "solid")]


def hare(s):
    s.update(label="Brown hare", scientific="Lepus europaeus", description="Very long hind legs and black-tipped ears. It bounds instead of trotting."); longer_legs(s, 0.13); slimmer(s, 0.88, 0.92)
    s["hind"][1][2] -= 0.03; s["hind"][2][2] += 0.02; s["ears"].update(root=[0.085, 0.125, 0.045], tip=[0.14, 0.6, 0.15], rootWidth=0.066, tipWidth=0.03, tilt=0.5)
    s["tail"].update(length=0.22, rootWidth=0.05, tipWidth=0.03, fullness=0.045, peak=0.9, tangent=[0.9, 1.2, 1.3, 1.2], sweep=0.05, wave=0.03); s["hair"].update(length=0.027, tail=0.05, bib=0.85, socks=0, back=0.5, mask=0.05); s["eyes"].update(tint="#a8752f", pupil=0.6, width=0.05)
    s["styles"] = [coat("Field", "#93724c", "#c39b67", "#5a4633", "#2f2620", "#f6ecd9", "#8d6f55", "#f1e9da", "grizzled"), coat("Winter", "#e9e6df", "#f3efe6", "#c9c4ba", "#8f8a82", "#ffffff", "#d3bdae", "#ffffff", "solid")]


def cheetah(s):
    s.update(label="Cheetah", scientific="Acinonyx jubatus", description="Small head, deep chest and long legs. Solid black spots."); longer_legs(s, 0.17); slimmer(s, 0.88, 0.95); smaller_head(s, 0.8)
    s["neck"]["origin"][1] -= 0.03; s["neck"]["origin"][2] -= 0.07; s["torso"][0]["radii"][1] *= 1.12; s["ears"]["tip"] = [0.165, 0.185, 0.05]; s["ears"]["tipWidth"] = 0.045
    s["tail"].update(length=1.3, fullness=0.014, tangent=[-0.5, -0.85, -0.75, -0.35, 0.15, 0.5]); s["hair"].update(length=0.018, chest=0.026, cheek=0.02, tail=0.03, stripe=0.95, bib=0.8, socks=0, mask=0, crown=0.1, back=0.12); s["eyes"].update(tint="#b7772c", pupil=0.5)
    s["styles"] = [coat("Savanna", "#d3a261", "#e6bd80", "#b07f45", "#1d1512", "#fbf1dc", "#a5805a", "#1f1714", "spotted")]


def polar_bear(s):
    s.update(label="Polar bear", scientific="Ursus maritimus", description="A long neck, a low shoulder and big paws."); longer_legs(s, 0.05); s["torso"][1]["radii"][1] *= 0.88; s["torso"][1]["center"][1] -= 0.03; smaller_head(s, 0.88)
    s["neck"]["origin"][2] -= 0.12; s["neck"]["origin"][1] += 0.02; s["neck"]["rootWidth"] *= 0.94; s["hair"].update(mask=0, socks=0, crown=0, back=0.12, shade=0.12, bib=0.3); s["pads"]["width"] *= 1.08
    s["styles"] = [coat("Ice", "#e6dcc4", "#f1e6cb", "#cdbf9f", "#a89a7e", "#fbf6e8", "#8f8470", "#efe6d0", "solid")]


def deer(s):
    # NOT RELEASED: the feet still look like shoes and the mouth like a dog's. It needs real hooves first.
    s.update(label="Roe deer", scientific="Capreolus capreolus", description="Thin legs, cloven hooves, large ears and a pale rump. A doe, so no antlers."); longer_legs(s, 0.2); slimmer(s, 0.84, 0.8); smaller_head(s, 0.88)
    s["neck"]["origin"][1] += 0.17; s["neck"]["origin"][2] += 0.05; s["neck"]["rootWidth"] *= 0.78; s["neck"]["throatWidth"] *= 0.72
    for part in s["face"][1:]: part["radii"][0] *= 0.78; part["radii"][1] *= 0.86
    s["ears"].update(root=[0.115, 0.085, 0.03], tip=[0.26, 0.31, 0.06], rootWidth=0.088, tipWidth=0.022); s["eyes"].update(tint="#2b1a10", pupil=0.9, width=0.05)
    s["tail"].update(length=0.13, rootWidth=0.04, tipWidth=0.02, fullness=0.02, tangent=[-0.9, -1.2, -1.3, -1.3], sweep=0.05, wave=0.02); s["pads"].update(digits=2, spread=0.036, width=0.05, length=0.15, radius=0.055, rear=0.035, claw=0.003)
    for leg in ("fore", "hind"): s[leg][3][1] = s["pads"]["radius"] + 0.002   # the sole touches the ground
    s["hair"].update(length=0.021, chest=0.026, cheek=0.014, tail=0.05, mask=0.25, bib=0.42, socks=0.1, back=0.3, crown=0.15)
    s["styles"] = [coat("Summer", "#a8602f", "#c98549", "#7d4527", "#2b1d17", "#f0dfc4", "#b58463", "#f4ead8", "mantle"), coat("Winter", "#7b6a58", "#94816b", "#54483d", "#29211c", "#e9dfce", "#9a826c", "#f6f0e4", "solid")]


def lynx(s):
    s.update(label="Eurasian lynx", scientific="Lynx lynx", description="A short tail, thick cheek fur and very large paws."); longer_legs(s, 0.11); s["ears"].update(tip=[0.2, 0.345, 0.05], tipWidth=0.009)
    s["tail"].update(length=0.3, rootWidth=0.055, tipWidth=0.045, fullness=0.02, tangent=[-0.3, -0.7, -0.9, -0.9], sweep=0.1, wave=0.06); s["pads"]["width"] *= 1.25; s["pads"]["radius"] *= 1.1; s["hair"].update(length=0.036, chest=0.062, cheek=0.085, tail=0.04, stripe=0.55, bib=0.75, socks=0, mask=0, crown=0.2, back=0.3); s["eyes"].update(tint="#b08a3c", pupil=0.35)
    s["styles"] = [coat("Forest", "#b08a62", "#cba77c", "#7d6148", "#2a201a", "#f5ead6", "#9c7c62", "#1c1613", "spotted"), coat("Snow", "#cfc4b2", "#ddd2be", "#a3988a", "#4a4038", "#fbf6ea", "#a8937f", "#221c18", "spotted")]


NEW = {"wolf": ("dog", wolf), "hare": ("squirrel", hare), "cheetah": ("cat", cheetah), "polarbear": ("bear", polar_bear), "lynx": ("cat", lynx)}
if __name__ == "__main__":
    for key, (base, change) in NEW.items(): P[key] = copy.deepcopy(P[base]); change(P[key])
    save("profiles", P)
    for name, paths in {"display": ["detail/variants"], "mechanics": ["paw/styles", "compliance/species", "equilibrium/profiles"]}.items():
        d = load(name)
        for path in paths:
            o = d
            for k in path.split("/"): o = o[k]
            for key, (base, _) in NEW.items(): o[key] = copy.deepcopy(o[base])
        save(name, d)
    print("wrote", ", ".join(NEW))
