"""Deterministic numpy PBR surface synthesis for Prism Arena assets.

glTF only carries image textures, so every pattern here is rasterised into
512x512 ``bpy.data.images`` (packed into the .glb) and wired to the Principled
BSDF through image texture nodes:

    albedo  -> Base Color          (sRGB, 8-bit)
    detail  -> Roughness           (Non-Color)
    height  -> Normal Map node     (Non-Color, tangent space)

Surfaces are authored in sRGB space because generated 8-bit images store the
pixel values verbatim. All patterns are generated with numpy (no Cycles bake),
so a full asset set builds in a few seconds.
"""

import numpy as np

import bpy
from numpy.lib.stride_tricks import sliding_window_view

RES = 512


# ---------------------------------------------------------------------------
# numpy helpers
# ---------------------------------------------------------------------------
def _upsample(grid, res: int = RES):
    """Bilinearly (and periodically) upsample a square grid to res x res."""
    n = grid.shape[0]
    xs = np.arange(res, dtype=np.float32) * (n / res)
    x0 = np.floor(xs).astype(np.int32) % n
    x1 = (x0 + 1) % n
    fx = (xs - np.floor(xs)).astype(np.float32)
    rows = grid[:, x0] * (1.0 - fx) + grid[:, x1] * fx  # (n, res)

    y0 = np.floor(xs).astype(np.int32) % n
    y1 = (y0 + 1) % n
    fy = (xs - np.floor(xs)).astype(np.float32)[:, None]
    return rows[y0, :] * (1.0 - fy) + rows[y1, :] * fy


def _blur(a, radius: int = 1, passes: int = 2):
    """Periodic box blur (two passes approximate a gaussian)."""
    if radius < 1:
        return a
    k = radius * 2 + 1
    out = a
    for _ in range(passes):
        p = np.pad(out, ((radius, radius), (0, 0)), mode="wrap")
        out = sliding_window_view(p, k, axis=0).mean(axis=-1)
        p = np.pad(out, ((0, 0), (radius, radius)), mode="wrap")
        out = sliding_window_view(p, k, axis=1).mean(axis=-1)
    return out


def _noise(cells: int, seed: int, blur: int = 0):
    rng = np.random.default_rng(seed)
    grid = rng.random((cells, cells)).astype(np.float32)
    out = _upsample(grid)
    if blur:
        out = _blur(out, blur, passes=2)
    lo = float(out.min())
    hi = float(out.max())
    return (out - lo) / max(hi - lo, 1e-6)


def _grey(v):
    return np.repeat(v[..., None], 3, axis=-1)


