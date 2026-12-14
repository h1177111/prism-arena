"""Generate the three Prism Arena combatant GLBs.

Run:
    blender --background --python scripts/blender/gen_players.py

Outputs (1m = 1 unit, origin at bottom-center, models face -Z in Three.js):
    public/models/player_striker.glb   (1.88 m)
    public/models/player_marksman.glb  (1.92 m)
    public/models/player_bastion.glb   (1.95 m)

Rig contract expected by src/game/LaserArenaEngine.ts:
    LegL / LegR  - node pivoted at the hip (Blender z = 0.72, +-x offset)
    Torso        - node holding chest / helmet / weapon
    Mat_ArmorPrimary / Mat_TeamOptic - flashed/tinted material names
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
    report_tris,
    reset_scene,
    tapered_box,
)

HIP_Z = 0.72


def build_leg(p, name, x, wide=1.0, boot_scale=1.0):
    """Articulated leg with the origin (pivot) exactly at the hip."""
    hip = empty(name, (x, 0.0, HIP_Z))

    box("HipJoint", (0.23 * wide, 0.25, 0.15), (0, 0, -0.015),
        mat=p["plate"], parent=hip, bevel=0.02)
    box("Thigh", (0.19 * wide, 0.21, 0.34), (0, 0, -0.22),
        mat=p["armor"], parent=hip, bevel=0.02)
    box("ThighPlate", (0.15 * wide, 0.05, 0.24), (0, 0.11, -0.22),
        mat=p["plate"], parent=hip, bevel=0.012)
    box("Knee", (0.17 * wide, 0.19, 0.12), (0, 0.005, -0.42),
        mat=p["plate"], parent=hip, bevel=0.015)
    box("KneeOptic", (0.08, 0.03, 0.028), (0, 0.10, -0.42),
        mat=p["optic"], parent=hip, bevel=0.006)
    box("Shin", (0.145 * wide, 0.16, 0.27), (0, -0.005, -0.575),
        mat=p["armor"], parent=hip, bevel=0.018)
    box("ShinPlate", (0.12 * wide, 0.05, 0.19), (0, 0.085, -0.575),
        mat=p["plate"], parent=hip, bevel=0.01)
    box("CalfVent", (0.09, 0.04, 0.10), (0, -0.095, -0.56),
        mat=p["plate"], parent=hip, bevel=0.008)
    box("Boot", (0.175 * wide * boot_scale, 0.28 * boot_scale, 0.10),
        (0, 0.05, -0.67), mat=p["rubber"], parent=hip, bevel=0.02)
    box("ToeCap", (0.16 * wide * boot_scale, 0.06, 0.06),
        (0, 0.185 * boot_scale, -0.685), mat=p["plate"], parent=hip, bevel=0.01)
    return hip


def build_common_head(p, torso, helmet_z, helmet_size, chest_w, visor_z):
    """Neck, helmet, visor and crown plate shared by every silhouette."""
    box("Neck", (0.15, 0.15, 0.10), (0, 0, helmet_z - helmet_size[2] / 2 - 0.05),
        mat=p["rubber"], parent=torso, bevel=0.015)
    box("Helmet", helmet_size, (0, 0.01, helmet_z),
        mat=p["armor"], parent=torso, bevel=0.02)
    box("VisorFrame", (helmet_size[0] * 0.94, 0.04, 0.115),
        (0, helmet_size[1] / 2 - 0.005, visor_z),
        mat=p["plate"], parent=torso, bevel=0.01)
    box("Visor", (helmet_size[0] * 0.86, 0.035, 0.085),
        (0, helmet_size[1] / 2 + 0.022, visor_z),
        mat=p["optic"], parent=torso, bevel=0.008)
    box("HelmetCrown", (helmet_size[0] * 0.8, helmet_size[1] * 0.82, 0.045),
        (0, 0, helmet_z + helmet_size[2] / 2 + 0.012),
        mat=p["plate"], parent=torso, bevel=0.01)
    # Ear pods
    for side in (-1, 1):
        box("EarPod", (0.035, 0.10, 0.09),
            (side * (helmet_size[0] / 2 + 0.01), 0.0, visor_z - 0.01),
            mat=p["plate"], parent=torso, bevel=0.008)


def build_arms(p, torso, out_x, shoulder_z, arm_len, bulk=1.0):
    for side in (-1, 1):
        box("UpperArm", (0.12 * bulk, 0.15 * bulk, arm_len),
            (side * out_x, 0.0, shoulder_z - arm_len / 2),
            mat=p["armor"], parent=torso, bevel=0.018)
        box("Elbow", (0.10 * bulk, 0.11 * bulk, 0.08),
            (side * out_x, 0.035, shoulder_z - arm_len - 0.01),
            mat=p["plate"], parent=torso, bevel=0.01)
        box("Forearm", (0.105 * bulk, 0.22 * bulk, 0.115 * bulk),
            (side * (out_x + 0.012), 0.15, shoulder_z - arm_len - 0.10),
            mat=p["armor"], parent=torso, bevel=0.016)
        box("Hand", (0.09 * bulk, 0.11, 0.09 * bulk),
            (side * (out_x + 0.02), 0.27, shoulder_z - arm_len - 0.10),
            mat=p["rubber"], parent=torso, bevel=0.015)


def build_striker():
    reset_scene()
    p = palette()
    torso = empty("Torso", (0, 0, 0))

    # Legs
    build_leg(p, "LegL", -0.19)
    build_leg(p, "LegR", 0.19)

    # Pelvis / abdomen / chest
    box("Pelvis", (0.42, 0.29, 0.17), (0, 0, 0.795),
        mat=p["armor"], parent=torso, bevel=0.02)
    box("BeltOptic", (0.24, 0.03, 0.03), (0, 0.152, 0.80),
        mat=p["optic"], parent=torso, bevel=0.008)
    tapered_box("Abdomen", (0.32, 0.24), (0.40, 0.27), 0.86, 1.04,
                mat=p["armor"], parent=torso, bevel=0.015)
    tapered_box("Chest", (0.40, 0.27), (0.56, 0.32), 1.02, 1.46,
                mat=p["armor"], parent=torso, bevel=0.025)
    box("ChestPlate", (0.34, 0.05, 0.22), (0, 0.165, 1.26),
        mat=p["plate"], parent=torso, bevel=0.015)
    box("SensorFront", (0.25, 0.035, 0.16), (0, 0.198, 1.25),
        mat=p["optic"], parent=torso, bevel=0.01)
    box("SensorBack", (0.30, 0.035, 0.18), (0, -0.172, 1.24),
        mat=p["optic"], parent=torso, bevel=0.01)
    box("BackPack", (0.30, 0.10, 0.28), (0, -0.215, 1.25),
        mat=p["plate"], parent=torso, bevel=0.02)
    box("PackOptic", (0.05, 0.035, 0.20), (0, -0.272, 1.25),
        mat=p["optic"], parent=torso, bevel=0.008)
    box("Collar", (0.28, 0.24, 0.08), (0, 0, 1.48),
        mat=p["plate"], parent=torso, bevel=0.018)

    # Dual-fin helmet (fin tips land exactly at 1.88 m)
    build_common_head(p, torso, helmet_z=1.70, helmet_size=(0.27, 0.30, 0.25),
                      chest_w=0.56, visor_z=1.705)
    for side in (-1, 1):
        box("DualFin", (0.022, 0.19, 0.065), (side * 0.085, 0.0, 1.848),
            rotation=(0, math.radians(side * 7), 0),
            mat=p["optic"], parent=torso, bevel=0.004)

    # Shoulder pauldrons + arms
    for side in (-1, 1):
        box("Pauldron", (0.18, 0.30, 0.15), (side * 0.315, 0.0, 1.40),
            rotation=(0, 0, math.radians(-side * 8)),
            mat=p["plate"], parent=torso, bevel=0.025)
        box("PauldronOptic", (0.035, 0.20, 0.03), (side * 0.40, 0.0, 1.405),
            mat=p["optic"], parent=torso, bevel=0.006)
    build_arms(p, torso, out_x=0.36, shoulder_z=1.36, arm_len=0.30, bulk=0.95)

    # Pulse carbine (forward = +Y in Blender)
    box("CarbineReceiver", (0.085, 0.30, 0.13), (0.40, 0.26, 1.10),
        mat=p["weapon"], parent=torso, bevel=0.012)
    box("CarbineGrip", (0.055, 0.075, 0.14), (0.40, 0.15, 0.99),
        rotation=(math.radians(14), 0, 0),
        mat=p["rubber"], parent=torso, bevel=0.01)
    box("CarbineStock", (0.06, 0.14, 0.10), (0.40, 0.05, 1.10),
        mat=p["plate"], parent=torso, bevel=0.012)
    box("CarbineBarrel", (0.06, 0.36, 0.06), (0.40, 0.58, 1.12),
        mat=p["weapon"], parent=torso, bevel=0.012)
    for side in (-1, 1):
        box("CarbineRail", (0.026, 0.34, 0.028),
            (0.40 + side * 0.048, 0.50, 1.185),
            mat=p["optic"], parent=torso, bevel=0.005)
    box("CarbineSight", (0.05, 0.08, 0.05), (0.40, 0.34, 1.20),
        mat=p["plate"], parent=torso, bevel=0.008)
    cylinder("CarbineMuzzle", 0.052, 0.07, (0.40, 0.78, 1.12),
             rotation=(math.pi / 2, 0, 0), segments=10,
             mat=p["plate"], parent=torso)

    export_glb("player_striker.glb", "player_striker")


def build_marksman():
    reset_scene()
    p = palette()
    torso = empty("Torso", (0, 0, 0))

    build_leg(p, "LegL", -0.19)
    build_leg(p, "LegR", 0.19)

    box("Pelvis", (0.40, 0.28, 0.17), (0, 0, 0.795),
        mat=p["armor"], parent=torso, bevel=0.02)
    tapered_box("Abdomen", (0.31, 0.23), (0.38, 0.26), 0.86, 1.05,
                mat=p["armor"], parent=torso, bevel=0.015)
    tapered_box("Chest", (0.38, 0.26), (0.50, 0.29), 1.03, 1.48,
                mat=p["armor"], parent=torso, bevel=0.022)
    box("ChestPlate", (0.24, 0.05, 0.30), (0, 0.15, 1.26),
        mat=p["plate"], parent=torso, bevel=0.014)
    box("SensorFront", (0.17, 0.035, 0.14), (0, 0.183, 1.27),
        mat=p["optic"], parent=torso, bevel=0.01)
    box("SensorBack", (0.24, 0.035, 0.16), (0, -0.158, 1.25),
        mat=p["optic"], parent=torso, bevel=0.01)
    box("ReconPack", (0.24, 0.11, 0.30), (0, -0.20, 1.26),
        mat=p["plate"], parent=torso, bevel=0.018)
    box("PackAntenna", (0.02, 0.02, 0.22), (-0.09, -0.26, 1.42),
        mat=p["optic"], parent=torso, bevel=0.004)
    box("Collar", (0.24, 0.22, 0.08), (0, 0, 1.50),
        mat=p["plate"], parent=torso, bevel=0.016)

    build_common_head(p, torso, helmet_z=1.725, helmet_size=(0.25, 0.29, 0.26),
                      chest_w=0.50, visor_z=1.735)
    # Optic antenna: tip at 1.92 m
    cylinder("OpticAntenna", 0.011, 0.10, (0.115, -0.01, 1.87), segments=6,
             mat=p["optic"], parent=torso, bevel=0.0)
    box("AntennaBase", (0.05, 0.05, 0.035), (0.115, -0.01, 1.815),
        mat=p["plate"], parent=torso, bevel=0.006)

    # Asymmetric shoulder brace (right side only)
    box("ShoulderBrace", (0.15, 0.32, 0.19), (0.325, 0.0, 1.45),
        rotation=(0, math.radians(16), 0),
        mat=p["plate"], parent=torso, bevel=0.022)
    box("BraceBar", (0.22, 0.055, 0.05), (0.24, 0.10, 1.505),
        rotation=(0, math.radians(-12), 0),
        mat=p["plate"], parent=torso, bevel=0.008)
    box("BraceOptic", (0.16, 0.02, 0.025), (0.27, 0.15, 1.52),
        mat=p["optic"], parent=torso, bevel=0.004)
    box("LeftPauldron", (0.13, 0.26, 0.13), (-0.30, 0.0, 1.41),
        rotation=(0, 0, math.radians(10)),
        mat=p["plate"], parent=torso, bevel=0.02)
    build_arms(p, torso, out_x=0.34, shoulder_z=1.38, arm_len=0.31, bulk=0.9)

    # Long-barrel Rail Lance (muzzle tip ~ y = 0.99)
    box("LanceReceiver", (0.08, 0.28, 0.13), (0.40, 0.24, 1.10),
        mat=p["weapon"], parent=torso, bevel=0.012)
    box("LanceGrip", (0.05, 0.07, 0.14), (0.40, 0.13, 0.99),
        rotation=(math.radians(14), 0, 0),
        mat=p["rubber"], parent=torso, bevel=0.01)
    box("LanceStock", (0.06, 0.16, 0.11), (0.40, 0.02, 1.09),
        mat=p["plate"], parent=torso, bevel=0.012)
    box("LanceShroud", (0.07, 0.30, 0.075), (0.40, 0.46, 1.12),
        mat=p["weapon"], parent=torso, bevel=0.012)
    box("LanceBarrel", (0.042, 0.56, 0.042), (0.40, 0.66, 1.12),
        mat=p["weapon"], parent=torso, bevel=0.008)
    for side in (-1, 1):
        box("LanceRail", (0.024, 0.50, 0.024),
            (0.40 + side * 0.042, 0.58, 1.175),
            mat=p["optic"], parent=torso, bevel=0.004)
    box("LanceScope", (0.055, 0.22, 0.065), (0.40, 0.30, 1.205),
        mat=p["plate"], parent=torso, bevel=0.01)
    box("ScopeLens", (0.045, 0.02, 0.045), (0.40, 0.415, 1.21),
        mat=p["optic"], parent=torso, bevel=0.004)
    cylinder("LanceMuzzle", 0.05, 0.12, (0.40, 0.94, 1.12),
             rotation=(math.pi / 2, 0, 0), segments=10,
             mat=p["plate"], parent=torso)

    export_glb("player_marksman.glb", "player_marksman")


def build_bastion():
    reset_scene()
    p = palette()
    torso = empty("Torso", (0, 0, 0))

    build_leg(p, "LegL", -0.21, wide=1.22, boot_scale=1.12)
    build_leg(p, "LegR", 0.21, wide=1.22, boot_scale=1.12)

    box("Pelvis", (0.50, 0.34, 0.19), (0, 0, 0.80),
        mat=p["armor"], parent=torso, bevel=0.025)
    tapered_box("Abdomen", (0.42, 0.30), (0.50, 0.33), 0.87, 1.06,
                mat=p["armor"], parent=torso, bevel=0.02)
    tapered_box("Chest", (0.50, 0.32), (0.66, 0.38), 1.03, 1.50,
                mat=p["armor"], parent=torso, bevel=0.03)
    # Reinforced layered chest plate
    box("ChestPlateLower", (0.48, 0.06, 0.14), (0, 0.175, 1.17),
        mat=p["plate"], parent=torso, bevel=0.018)
    box("ChestPlateUpper", (0.44, 0.07, 0.20), (0, 0.195, 1.33),
        rotation=(math.radians(4), 0, 0),
        mat=p["plate"], parent=torso, bevel=0.02)
    box("SensorFront", (0.28, 0.04, 0.16), (0, 0.235, 1.30),
        mat=p["optic"], parent=torso, bevel=0.01)
    box("SensorBack", (0.34, 0.04, 0.20), (0, -0.198, 1.27),
        mat=p["optic"], parent=torso, bevel=0.012)
    box("HeavyPack", (0.38, 0.13, 0.32), (0, -0.245, 1.27),
        mat=p["plate"], parent=torso, bevel=0.025)
    for side in (-1, 1):
        box("PackVent", (0.06, 0.03, 0.22), (side * 0.11, -0.315, 1.27),
            mat=p["optic"], parent=torso, bevel=0.006)
    box("Collar", (0.34, 0.28, 0.10), (0, 0, 1.52),
        mat=p["plate"], parent=torso, bevel=0.02)

    build_common_head(p, torso, helmet_z=1.780, helmet_size=(0.32, 0.33, 0.27),
                      chest_w=0.66, visor_z=1.80)
    box("BrowPlate", (0.30, 0.05, 0.06), (0, 0.145, 1.865),
        mat=p["plate"], parent=torso, bevel=0.01)
    box("Crest", (0.08, 0.28, 0.05), (0, 0.0, 1.925),
        mat=p["plate"], parent=torso, bevel=0.008)

    # Wide angled shoulder shields
    for side in (-1, 1):
        box("ShoulderShield", (0.17, 0.40, 0.30), (side * 0.435, 0.0, 1.44),
            rotation=(0, math.radians(-side * 13), 0),
            mat=p["plate"], parent=torso, bevel=0.03)
        box("ShieldRidge", (0.05, 0.30, 0.05), (side * 0.50, 0.0, 1.585),
            rotation=(0, math.radians(-side * 13), 0),
            mat=p["armor"], parent=torso, bevel=0.01)
        box("ShieldOptic", (0.03, 0.24, 0.035), (side * 0.515, 0.0, 1.40),
            mat=p["optic"], parent=torso, bevel=0.006)
    build_arms(p, torso, out_x=0.40, shoulder_z=1.42, arm_len=0.30, bulk=1.2)

    # Scatter Prism blaster
    box("ScatterReceiver", (0.11, 0.26, 0.19), (0.40, 0.24, 1.08),
        mat=p["weapon"], parent=torso, bevel=0.015)
    box("ScatterGrip", (0.06, 0.08, 0.15), (0.40, 0.13, 0.97),
        rotation=(math.radians(14), 0, 0),
        mat=p["rubber"], parent=torso, bevel=0.01)
    box("ScatterStock", (0.08, 0.16, 0.13), (0.40, 0.04, 1.08),
        mat=p["plate"], parent=torso, bevel=0.014)
    for side in (-1, 1):
        box("ScatterBarrel", (0.048, 0.28, 0.048),
            (0.40 + side * 0.045, 0.48, 1.08),
            mat=p["weapon"], parent=torso, bevel=0.008)
        box("ScatterVent", (0.03, 0.18, 0.03),
            (0.40 + side * 0.085, 0.36, 1.16),
            mat=p["optic"], parent=torso, bevel=0.004)
    box("ScatterMuzzlePlate", (0.17, 0.06, 0.15), (0.40, 0.63, 1.08),
        mat=p["plate"], parent=torso, bevel=0.012)
    box("PrismCore", (0.06, 0.10, 0.06), (0.40, 0.645, 1.175),
        rotation=(0, math.radians(45), 0),
        mat=p["optic"], parent=torso, bevel=0.006)

    export_glb("player_bastion.glb", "player_bastion")


if __name__ == "__main__":
    os.makedirs(MODELS_DIR, exist_ok=True)
    build_striker()
    build_marksman()
    build_bastion()
    print("[DONE] player assets generated")
