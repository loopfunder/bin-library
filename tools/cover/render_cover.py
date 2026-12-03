import os
import math
import subprocess
import bpy
import bmesh
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
STL_DIR = os.path.join(SCRIPT_DIR, "stl")
SHOTS_DIR = os.path.join(REPO_ROOT, "shots")
os.makedirs(SHOTS_DIR, exist_ok=True)

# Ensure STLs exist using the repo's own geometry/mesh exporter
subprocess.run(["node", os.path.join(SCRIPT_DIR, "export_stls.mjs")], check=True)

# Reset scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# Render engine: Cycles on Metal GPU (fallback CPU if unavailable)
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    has_gpu = False
    for d in prefs.devices:
        if d.type == "METAL":
            d.use = True
            has_gpu = True
        else:
            d.use = False
    scene.cycles.device = "GPU" if has_gpu else "CPU"
except Exception:
    scene.cycles.device = "CPU"

scene.cycles.samples = 160
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 8
scene.cycles.diffuse_bounces = 4
scene.cycles.glossy_bounces = 4
scene.cycles.transmission_bounces = 4

# Color management: AgX for crisp, photographic tones
scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    scene.view_settings.look = "None"
scene.view_settings.exposure = -0.55

scene.render.resolution_x = 1600
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 94

# Units: 1 Blender unit = 1 meter (STL coordinates are in mm -> scale 0.001)
SCALE = 0.001
PITCH = 42.0 * SCALE  # 0.042 m


