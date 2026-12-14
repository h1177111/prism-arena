"""Shared Blender helpers for Prism Arena asset generation.

Conventions (see README notes in scripts/blender/README.md):
  * 1 Blender unit = 1 meter, Z up, +Y forward.
  * Characters / props are modeled with their origin at bottom-center.
  * Export is GLB with export_yup=True, which maps Blender +Y -> glTF -Z
    (i.e. models face -Z in Three.js) and Blender +Z -> glTF +Y.
"""

import math
import os

import bmesh
import bpy
from mathutils import Vector

from textures import clear_cache as clear_texture_cache, wire_surface

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(SCRIPTS_DIR, "..", ".."))
MODELS_DIR = os.path.join(ROOT_DIR, "public", "models")


# ---------------------------------------------------------------------------
# Scene / material helpers
# ---------------------------------------------------------------------------
def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    clear_texture_cache()
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def _set_input(node, name, value):
    socket = node.inputs.get(name)
    if socket is not None:
        socket.default_value = value


def material(
    name,
    color,
    roughness=0.5,
    metallic=0.0,
    emission=None,
    emission_strength=0.0,
    surface=None,
):
    """Create (or reuse) a Principled BSDF material.

    Blender 4.x+ renamed the emission sockets to 'Emission Color' /
    'Emission Strength'; the fallback keeps older builds working.

    ``surface`` wires a generated PBR texture set (see textures.py) into the
    shader so it survives the glTF export as embedded images.
    """
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    _set_input(bsdf, "Base Color", (*color, 1.0))
    _set_input(bsdf, "Roughness", roughness)
    _set_input(bsdf, "Metallic", metallic)

    if emission is not None:
        if bsdf.inputs.get("Emission Color") is not None:
            _set_input(bsdf, "Emission Color", (*emission, 1.0))
            _set_input(bsdf, "Emission Strength", emission_strength)
        else:  # pragma: no cover - legacy Blender
            _set_input(bsdf, "Emission", (*emission, 1.0))
            _set_input(bsdf, "Emission Strength", emission_strength)

    mat.diffuse_color = (*color, 1.0)
    mat.roughness = roughness
    mat.metallic = metallic

    if surface is not None:
        # The optic grid is near-white on purpose: Three.js multiplies it by
        # the team color, so it must not whiten the base factor.
        wire_surface(mat, surface, neutral_base=(surface != "optic_grid"))
    return mat


def palette():
    """Shared PBR palette. Names are part of the Three.js integration contract."""
    return {
        # Dark matte armor shell - flashed on hit by the engine.
        "armor": material(
            "Mat_ArmorPrimary", (0.045, 0.056, 0.075), 0.68, 0.42,
            surface="hex_carbon",
        ),
        # Machined trim / plating.
        "plate": material(
            "Mat_ArmorSecondary", (0.135, 0.165, 0.215), 0.34, 0.82,
            surface="brushed_metal",
        ),
        "rubber": material(
            "Mat_Rubber", (0.016, 0.018, 0.024), 0.86, 0.05,
            surface="dark_matte",
        ),
        # Team optic: tinted per team in Three.js (cobalt/crimson).
        "optic": material(
            "Mat_TeamOptic",
            (0.62, 0.92, 1.0),
            0.16,
            0.15,
            (0.42, 0.88, 1.0),
            3.0,
            surface="optic_grid",
        ),
        "visor": material(
            "Mat_VisorDark", (0.018, 0.028, 0.04), 0.12, 0.9,
            surface="optic_dark",
        ),
        "weapon": material(
            "Mat_WeaponMetal", (0.19, 0.22, 0.27), 0.24, 0.92,
            surface="brushed_metal",
        ),
        "energy": material(
            "Mat_EnergyCore",
            (1.0, 0.66, 0.22),
            0.14,
            0.35,
            (1.0, 0.55, 0.12),
            3.2,
            surface="energy_core",
        ),
        "arena": material(
            "Mat_ArenaDeck", (0.075, 0.09, 0.12), 0.52, 0.55,
            surface="tactical_panel",
        ),
        "arena_dark": material(
            "Mat_ArenaPlinth", (0.035, 0.043, 0.058), 0.8, 0.3,
            surface="dark_matte",
        ),
        "arena_trim": material(
            "Mat_ArenaTrim",
            (0.95, 0.62, 0.05),
            0.22,
            0.25,
            (0.98, 0.55, 0.05),
            2.2,
            surface="hazard_trim",
        ),
        "arena_cyan": material(
            "Mat_ArenaCyan",
            (0.2, 0.82, 1.0),
            0.16,
            0.3,
            (0.05, 0.7, 0.95),
            2.6,
            surface="optic_cyan",
        ),
        "arena_rose": material(
            "Mat_ArenaRose",
            (1.0, 0.44, 0.52),
            0.16,
            0.3,
            (0.95, 0.2, 0.35),
            2.6,
            surface="optic_rose",
        ),
    }


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------
# Texture density in UV tiles per metre, tuned per material so weave/panels
# read at the right scale on tiny rifle parts and 4 m cover walls alike.
_UV_SCALE_BY_MATERIAL = {
    "Mat_ArmorPrimary": 3.0,
    "Mat_ArmorSecondary": 2.0,
    "Mat_WeaponMetal": 2.5,
    "Mat_TeamOptic": 2.0,
    "Mat_VisorDark": 1.5,
    "Mat_Rubber": 3.0,
    "Mat_ArenaDeck": 1.0,
    "Mat_ArenaPlinth": 1.0,
    "Mat_ArenaTrim": 1.0,
    "Mat_ModuleTrim": 1.0,
    "Mat_EnergyCore": 1.5,
    "Mat_ArenaCyan": 2.0,
    "Mat_ArenaRose": 2.0,
}