def _normal(height, strength: float = 2.0):
    """Tangent-space normal map from a tiling height field."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(height)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack(
        [nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5],
        axis=-1,
    ).astype(np.float32)


def _grid(res: int = RES):
    return np.mgrid[0:res, 0:res].astype(np.float32)


def _quantize(a, levels: int = 40):
    """Posterise detail maps: keeps PNG entropy (and .glb size) low."""
    return np.round(np.clip(a, 0.0, 1.0) * (levels - 1)) / (levels - 1)


# ---------------------------------------------------------------------------
# Surface builders  (all return linear-light-independent sRGB albedo,
# grayscale roughness and RGB tangent normal arrays)
# ---------------------------------------------------------------------------
def _hex_carbon():
    """Anodized obsidian hex weave with matt/satin roughness contrast."""
    res = RES
    cells = 12
    radius = res / (1.5 * cells)
    sx = 1.5 * radius
    sy = np.sqrt(3.0) * radius
    yy, xx = _grid()

    col_est = np.floor(xx / sx).astype(np.int32)
    row_est = np.floor(yy / sy).astype(np.int32)
    best = np.full((res, res), 1e9, dtype=np.float32)
    shade = np.zeros((res, res), dtype=np.float32)

    for dc in (-1, 0, 1, 2):
        col = col_est + dc
        cx = col * sx
        for dr in (-1, 0, 1):
            row = row_est + dr
            cy = (row + 0.5 * (col & 1)) * sy
            d2 = (xx - cx) ** 2 + (yy - cy) ** 2
            mask = d2 < best
            best[mask] = d2[mask]
            cell_hash = ((col * 92821) ^ (row * 68917)) & 1023
            shade[mask] = cell_hash[mask] / 1023.0

    dist = np.sqrt(best)
    inradius = radius * 0.8660254
    edge = np.clip((dist - (inradius - 2.2)) / 2.2, 0.0, 1.0)
    grain = _noise(32, seed=2, blur=2)

    base = np.array([0.090, 0.118, 0.168], dtype=np.float32)
    seam = np.array([0.235, 0.310, 0.430], dtype=np.float32)

    alb = base[None, None, :] * (0.9 + 0.2 * shade[..., None])
    e = (0.55 * edge)[..., None]
    alb = alb * (1.0 - e) + seam[None, None, :] * e
    alb *= (0.96 + 0.08 * grain[..., None])

    rough = 0.72 - 0.24 * edge + 0.06 * (shade - 0.5) + 0.02 * grain
    height = 1.0 - 0.95 * edge + 0.06 * (1.0 - shade)
    return (
        _quantize(alb, 48).astype(np.float32),
        _grey(_quantize(np.clip(rough, 0.45, 0.78), 32)),
        _normal(height, 2.6),
    )


def _brushed_metal():
    """Directional horizontal micro-brush with anisotropic sheen."""
    res = RES
    rng = np.random.default_rng(11)
    rows = rng.random((res, 1)).astype(np.float32).repeat(res, axis=1)
    band = _noise(24, seed=12, blur=2)
    streak = 0.45 * rows + 0.55 * band
    streak = (streak - float(streak.min())) / max(float(streak.max() - streak.min()), 1e-6)

    alb = np.array([0.225, 0.258, 0.315], dtype=np.float32)[None, None, :] * (
        0.78 + 0.40 * streak[..., None]
    )

    # Sparse long brush scratches.
    for _ in range(14):
        y = int(rng.integers(0, res))
        x0 = int(rng.integers(0, res))
        length = int(rng.integers(res // 6, res))
        xs = (np.arange(length) + x0) % res
        alb[y, xs] = np.minimum(1.0, alb[y, xs] * 1.3)

    rough = 0.20 + 0.22 * (1.0 - streak)
    height = 0.5 + 0.22 * streak
    return (
        _quantize(alb, 48).astype(np.float32),
        _grey(_quantize(np.clip(rough, 0.18, 0.42), 32)),
        _normal(height, 0.9),
    )


def _tactical_panel():
    """Ribbed architectural plate seams with corner bolts and edge wear."""
    res = RES
    yy, xx = _grid()
    panel = 128.0
    gx = xx % panel
    gy = yy % panel
    seam = ((gx < 2.0) | (gy < 2.0)).astype(np.float32)

    dx = np.minimum(gx, panel - gx)
    dy = np.minimum(gy, panel - gy)
    bolt = ((dx - 7.0) ** 2 + (dy - 7.0) ** 2 < 18.0).astype(np.float32)
    rib = ((((xx + yy) % 16.0) < 2.0) & (seam < 0.5)).astype(np.float32)

    panel_id = np.floor(xx / panel).astype(np.int32) * 7 + np.floor(yy / panel).astype(np.int32)
    panel_shade = ((panel_id * 37) % 251) / 251.0
    grain = _noise(32, seed=21, blur=2)

    alb = np.array([0.098, 0.130, 0.176], dtype=np.float32)[None, None, :]
    alb = alb * (0.86 + 0.26 * panel_shade[..., None]) * (0.9 + 0.2 * grain[..., None])
    alb = alb * (1.0 - 0.72 * seam[..., None])
    alb = alb + np.array([0.030, 0.042, 0.055], dtype=np.float32)[None, None, :] * rib[..., None]
    bolt_col = np.array([0.30, 0.35, 0.42], dtype=np.float32)[None, None, :]
    alb = alb * (1.0 - bolt[..., None]) + bolt_col * bolt[..., None]

    rough = 0.58 - 0.18 * seam - 0.28 * bolt + 0.03 * grain
    height = 1.0 - 0.85 * seam + 0.10 * rib + 0.65 * bolt
    return (
        _quantize(alb, 48).astype(np.float32),
        _grey(_quantize(np.clip(rough, 0.35, 0.8), 32)),
        _normal(height, 2.0),
    )


def _hazard_trim():
    """Etched metallic bands with amber hazard lines and crisp roughness."""
    res = RES
    yy, xx = _grid()
    period = 64.0
    pos = yy % period
    dash = (((xx // 18).astype(np.int32) % 4) != 3).astype(np.float32)
    amber = ((pos < 3.0).astype(np.float32)) * dash
    groove = (((pos >= 4.0) & (pos < 6.5)).astype(np.float32)) * dash
    grain = _noise(24, seed=31, blur=2)

    base = np.array([0.150, 0.125, 0.090], dtype=np.float32)
    alb = base[None, None, :] * (0.84 + 0.30 * grain[..., None])
    amber_col = np.array([0.965, 0.560, 0.050], dtype=np.float32)
    alb = alb * (1.0 - amber[..., None]) + amber_col[None, None, :] * amber[..., None]
    alb = alb * (1.0 - 0.55 * groove[..., None])

    rough = 0.62 - 0.40 * amber + 0.12 * groove + 0.02 * grain
    height = 0.5 + 0.42 * amber - 0.50 * groove
    return (
        _quantize(alb, 48).astype(np.float32),
        _grey(_quantize(np.clip(rough, 0.18, 0.8), 32)),
        _normal(height, 1.8),
    )


def _optic_grid():
    """Near-white conductive grid so team color tinting stays intact."""
    res = RES
    yy, xx = _grid()
    period = 64.0
    line = (((xx % period) < 1.5) | ((yy % period) < 1.5)).astype(np.float32)
    cx = (xx % period) - period * 0.5
    cy = (yy % period) - period * 0.5
    dot = ((cx * cx + cy * cy) < 12.0).astype(np.float32)
    micro = _noise(32, seed=41, blur=2)

    alb = np.full((res, res, 3), 0.92, dtype=np.float32)
    alb *= 1.0 - 0.20 * line[..., None]
    alb += 0.02 * micro[..., None]
    alb = np.clip(alb, 0.5, 1.0)

    rough = 0.30 - 0.14 * line + 0.02 * micro
    height = 0.5 - 0.35 * line + 0.25 * dot
    return (
        _quantize(alb, 32).astype(np.float32),
        _grey(_quantize(np.clip(rough, 0.16, 0.42), 32)),
        _normal(height, 1.4),
    )


def _dark_matte():
    """Soft rubber / plinth mottling with a fine woven grip pattern."""
    yy, xx = _grid()
    coarse = _noise(20, seed=52, blur=3)
    twill = 0.5 + 0.5 * np.sin((xx + yy) * (2.0 * np.pi / 12.0))

    base = np.array([0.070, 0.080, 0.098], dtype=np.float32)
    alb = base[None, None, :] * (0.82 + 0.30 * coarse[..., None] + 0.05 * twill[..., None])
    rough = 0.80 - 0.08 * coarse - 0.03 * twill
    height = 0.5 + 0.20 * coarse + 0.05 * twill
    return (
        _quantize(alb, 32).astype(np.float32),
        _grey(_quantize(np.clip(rough, 0.66, 0.9), 32)),
        _normal(height, 1.0),
    )


def _energy_core():
    """Faceted amber energy crystal with crisp facet highlights."""
    res = RES
    yy, xx = _grid()
    ang = np.arctan2(yy - res * 0.5, xx - res * 0.5)
    facets = np.abs(np.sin(ang * 5.0))
    grain = _noise(16, seed=61, blur=3)

    base = np.array([0.62, 0.30, 0.035], dtype=np.float32)
    hot = np.array([1.0, 0.72, 0.12], dtype=np.float32)
    alb = base[None, None, :] * (0.80 + 0.35 * grain[..., None])
    alb = alb + hot[None, None, :] * (0.25 * facets[..., None])

    rough = 0.24 - 0.10 * facets + 0.02 * grain
    height = 0.5 + 0.25 * facets
    return (
        _quantize(alb, 48).astype(np.float32),
        _grey(_quantize(np.clip(rough, 0.12, 0.4), 32)),
        _normal(height, 1.6),
    )


_BUILDERS = {
    "hex_carbon": _hex_carbon,
    "brushed_metal": _brushed_metal,
    "tactical_panel": _tactical_panel,
    "hazard_trim": _hazard_trim,
    "optic_grid": _optic_grid,
    "dark_matte": _dark_matte,
    "energy_core": _energy_core,
}

# Hue variants share the optic grid's roughness/normal images and only add a
# tinted albedo (glTF baseColorFactor is forced to white when a map is linked,
# so the color has to live in the texture).
_OPTIC_TINTS = {
    "optic_dark": (0.075, 0.105, 0.150),
    "optic_cyan": (0.235, 0.825, 1.000),
    "optic_rose": (1.000, 0.440, 0.520),
}

_CACHE = {}
_ARRAYS = {}


def clear_cache() -> None:
    """Drop cached images after bpy.ops.wm.read_factory_settings()."""
    _CACHE.clear()
    _ARRAYS.clear()


# ---------------------------------------------------------------------------
# Blender image / shader wiring
# ---------------------------------------------------------------------------
def _image(name: str, rgb, colorspace: str):
    height, width = rgb.shape[:2]
    img = bpy.data.images.new(name, width=width, height=height, alpha=False)
    img.colorspace_settings.name = colorspace
    pixels = np.ones((height, width, 4), dtype=np.float32)
    pixels[..., :3] = np.clip(rgb, 0.0, 1.0)
    img.pixels.foreach_set(pixels.ravel())
    img.pack()
    return img


def get_surface(key: str):
    if key in _CACHE:
        return _CACHE[key]

    if key in _OPTIC_TINTS:
        base = get_surface("optic_grid")
        albedo = _ARRAYS["optic_grid"][0] * np.array(
            _OPTIC_TINTS[key], dtype=np.float32
        )[None, None, :]
        _CACHE[key] = {
            "albedo": _image(f"TEX_{key}_BaseColor", np.clip(albedo, 0, 1), "sRGB"),
            "roughness": base["roughness"],
            "normal": base["normal"],
        }
        return _CACHE[key]

    if key not in _BUILDERS:
        raise KeyError(f"unknown surface '{key}'")

    albedo, roughness, normal = _BUILDERS[key]()
    _ARRAYS[key] = (albedo, roughness, normal)
    _CACHE[key] = {
        "albedo": _image(f"TEX_{key}_BaseColor", albedo, "sRGB"),
        "roughness": _image(f"TEX_{key}_Roughness", roughness, "Non-Color"),
        "normal": _image(f"TEX_{key}_Normal", normal, "Non-Color"),
    }
    return _CACHE[key]


def wire_surface(mat, key: str, neutral_base: bool = True) -> None:
    """Connect generated image textures to a Principled BSDF material."""
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    if bsdf is None:
        return

    surface = get_surface(key)

    base = nodes.new("ShaderNodeTexImage")
    base.name = f"{key}_BaseColor"
    base.label = "Base Color"
    base.image = surface["albedo"]
    links.new(base.outputs["Color"], bsdf.inputs["Base Color"])

    rough = nodes.new("ShaderNodeTexImage")
    rough.name = f"{key}_Roughness"
    rough.label = "Roughness"
    rough.image = surface["roughness"]
    links.new(rough.outputs["Color"], bsdf.inputs["Roughness"])

    normal_tex = nodes.new("ShaderNodeTexImage")
    normal_tex.name = f"{key}_Normal"
    normal_tex.label = "Normal"
    normal_tex.image = surface["normal"]
    normal_map = nodes.new("ShaderNodeNormalMap")
    normal_map.name = f"{key}_NormalMap"
    normal_map.inputs["Strength"].default_value = 1.0
    links.new(normal_tex.outputs["Color"], normal_map.inputs["Color"])
    links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])

    # glTF baseColorFactor multiplies the albedo texture; whiten it where the
    # texture carries the full color so the map is not crushed.
    if neutral_base:
        bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