def srgb_to_linear(hex_str):
    h = hex_str.lstrip("#")
    r, g, b = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    def conv(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (conv(r), conv(g), conv(b), 1.0)


def make_pla_material(name, hex_color, roughness=0.46):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = srgb_to_linear(hex_color)
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.35
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.06
        bsdf.inputs["Coat Roughness"].default_value = 0.35

    # Subtle 3D-printed FDM horizontal layer lines + gentle micro-grain
    texcoord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.0, 1.0, 1.0)
    nt.links.new(texcoord.outputs["Object"], mapping.inputs["Vector"])

    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "Z"
    wave.wave_profile = "SIN"
    wave.inputs["Scale"].default_value = 90.0  # fine 0.2mm-ish printed layers
    wave.inputs["Distortion"].default_value = 0.4
    wave.inputs["Detail"].default_value = 1.0
    nt.links.new(mapping.outputs["Vector"], wave.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 260.0
    noise.inputs["Detail"].default_value = 4.0
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    mix_b = nt.nodes.new("ShaderNodeMix")
    mix_b.data_type = "FLOAT"
    mix_b.inputs["Factor"].default_value = 0.35
    nt.links.new(wave.outputs["Fac"], mix_b.inputs["A"])
    nt.links.new(noise.outputs["Fac"], mix_b.inputs["B"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.045
    bump.inputs["Distance"].default_value = 0.00025
    nt.links.new(mix_b.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # Slight roughness variation
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.inputs["To Min"].default_value = roughness - 0.05
    ramp.inputs["To Max"].default_value = roughness + 0.06
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Value"])
    nt.links.new(ramp.outputs["Result"], bsdf.inputs["Roughness"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_wood_material(name, col_a, col_b, scale_x=4.0, scale_y=32.0, roughness=0.52):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    texcoord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (scale_x, scale_y, 8.0)
    nt.links.new(texcoord.outputs["Object"], mapping.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.2
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.62
    noise.inputs["Distortion"].default_value = 1.6
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.inputs["Scale"].default_value = 2.6
    wave.inputs["Distortion"].default_value = 4.5
    wave.inputs["Detail"].default_value = 4.0
    nt.links.new(mapping.outputs["Vector"], wave.inputs["Vector"])

    mix_f = nt.nodes.new("ShaderNodeMix")
    mix_f.data_type = "FLOAT"
    mix_f.inputs["Factor"].default_value = 0.45
    nt.links.new(wave.outputs["Fac"], mix_f.inputs["A"])
    nt.links.new(noise.outputs["Fac"], mix_f.inputs["B"])

    col = nt.nodes.new("ShaderNodeMix")
    col.data_type = "RGBA"
    col.inputs["A"].default_value = srgb_to_linear(col_a)
    col.inputs["B"].default_value = srgb_to_linear(col_b)
    nt.links.new(mix_f.outputs["Result"], col.inputs["Factor"])
    nt.links.new(col.outputs["Result"], bsdf.inputs["Base Color"])

    rmap = nt.nodes.new("ShaderNodeMapRange")
    rmap.inputs["To Min"].default_value = roughness - 0.1
    rmap.inputs["To Max"].default_value = roughness + 0.12
    nt.links.new(mix_f.outputs["Result"], rmap.inputs["Value"])
    nt.links.new(rmap.outputs["Result"], bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.0005
    nt.links.new(mix_f.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_metal_material(name, hex_color, roughness=0.26, metallic=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = srgb_to_linear(hex_color)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def import_bin(bin_id, col, row, rot_z_deg, mat, z_base, extra_offset=(0.0, 0.0, 0.0)):
    stl_path = os.path.join(STL_DIR, f"{bin_id}.stl")
    bpy.ops.wm.stl_import(filepath=stl_path, global_scale=SCALE)
    obj = bpy.context.active_object
    obj.name = f"bin_{bin_id}"
    # Add subtle bevel/edge normal smoothing via weighted normals + tiny edge bevel where clean
    bpy.ops.object.shade_flat()
    obj.data.materials.append(mat)
    # Place on grid
    x = col * PITCH + extra_offset[0]
    y = row * PITCH + extra_offset[1]
    z = z_base + extra_offset[2]
    obj.location = (x, y, z)
    obj.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    return obj


def add_box(name, size, loc, mat, bevel=0.0012):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 3
    obj.data.materials.append(mat)
    return obj


# Materials
mat_bench = make_wood_material("OakBench", "#6A482B", "#462C17", scale_x=3.0, scale_y=22.0, roughness=0.44)
mat_birch = make_wood_material("BirchDrawer", "#C9A676", "#A6804F", scale_x=4.5, scale_y=26.0, roughness=0.46)
mat_drawer_floor = make_wood_material("DrawerFloor", "#A8875B", "#8B6C43", scale_x=4.5, scale_y=20.0, roughness=0.56)
mat_grid_base = make_pla_material("GridBaseCharcoal", "#2A2F33", roughness=0.50)

mat_terracotta = make_pla_material("PLA_Terracotta", "#B84A2C", roughness=0.44)
mat_sage = make_pla_material("PLA_Sage", "#446B53", roughness=0.46)
mat_slate = make_pla_material("PLA_SlateBlue", "#2E526E", roughness=0.45)
mat_ochre = make_pla_material("PLA_Ochre", "#C48622", roughness=0.45)
mat_ivory = make_pla_material("PLA_Ivory", "#D5CCB8", roughness=0.48)
mat_teal = make_pla_material("PLA_Teal", "#275E61", roughness=0.45)

mat_brass = make_metal_material("Brass", "#D6A84A", roughness=0.22)
mat_steel = make_metal_material("Steel", "#B8BFC6", roughness=0.25)
mat_dark_steel = make_metal_material("DarkSteel", "#2F343A", roughness=0.34)
mat_copper = make_metal_material("Copper", "#CC7248", roughness=0.24)

# Workbench surface (large oak butcher-block table)
add_box("Workbench", (1.2, 0.9, 0.04), (0.08, 0.08, -0.02), mat_bench, bevel=0.002)
# Soft matte plaster workshop backdrop wall far behind
mat_wall = bpy.data.materials.new("StudioWall")
mat_wall.use_nodes = True
mat_wall.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = srgb_to_linear("#DED8CC")
mat_wall.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.85
add_box("BackWall", (1.6, 0.02, 0.9), (0.08, 0.52, 0.42), mat_wall, bevel=0.0)

# Wooden workshop drawer (4x3 grid interior = 168mm x 126mm + 3mm clearance)
inner_w = 4 * PITCH + 0.003
inner_d = 3 * PITCH + 0.003
wall_t = 0.011
wall_h = 0.043
floor_t = 0.007
drawer_cx = inner_w / 2.0 - 0.0015
drawer_cy = inner_d / 2.0 - 0.0015

# Drawer bottom & sides
add_box("DrawerBottom", (inner_w + 2 * wall_t, inner_d + 2 * wall_t, floor_t), (drawer_cx, drawer_cy, floor_t / 2.0), mat_drawer_floor, bevel=0.0008)
# Back, front, left, right walls
add_box("DrawerBack", (inner_w + 2 * wall_t, wall_t, wall_h), (drawer_cx, inner_d + wall_t / 2.0 - 0.0015, wall_h / 2.0), mat_birch, bevel=0.0012)
add_box("DrawerFront", (inner_w + 2 * wall_t, wall_t, wall_h * 0.88), (drawer_cx, -wall_t / 2.0 - 0.0015, wall_h * 0.44), mat_birch, bevel=0.0012)
add_box("DrawerLeft", (wall_t, inner_d, wall_h), (-wall_t / 2.0 - 0.0015, drawer_cy, wall_h / 2.0), mat_birch, bevel=0.0012)
add_box("DrawerRight", (wall_t, inner_d, wall_h), (inner_w + wall_t / 2.0 - 0.0015, drawer_cy, wall_h / 2.0), mat_birch, bevel=0.0012)

# Subtle dark steel pull handle on front of drawer
add_box("DrawerPull", (0.056, 0.006, 0.006), (drawer_cx, -wall_t - 0.008, wall_h * 0.50), mat_dark_steel, bevel=0.0012)
add_box("DrawerPullPostL", (0.006, 0.009, 0.006), (drawer_cx - 0.022, -wall_t - 0.003, wall_h * 0.50), mat_dark_steel, bevel=0.0006)
add_box("DrawerPullPostR", (0.006, 0.009, 0.006), (drawer_cx + 0.022, -wall_t - 0.003, wall_h * 0.50), mat_dark_steel, bevel=0.0006)

# Modular charcoal baseplate ribs inside the drawer floor
base_z = floor_t
bar_h = 0.0046
bar_w = 0.0036
for i in range(5):
    add_box(f"GridBarX_{i}", (bar_w, inner_d - 0.001, bar_h), (i * PITCH - 0.0005, drawer_cy, base_z + bar_h / 2.0), mat_grid_base, bevel=0.0005)
for j in range(4):
    add_box(f"GridBarY_{j}", (inner_w - 0.001, bar_w, bar_h), (drawer_cx, j * PITCH - 0.0005, base_z + bar_h / 2.0), mat_grid_base, bevel=0.0005)

# Import the 5 accepted bins neatly into the 4x3 drawer + 6th accepted bin resting on the workbench!
# b028 (3x2, h=5, Wheelhouse Service Tray, ~sol-seed-c): cols 0..2, rows 1..2
import_bin("b028", 0, 1, 0, mat_terracotta, base_z)
# b015 (2x1, h=3, Chalk and Spring, ~sol-seed-c): cols 0..1, row 0
import_bin("b015", 0, 0, 0, mat_sage, base_z)
# b022 (2x1, h=3, Fine Point Landing, ~sol-seed-c): cols 2..3, row 0
import_bin("b022", 2, 0, 0, mat_slate, base_z)
# b005 (1x1, h=3, Wiring Bench Clip Well, ~wren-refill-a): col 3, row 2
import_bin("b005", 3, 2, 0, mat_ochre, base_z)
# b004 (1x1, h=2, Finch Shim Canoe, ~sol-seed-c): col 3, row 1
import_bin("b004", 3, 1, 0, mat_ivory, base_z)

# b006 (1x1, h=2, Moonwell Button Dish, ~sol-seed-c): resting on the workbench beside the drawer
b006 = import_bin("b006", 0, 0, -18, mat_teal, 0.0, extra_offset=(inner_w + 0.028, 0.036, 0.0))

# Realistic workshop hardware tucked naturally into pockets (zero text!)
def add_washer(name, loc, r_out, r_in, h, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=r_out, depth=h, location=loc, rotation=rot)
    outer = bpy.context.active_object
    outer.name = name
    # Create hollow washer via bmesh annulus
    bm = bmesh.new()
    segs = 32
    top_out, top_in, bot_out, bot_in = [], [], [], []
    for k in range(segs):
        ang = 2.0 * math.pi * k / segs
        ca, sa = math.cos(ang), math.sin(ang)
        top_out.append(bm.verts.new((r_out * ca, r_out * sa, h / 2)))
        top_in.append(bm.verts.new((r_in * ca, r_in * sa, h / 2)))
        bot_out.append(bm.verts.new((r_out * ca, r_out * sa, -h / 2)))
        bot_in.append(bm.verts.new((r_in * ca, r_in * sa, -h / 2)))
    for k in range(segs):
        kn = (k + 1) % segs
        bm.faces.new((top_out[k], top_out[kn], top_in[kn], top_in[k]))
        bm.faces.new((bot_in[k], bot_in[kn], bot_out[kn], bot_out[k]))
        bm.faces.new((bot_out[k], bot_out[kn], top_out[kn], top_out[k]))
        bm.faces.new((top_in[k], top_in[kn], bot_in[kn], bot_in[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(outer.data)
    bm.free()
    outer.data.materials.append(mat)
    return outer


# Brass washers inside b004 (Finch Shim Canoe at col 3, row 1: x in [0.126..0.167], y in [0.042..0.083], floor z = base_z + 0.007)
b004_floor = base_z + (14.0 - 7.0) * SCALE
for idx, (dx, dy, dz, rx, ry) in enumerate([
    (0.017, 0.020, 0.0009, 0.0, 0.0),
    (0.024, 0.024, 0.0009, 0.0, 0.0),
    (0.020, 0.021, 0.0024, 0.14, -0.08),
    (0.015, 0.026, 0.0022, -0.1, 0.12),
    (0.026, 0.017, 0.0009, 0.0, 0.0),
]):
    add_washer(f"Washer_{idx}", (3 * PITCH + dx, 1 * PITCH + dy, b004_floor + dz), 0.0048, 0.0021, 0.0014, mat_brass, (rx, ry, idx * 0.7))

# Copper & brass ferrules / sleeves inside b028 (Wheelhouse Service Tray, col 0..2, row 1..2)
# Long top pocket of b028: x=5.5..119.8mm, y=3.4..22.3mm, depth=22.4mm -> floor = 35 - 22.4 = 12.6mm
b028_long_floor = base_z + (35.0 - 22.4) * SCALE
# A steel driver / hex tool resting in the long pocket
bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.0032, depth=0.088, location=(0.062, PITCH + 0.013, b028_long_floor + 0.0035), rotation=(0, math.pi / 2, 0.04))
hex_shaft = bpy.context.active_object
hex_shaft.name = "HexTool"
hex_shaft.data.materials.append(mat_dark_steel)

# Short copper ferrules in b028 small pocket (x=75.1..95.1mm, y=25.6..49.9mm, depth=11.0mm -> floor=24.0mm)
b028_sm_floor = base_z + (35.0 - 11.0) * SCALE
for idx, (dx, dy, rz) in enumerate([
    (0.082, 0.034, 0.2),
    (0.088, 0.039, 1.1),
    (0.084, 0.043, -0.4),
]):
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.0032, depth=0.011, location=(dx, PITCH + dy, b028_sm_floor + 0.0033), rotation=(math.pi / 2, 0, rz))
    c = bpy.context.active_object
    c.name = f"Ferrule_{idx}"
    c.data.materials.append(mat_copper if idx != 1 else mat_brass)

# Stainless steel hex nuts inside b022 (col 2..3, row 0, height=21mm)
b022_floor = base_z + 0.0085
for idx, (dx, dy) in enumerate([(0.016, 0.020), (0.025, 0.024), (0.042, 0.018), (0.050, 0.023)]):
    add_washer(f"SteelNut_{idx}", (2 * PITCH + dx, dy, b022_floor + 0.0022), 0.0046, 0.0022, 0.0038, mat_steel, (0, 0, idx * 0.5))

# Brass & steel buttons/washers in b006 (Moonwell Button Dish on workbench)
b006_floor = (14.0 - 7.5) * SCALE
for idx, (dx, dy, dz, m) in enumerate([
    (0.022, 0.016, 0.0012, mat_brass),
    (0.027, 0.012, 0.0026, mat_copper),
    (0.018, 0.010, 0.0012, mat_steel),
]):
    add_washer(f"DishPiece_{idx}", (inner_w + 0.028 + dx, 0.036 + dy, b006_floor + dz), 0.0055, 0.0018, 0.0016, m, (0.08 * idx, -0.06 * idx, 0.4))

# An L-shaped dark steel hex key resting neatly on the oak workbench in front-right
bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.0024, depth=0.072, location=(inner_w + 0.044, -0.002, 0.0024), rotation=(0, math.pi / 2, math.radians(-18)))
hk1 = bpy.context.active_object
hk1.data.materials.append(mat_dark_steel)
bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.0024, depth=0.022, location=(inner_w + 0.076, 0.000, 0.0024), rotation=(0, math.pi / 2, math.radians(72)))
hk2 = bpy.context.active_object
hk2.data.materials.append(mat_dark_steel)

# Soft workshop daylight lighting
world = bpy.data.worlds.new("WorkshopWorld")
scene.world = world
world.use_nodes = True
wnt = world.node_tree
bg = wnt.nodes["Background"]
bg.inputs["Color"].default_value = srgb_to_linear("#DED6C8")
bg.inputs["Strength"].default_value = 0.25

def add_area_light(name, loc, target, energy, size_x, size_y, color):
    ldata = bpy.data.lights.new(name, type="AREA")
    ldata.energy = energy
    ldata.shape = "RECTANGLE"
    ldata.size = size_x
    ldata.size_y = size_y
    ldata.color = color
    lobj = bpy.data.objects.new(name, ldata)
    bpy.context.collection.objects.link(lobj)
    lobj.location = loc
    direction = Vector(target) - Vector(loc)
    lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return lobj

# Main soft window daylight from upper left-front
add_area_light("WindowKey", (-0.42, -0.24, 0.38), (0.10, 0.06, 0.02), 20.0, 0.48, 0.38, (1.0, 0.95, 0.88))
# Gentle cool-sky bounce fill from right
add_area_light("SkyFill", (0.50, -0.10, 0.30), (0.10, 0.06, 0.02), 5.0, 0.45, 0.35, (0.84, 0.92, 1.0))
# Crisp rim light from back-left to highlight bin rims & bevels
add_area_light("RimLight", (-0.15, 0.42, 0.26), (0.11, 0.06, 0.02), 8.5, 0.45, 0.20, (1.0, 0.97, 0.92))

# Camera: crisp 3/4 editorial product angle showing full wooden drawer + teal side bin
cam_data = bpy.data.cameras.new("CoverCam")
cam_data.lens = 62.0
cam_data.dof.use_dof = True
cam_data.dof.aperture_fstop = 6.3
cam_obj = bpy.data.objects.new("CoverCam", cam_data)
bpy.context.collection.objects.link(cam_obj)
scene.camera = cam_obj

cam_pos = Vector((0.155, -0.285, 0.270))
cam_target = Vector((0.112, 0.056, 0.018))
cam_obj.location = cam_pos
cam_obj.rotation_euler = (cam_target - cam_pos).to_track_quat("-Z", "Y").to_euler()
cam_data.dof.focus_distance = (cam_target - cam_pos).length

# Save compressed .blend for reproducibility
blend_path = os.path.join(SCRIPT_DIR, "cover.blend")
bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True)

# Render 1600x1200 cover.jpg
cover_path = os.path.join(SHOTS_DIR, "cover.jpg")
scene.render.filepath = cover_path
bpy.ops.render.render(write_still=True)

# Generate 800x600 cover-small.jpg cleanly
small_path = os.path.join(SHOTS_DIR, "cover-small.jpg")
subprocess.run(["sips", "-z", "600", "800", "-s", "format", "jpeg", "-s", "formatOptions", "90", cover_path, "--out", small_path], check=True)
print(f"Rendered {cover_path} and {small_path}")
