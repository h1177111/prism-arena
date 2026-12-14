"""Generate Prism Arena monument / architecture / cover module GLBs.

Run:
    blender --background --python scripts/blender/gen_arena.py

Outputs:
    public/models/center_spire.glb  - SpireBase, SpireCrystal, StadiumArch nodes
    public/models/cover_module.glb  - unit 1x1x1 cover shell (bottom-center pivot)

The cover module is a unit cube (1 x 1 x 1 m) scaled per ARENA_BOXES entry, so
the rendered shell can never drift from the server-authoritative AABB bounds.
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
    material,
    octahedron,
    palette,
    reset_scene,
    torus,
)


def build_center_spire():
    reset_scene()
    p = palette()
    trim_module = material(
        "Mat_ModuleTrim", (0.9, 0.95, 1.0), 0.2, 0.2, (0.6, 0.85, 1.0), 2.4,
        surface="optic_grid",
    )

    # ------------------------------------------------------------------
    # Static pedestal / column (ground to 4.2 m) - sits under the spinning core
    # ------------------------------------------------------------------
    base = empty("SpireBase", (0, 0, 0))
    cylinder("BaseFoundation", 2.9, 0.35, (0, 0, 0.175), segments=8,
             mat=p["arena_dark"], parent=base, bevel=0.02)
    cylinder("BaseStep1", 2.4, 0.30, (0, 0, 0.50), segments=8,
             mat=p["arena_dark"], parent=base, bevel=0.02)
    cylinder("BaseStep2", 1.9, 0.25, (0, 0, 0.775), segments=8,
             mat=p["arena"], parent=base, bevel=0.02)
    cylinder("BaseCollar", 1.45, 0.22, (0, 0, 0.96), segments=8,
             mat=p["arena_trim"], parent=base, bevel=0.015)
    cylinder("Column", 1.0, 2.55, (0, 0, 2.25), segments=8,
             radius_top=0.66, mat=p["arena"], parent=base, bevel=0.0)
    cylinder("ColumnCapital", 1.35, 0.32, (0, 0, 3.60), segments=8,
             radius_top=1.15, mat=p["arena"], parent=base, bevel=0.015)
    cylinder("CapitalRing", 1.72, 0.12, (0, 0, 3.82), segments=12,
             mat=p["arena_cyan"], parent=base, bevel=0.0)
    cylinder("CapitalPlate", 1.5, 0.10, (0, 0, 3.93), segments=8,
             mat=p["arena_dark"], parent=base, bevel=0.01)
    for i in range(4):
        angle = i * math.pi / 2
        box("ColumnFin", (0.12, 0.50, 2.05),
            (math.cos(angle) * 0.88, math.sin(angle) * 0.88, 2.20),
            rotation=(0, 0, angle), mat=p["arena_trim"], parent=base,
            bevel=0.012)
        box("ColumnOptic", (0.05, 0.055, 1.85),
            (math.cos(angle + math.pi / 4) * 0.86,
             math.sin(angle + math.pi / 4) * 0.86, 2.15),
            rotation=(0, 0, angle + math.pi / 4), mat=p["arena_cyan"],
            parent=base, bevel=0.006)
        box("CapitalProng", (0.14, 0.14, 0.34),
            (math.cos(angle + math.pi / 4) * 1.12,
             math.sin(angle + math.pi / 4) * 1.12, 4.03),
            mat=p["arena_trim"], parent=base, bevel=0.01)
    # Ground optic halo
    torus("BaseHalo", 2.55, 0.045, (0, 0, 0.36), mat=p["arena_cyan"],
          parent=base, major_segments=32, minor_segments=6)

    # ------------------------------------------------------------------
    # Spinning crystal assembly (local origin = prismCore center in game)
    # ------------------------------------------------------------------
    crystal = empty("SpireCrystal", (0, 0, 0))
    octahedron("CrystalOuter", 1.52, mat=p["energy"], parent=crystal)
    octahedron("CrystalInner", 0.72, rotation=(0, 0, math.radians(45)),
               mat=p["arena_trim"], parent=crystal)
    torus("CrystalRingA", 2.5, 0.10, rotation=(math.radians(60), 0, 0),
          mat=p["arena_cyan"], parent=crystal, major_segments=32,
          minor_segments=8)
    torus("CrystalRingB", 2.5, 0.10, rotation=(0, math.radians(60), 0),
          mat=p["arena_rose"], parent=crystal, major_segments=32,
          minor_segments=8)
    for i in range(4):
        angle = i * math.pi / 2 + math.pi / 4
        octahedron("CrystalShard", 0.17,
                   (math.cos(angle) * 2.05, math.sin(angle) * 2.05,
                    math.sin(angle) * 0.4),
                   rotation=(0, 0, angle), mat=p["arena_cyan"], parent=crystal)

    # ------------------------------------------------------------------
    # Stadium ceiling arch (spans 26 m, placed above the 8 m perimeter walls)
    # ------------------------------------------------------------------
    arch = empty("StadiumArch", (0, 0, 0))
    width = 26.0
    rise = 1.8
    segments = 9
    span = math.pi
    samples = []
    for i in range(segments + 1):
        t = -span / 2 + span * (i / segments)
        samples.append((math.sin(t) * width / 2, math.cos(t) * rise))
    for i in range(segments):
        x0, z0 = samples[i]
        x1, z1 = samples[i + 1]
        dx, dz = x1 - x0, z1 - z0
        length = math.hypot(dx, dz) + 0.08
        rotation_y = -math.atan2(dz, dx)
        box("ArchSegment", (length, 0.55, 0.34),
            ((x0 + x1) / 2, 0, (z0 + z1) / 2),
            rotation=(0, rotation_y, 0),
            mat=p["arena"], parent=arch, bevel=0.02)
    for side in (-1, 1):
        box("ArchHanger", (0.36, 0.46, 1.1),
            (side * (width / 2 - 0.2), 0, -0.45),
            mat=p["arena_dark"], parent=arch, bevel=0.015)
        box("ArchOptic", (0.12, 0.08, 0.9),
            (side * (width / 2 - 0.2), 0.25, -0.45),
            mat=p["arena_cyan"], parent=arch, bevel=0.006)

    export_glb("center_spire.glb", "center_spire")


def build_cover_module():
    reset_scene()
    p = palette()
    trim = material(
        "Mat_ModuleTrim", (0.9, 0.95, 1.0), 0.2, 0.2, (0.6, 0.85, 1.0), 2.4,
        surface="optic_grid",
    )
    root = empty("CoverModule", (0, 0, 0))

    # Unit shell, bottom-center pivot, scaled per ARENA_BOXES at runtime.
    box("Shell", (1.0, 1.0, 1.0), (0, 0, 0.5), mat=p["arena"], parent=root,
        bevel=0.022, segments=2)
    box("Plinth", (1.06, 1.06, 0.055), (0, 0, 0.0275), mat=p["arena_dark"],
        parent=root, bevel=0.012)
    box("TrimBand", (1.025, 1.025, 0.035), (0, 0, 0.86), mat=trim,
        parent=root, bevel=0.006)
    box("TopCap", (0.94, 0.94, 0.035), (0, 0, 0.995), mat=p["arena_dark"],
        parent=root, bevel=0.008)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box("CornerBrace", (0.07, 0.07, 0.22),
                (sx * 0.465, sy * 0.465, 0.79), mat=p["plate"], parent=root,
                bevel=0.008)

    export_glb("cover_module.glb", "cover_module")


if __name__ == "__main__":
    os.makedirs(MODELS_DIR, exist_ok=True)
    build_center_spire()
    build_cover_module()
    print("[DONE] arena assets generated")