def _box_project_uvs(mesh, scale):
    """Deterministic per-face box projection (1 UV unit = 1/scale metres)."""
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    loops = mesh.loops
    verts = mesh.vertices

    for poly in mesh.polygons:
        normal = poly.normal
        ax, ay, az = abs(normal.x), abs(normal.y), abs(normal.z)
        for loop_index in poly.loop_indices:
            co = verts[loops[loop_index].vertex_index].co
            if az >= ax and az >= ay:
                u, v = co.x, co.y
            elif ax >= ay:
                u, v = co.y, co.z
            else:
                u, v = co.x, co.z
            uv_layer[loop_index].uv = (u * scale + 0.5, v * scale + 0.5)


def _finish(obj, mat, parent, bevel_width, segments):
    if mat is not None:
        obj.data.materials.append(mat)
    obj.data.update()
    _box_project_uvs(obj.data, _UV_SCALE_BY_MATERIAL.get(mat.name if mat else "", 2.0))
    for poly in obj.data.polygons:
        poly.use_smooth = False
    if parent is not None:
        obj.parent = parent
    if bevel_width > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel_width
        mod.segments = segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(40.0)
    return obj


def _new_mesh_object(name, bm, location, rotation):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(location)
    obj.rotation_euler = rotation
    bpy.context.scene.collection.objects.link(obj)
    return obj


def box(
    name,
    size,
    location=(0, 0, 0),
    rotation=(0, 0, 0),
    mat=None,
    parent=None,
    bevel=0.012,
    segments=1,
):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    obj = _new_mesh_object(name, bm, location, rotation)
    return _finish(obj, mat, parent, bevel, segments)


def poly(name, verts, faces, location=(0, 0, 0), rotation=(0, 0, 0), mat=None,
         parent=None, bevel=0.012, segments=1):
    bm = bmesh.new()
    bm_verts = [bm.verts.new(Vector(v)) for v in verts]
    bm.verts.ensure_lookup_table()
    for face in faces:
        try:
            bm.faces.new([bm_verts[i] for i in face])
        except ValueError:
            pass
    bm.faces.ensure_lookup_table()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = _new_mesh_object(name, bm, location, rotation)
    return _finish(obj, mat, parent, bevel, segments)


def tapered_box(name, size_bottom, size_top, z0, z1, location=(0, 0, 0),
                mat=None, parent=None, bevel=0.012):
    """A box whose top face can be wider/narrower and deeper/shallower than the
    bottom face. Local Z spans z0..z1 (before object location)."""
    wb, db = size_bottom
    wt, dt = size_top
    verts = [
        (-wb / 2, -db / 2, z0),
        (wb / 2, -db / 2, z0),
        (wb / 2, db / 2, z0),
        (-wb / 2, db / 2, z0),
        (-wt / 2, -dt / 2, z1),
        (wt / 2, -dt / 2, z1),
        (wt / 2, dt / 2, z1),
        (-wt / 2, dt / 2, z1),
    ]
    faces = [
        (0, 1, 2, 3),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    ]
    return poly(name, verts, faces, location, mat=mat, parent=parent, bevel=bevel)


def cylinder(name, radius, depth, location=(0, 0, 0), rotation=(0, 0, 0),
             segments=12, mat=None, parent=None, bevel=0.0, radius_top=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius if radius_top is None else radius_top,
        depth=depth,
    )
    obj = _new_mesh_object(name, bm, location, rotation)
    smooth = segments > 8
    obj = _finish(obj, mat, parent, bevel, 1)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj


def torus(name, major_radius, minor_radius, location=(0, 0, 0),
          rotation=(0, 0, 0), mat=None, parent=None, major_segments=20,
          minor_segments=6):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_radius,
        minor_radius=minor_radius,
        major_segments=major_segments,
        minor_segments=minor_segments,
        location=location,
        rotation=rotation,
    )
    obj = bpy.context.object
    obj.name = name
    if parent is not None:
        obj.parent = parent
    if mat is not None:
        obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def octahedron(name, radius, location=(0, 0, 0), rotation=(0, 0, 0), mat=None,
               parent=None):
    r = radius
    verts = [(0, 0, -r), (0, 0, r), (r, 0, 0), (0, r, 0), (-r, 0, 0), (0, -r, 0)]
    faces = [
        (0, 2, 3), (0, 3, 4), (0, 4, 5), (0, 5, 2),
        (1, 3, 2), (1, 4, 3), (1, 5, 4), (1, 2, 5),
    ]
    obj = poly(name, verts, faces, location, rotation, mat=mat, parent=parent, bevel=0.0)
    for p in obj.data.polygons:
        p.use_smooth = False
    return obj


def empty(name, location=(0, 0, 0), rotation=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = 0.12
    obj.location = Vector(location)
    obj.rotation_euler = rotation
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


# ---------------------------------------------------------------------------
# Export / reporting
# ---------------------------------------------------------------------------
def report_tris(label):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        mesh.calc_loop_triangles()
        total += len(mesh.loop_triangles)
        evaluated.to_mesh_clear()
    print(f"[TRIS] {label}: {total}")
    return total


def export_glb(filename, label=None):
    os.makedirs(MODELS_DIR, exist_ok=True)
    path = os.path.join(MODELS_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_cameras=False,
        export_lights=False,
        use_selection=False,
    )
    size = os.path.getsize(path)
    print(f"[EXPORT] {path} ({size} bytes)")
    if label:
        report_tris(label)
    return path
