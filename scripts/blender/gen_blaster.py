"""Generate the first-person laser carbine viewmodel.

Run:
    blender --background --python scripts/blender/gen_blaster.py

Output: public/models/blaster_viewmodel.glb
The model points down +Y in Blender (=> -Z in Three.js) and exposes an empty
node named `MuzzlePoint` at the barrel tip.
"""

import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import (  # noqa: E402
    MODELS_DIR,
    box,
    cylinder,
    empty,
    export_glb,
    palette,
    reset_scene,
    torus,
)
from math import pi  # noqa: E402


def build_blaster():
    reset_scene()
    p = palette()

    # Main receiver / chassis
    box("Receiver", (0.09, 0.56, 0.13), (0, 0.15, 0.0), mat=p["weapon"],
        bevel=0.012)
    box("TopCover", (0.07, 0.34, 0.03), (0, 0.16, 0.075), mat=p["plate"],
        bevel=0.008)
    box("StockBrace", (0.045, 0.13, 0.10), (0, -0.145, 0.005),
        mat=p["plate"], bevel=0.01)

    # Pistol grip + trigger guard
    box("Grip", (0.055, 0.075, 0.17), (0, -0.02, -0.125),
        rotation=(math.radians(-14), 0, 0), mat=p["rubber"], bevel=0.014)
    box("TriggerGuardFront", (0.02, 0.02, 0.09), (0, 0.075, -0.085),
        mat=p["plate"], bevel=0.004)
    box("TriggerGuardBottom", (0.02, 0.12, 0.02), (0, 0.02, -0.125),
        mat=p["plate"], bevel=0.004)

    # Split magnetic rails
    for side in (-1, 1):
        box("MagneticRail", (0.024, 0.62, 0.035),
            (side * 0.038, 0.22, 0.075), mat=p["plate"], bevel=0.005)
        box("RailOptic", (0.012, 0.18, 0.012),
            (side * 0.038, 0.10, 0.096), mat=p["optic"], bevel=0.003)

    # Glowing energy core tube inside the split rails
    cylinder("EnergyCore", 0.026, 0.44, (0, 0.22, 0.045),
             rotation=(pi / 2, 0, 0), segments=12, mat=p["optic"])
    for y in (0.02, 0.40):
        cylinder("CoreClamp", 0.038, 0.035, (0, y, 0.045),
                 rotation=(pi / 2, 0, 0), segments=12, mat=p["plate"])

    # Holographic sight: frame, holo glass and emitter base
    box("SightBase", (0.05, 0.06, 0.045), (0, 0.06, 0.105), mat=p["plate"],
        bevel=0.006)
    torus("SightRing", 0.034, 0.006, (0, 0.06, 0.155),
          rotation=(pi / 2, 0, 0), mat=p["plate"], major_segments=20,
          minor_segments=6)
    cylinder("SightGlass", 0.028, 0.004, (0, 0.06, 0.155),
             rotation=(pi / 2, 0, 0), segments=16, mat=p["visor"])

    # Cooling vents along both flanks
    for side in (-1, 1):
        for i in range(3):
            box("CoolingVent", (0.014, 0.05, 0.075),
                (side * 0.052, 0.10 + i * 0.075, -0.015),
                rotation=(0, 0, 0), mat=p["plate"], bevel=0.004)

    # Underbarrel prism battery
    box("BatteryPack", (0.06, 0.17, 0.055), (0, 0.20, -0.075),
        mat=p["plate"], bevel=0.01)
    box("BatteryOptic", (0.03, 0.12, 0.02), (0, 0.20, -0.106),
        mat=p["optic"], bevel=0.004)

    # Muzzle emitter shroud + tip
    cylinder("MuzzleShroud", 0.042, 0.14, (0, 0.49, 0.03),
             rotation=(pi / 2, 0, 0), segments=10, mat=p["plate"],
             radius_top=0.034)
    cylinder("MuzzleEmitter", 0.022, 0.03, (0, 0.565, 0.03),
             rotation=(pi / 2, 0, 0), segments=10, mat=p["optic"])
    empty("MuzzlePoint", (0, 0.60, 0.03))

    export_glb("blaster_viewmodel.glb", "blaster_viewmodel")


if __name__ == "__main__":
    os.makedirs(MODELS_DIR, exist_ok=True)
    build_blaster()
    print("[DONE] blaster asset generated")
