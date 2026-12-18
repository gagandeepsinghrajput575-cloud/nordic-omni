"""
Scalix Elite — Blender 4.3 3D Test Scene (Cycles GPU)
Builds a vibrant glass-and-metal 3D motion-graphics test shot:
- Dark reflective architectural floor with subtle grid lines
- Floating frosted-glass slab + glowing cobalt/amber rim accent lights
- Smooth 3D camera push-in + subtle tilt (90 frames @ 30fps = 3 seconds)
"""

import math
import os
import sys
import bpy

OUT_DIR = os.environ.get("BLENDER_OUT_DIR", "/content/drive/MyDrive/Scalix_Blender/renders/test_scene")
START_FRAME = int(os.environ.get("BLENDER_START_FRAME", "1"))
END_FRAME = int(os.environ.get("BLENDER_END_FRAME", "90"))
SAMPLES = int(os.environ.get("BLENDER_SAMPLES", "48"))

os.makedirs(OUT_DIR, exist_ok=True)

# 1. Reset scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start = START_FRAME
scene.frame_end = END_FRAME
scene.render.fps = 30
scene.render.resolution_x = 1920
scene.render.resolution_y = 1080
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"

# 2. Configure Cycles + GPU (CUDA/OPTIX on Colab T4, CPU fallback locally)
scene.render.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True

prefs = bpy.context.preferences.addons["cycles"].preferences
gpu_enabled = False
for device_type in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = device_type
        prefs.get_devices()
        for dev in prefs.devices:
            if dev.type == device_type:
                dev.use = True
                gpu_enabled = True
        if gpu_enabled:
            scene.cycles.device = "GPU"
            print(f"[Cycles] Enabled GPU via {device_type}")
            break
    except Exception:
        continue

if not gpu_enabled:
    scene.cycles.device = "CPU"
    print("[Cycles] No GPU detected, using CPU")

# 3. World dark gradient atmosphere
world = bpy.data.worlds.new("ScalixWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
if bg:
    bg.inputs[0].default_value = (0.015, 0.018, 0.032, 1.0)
    bg.inputs[1].default_value = 0.8

# 4. Reflective architectural floor
bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
floor = bpy.context.active_object
floor.name = "StageFloor"
floor_mat = bpy.data.materials.new("FloorMat")
floor_mat.use_nodes = True
bsdf = floor_mat.node_tree.nodes["Principled BSDF"]
bsdf.inputs["Base Color"].default_value = (0.02, 0.024, 0.038, 1.0)
bsdf.inputs["Roughness"].default_value = 0.22
floor.data.materials.append(floor_mat)

# 5. Frosted glass hero card
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 1.45))
card = bpy.context.active_object
card.name = "HeroGlassCard"
card.scale = (2.6, 0.08, 1.45)
bpy.ops.object.modifier_add(type="BEVEL")
card.modifiers["Bevel"].width = 0.08
card.modifiers["Bevel"].segments = 4

glass_mat = bpy.data.materials.new("FrostedGlass")
glass_mat.use_nodes = True
g_bsdf = glass_mat.node_tree.nodes["Principled BSDF"]
g_bsdf.inputs["Base Color"].default_value = (0.65, 0.78, 1.0, 1.0)
g_bsdf.inputs["Roughness"].default_value = 0.14
if "Transmission Weight" in g_bsdf.inputs:
    g_bsdf.inputs["Transmission Weight"].default_value = 0.88
elif "Transmission" in g_bsdf.inputs:
    g_bsdf.inputs["Transmission"].default_value = 0.88
g_bsdf.inputs["IOR"].default_value = 1.45
card.data.materials.append(glass_mat)

# 6. Glowing floating accent ring behind card
bpy.ops.mesh.primitive_torus_add(
    major_radius=1.55,
    minor_radius=0.035,
    location=(0.15, 0.9, 1.5),
    rotation=(math.radians(78), math.radians(-12), 0),
)
ring = bpy.context.active_object
ring.name = "AccentRing"
ring_mat = bpy.data.materials.new("RingGlow")
ring_mat.use_nodes = True
r_nodes = ring_mat.node_tree.nodes
r_links = ring_mat.node_tree.links
r_nodes.clear()
out = r_nodes.new("ShaderNodeOutputMaterial")
em = r_nodes.new("ShaderNodeEmission")
em.inputs["Color"].default_value = (0.35, 0.52, 1.0, 1.0)
em.inputs["Strength"].default_value = 9.0
r_links.new(em.outputs["Emission"], out.inputs["Surface"])
ring.data.materials.append(ring_mat)

# Animate ring subtle rotation
ring.rotation_euler[2] = 0.0
ring.keyframe_insert(data_path="rotation_euler", frame=START_FRAME)
ring.rotation_euler[2] = math.radians(28)
ring.keyframe_insert(data_path="rotation_euler", frame=END_FRAME)

# 7. Two contrasting area lights (electric blue + warm gold rim)
def add_area_light(name, loc, rot_deg, energy, color, size=4.0):
    bpy.ops.object.light_add(type="AREA", location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    obj.data.energy = energy
    obj.data.color = color
    obj.data.size = size
    return obj

add_area_light("BlueKeyLight", (-3.8, -3.2, 3.6), (58, 0, -48), 420, (0.35, 0.62, 1.0), 3.5)
add_area_light("AmberRimLight", (3.6, 2.2, 2.8), (64, 0, 140), 320, (1.0, 0.68, 0.25), 3.0)

# 8. Camera + smooth 3D push-in animation
bpy.ops.object.camera_add(location=(-1.4, -6.2, 1.75))
cam = bpy.context.active_object
cam.name = "MainCamera"
scene.camera = cam
cam.data.lens = 35

# Aim camera cleanly at hero card via TrackTo constraint
bpy.ops.object.empty_add(location=(0, 0, 1.45))
target = bpy.context.active_object
target.name = "CameraTarget"
track = cam.constraints.new(type="TRACK_TO")
track.target = target
track.track_axis = "TRACK_NEGATIVE_Z"
track.up_axis = "UP_Y"

cam.location = (-1.4, -6.2, 1.75)
cam.keyframe_insert(data_path="location", frame=START_FRAME)
cam.location = (0.85, -4.1, 1.55)
cam.keyframe_insert(data_path="location", frame=END_FRAME)

# Smooth Bezier easing on all keyframes
for obj in (cam, ring):
    if obj.animation_data and obj.animation_data.action:
        for fc in obj.animation_data.action.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "BEZIER"
                kp.handle_left_type = "AUTO_CLAMPED"
                kp.handle_right_type = "AUTO_CLAMPED"

# 9. Auto-resume frame-by-frame PNG render (never loses progress on disconnect!)
for f in range(START_FRAME, END_FRAME + 1):
    out_png = os.path.join(OUT_DIR, f"frame_{f:04d}.png")
    if os.path.exists(out_png) and os.path.getsize(out_png) > 1024:
        print(f"[SKIP] Frame {f:04d} already rendered")
        continue
    scene.frame_set(f)
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    print(f"[DONE] Frame {f:04d} -> {out_png}")
