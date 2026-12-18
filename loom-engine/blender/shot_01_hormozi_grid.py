"""
Scalix Elite — Shot 01: Hormozi-Style Architectural Grid + 3D Smartphone & Google Card
Built for Blender 5.3.0 (Cycles + OptiX/CUDA GPU + Light Path Glass Shadow Fix).

Supports:
  BLENDER_TEST_STILL=1  -> Renders ONLY hero frame 135 for visual approval (cinema-skill Step 5).
  BLENDER_TEST_STILL=0  -> Renders full 6.0s sequence (frames 1..180) as auto-resuming PNGs.
"""

import math
import os
import bpy
from mathutils import Vector

OUT_DIR = os.environ.get("BLENDER_OUT_DIR", "/content/drive/MyDrive/Scalix_Blender/renders/shot_01_hormozi")
TEX_DIR = os.environ.get("BLENDER_TEX_DIR", "/content/shot_01_tex")
TEST_STILL = os.environ.get("BLENDER_TEST_STILL", "1") == "1"
START_FRAME = int(os.environ.get("BLENDER_START_FRAME", "1"))
END_FRAME = int(os.environ.get("BLENDER_END_FRAME", "180"))
HERO_FRAME = int(os.environ.get("BLENDER_HERO_FRAME", "135"))
SAMPLES = int(os.environ.get("BLENDER_SAMPLES", "64"))

os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)


def generate_textures() -> dict[str, str]:
    """Generate crisp 2K textures (architectural grid paper, phone screen, frosted Google card, crimson brush)."""
    from PIL import Image, ImageDraw, ImageFont

    paths: dict[str, str] = {}

    # 1. Architectural Grid Paper (2560x1440)
    gw, gh = 2560, 1440
    grid_img = Image.new("RGB", (gw, gh), (242, 239, 233))
    gd = ImageDraw.Draw(grid_img)
    step = 110
    for x in range(0, gw, step):
        gd.line([(x, 0), (x, gh)], fill=(214, 210, 202), width=2)
    for y in range(0, gh, step):
        gd.line([(0, y), (gw, y)], fill=(214, 210, 202), width=2)
    # Subtle micro-dots & "+" architectural ticks
    for x in range(step, gw, step * 2):
        for y in range(step, gh, step * 2):
            gd.line([(x - 10, y), (x + 10, y)], fill=(120, 118, 114), width=2)
            gd.line([(x, y - 10), (x, y + 10)], fill=(120, 118, 114), width=2)
    # Subtle red accent line & node
    gd.line([(1650, 290), (1920, 290)], fill=(204, 34, 34), width=3)
    gd.ellipse([(1642, 282), (1658, 298)], fill=(204, 34, 34))
    paths["grid"] = os.path.join(TEX_DIR, "grid_bg.png")
    grid_img.save(paths["grid"])

    # 2. Smartphone Dark Google Search Screen (900x1800)
    pw, ph = 900, 1800
    phone_img = Image.new("RGB", (pw, ph), (28, 30, 34))
    pd = ImageDraw.Draw(phone_img)
    # Search pill
    pd.rounded_rectangle([(64, 280), (836, 376)], radius=48, fill=(46, 49, 55), outline=(82, 86, 94), width=2)
    # "Google" multi-color header dots/wordmark representation
    try:
        font_lg = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 74)
        font_md = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 34)
    except Exception:
        font_lg = ImageFont.load_default()
        font_md = ImageFont.load_default()

    google_colors = [(66, 133, 244), (234, 67, 53), (251, 188, 5), (66, 133, 244), (52, 168, 83), (234, 67, 53)]
    gx = 285
    for ch, col in zip("Google", google_colors):
        pd.text((gx, 165), ch, fill=col, font=font_lg)
        gx += 54

    # Search result skeleton cards
    for cy in (460, 760, 1060):
        pd.rounded_rectangle([(64, cy), (836, cy + 250)], radius=24, fill=(38, 41, 47))
        pd.ellipse([(96, cy + 36), (144, cy + 84)], fill=(66, 133, 244))
        pd.rounded_rectangle([(170, cy + 44), (540, cy + 72)], radius=10, fill=(90, 96, 108))
        pd.rounded_rectangle([(96, cy + 114), (760, cy + 138)], radius=8, fill=(64, 68, 76))
        pd.rounded_rectangle([(96, cy + 162), (620, cy + 186)], radius=8, fill=(56, 60, 68))

    paths["phone_screen"] = os.path.join(TEX_DIR, "phone_screen.png")
    phone_img.save(paths["phone_screen"])

    # 3. Frosted Google 5.0-Star Card Overlay (1024x640 RGBA)
    cw, ch = 1024, 640
    card_img = Image.new("RGBA", (cw, ch), (245, 247, 250, 210))
    cd = ImageDraw.Draw(card_img)
    cd.rounded_rectangle([(6, 6), (cw - 6, ch - 6)], radius=44, outline=(255, 255, 255, 240), width=6)
    cx = 74
    for letter, col in zip("Google", google_colors):
        cd.text((cx, 66), letter, fill=col + (255,), font=font_lg)
        cx += 54
    cd.text((74, 178), "5.0", fill=(28, 30, 34, 255), font=font_lg)
    # 5 gold stars
    sx = 228
    for _ in range(5):
        cd.polygon(
            [
                (sx, 192), (sx + 10, 214), (sx + 34, 216),
                (sx + 15, 232), (sx + 21, 256), (sx, 242),
                (sx - 21, 256), (sx - 15, 232), (sx - 34, 216), (sx - 10, 214),
            ],
            fill=(244, 180, 0, 255),
        )
        sx += 68
    cd.rounded_rectangle([(74, 300), (680, 326)], radius=12, fill=(170, 178, 190, 220))
    cd.rounded_rectangle([(74, 360), (540, 386)], radius=12, fill=(192, 198, 208, 200))
    cd.rounded_rectangle([(74, 420), (610, 446)], radius=12, fill=(192, 198, 208, 180))
    paths["google_card"] = os.path.join(TEX_DIR, "google_card.png")
    card_img.save(paths["google_card"])

    # 4. Crimson Brush Highlighter Strip (1100x220 RGBA)
    bw, bh = 1100, 220
    brush = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
    bd = ImageDraw.Draw(brush)
    bd.rounded_rectangle([(18, 24), (bw - 18, bh - 24)], radius=18, fill=(214, 32, 36, 245))
    paths["crimson_brush"] = os.path.join(TEX_DIR, "crimson_brush.png")
    brush.save(paths["crimson_brush"])

    return paths


def setup_cycles(scene: bpy.types.Scene) -> None:
    scene.render.engine = "CYCLES"
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.fps = 30
    scene.frame_start = START_FRAME
    scene.frame_end = END_FRAME
    scene.render.image_settings.file_format = "PNG"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.transmission_bounces = 8

    prefs = bpy.context.preferences.addons["cycles"].preferences
    for dt in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = dt
            prefs.get_devices()
            found = False
            for d in prefs.devices:
                if d.type == dt:
                    d.use = True
                    found = True
            if found:
                scene.cycles.device = "GPU"
                print(f"[Cycles] GPU enabled via {dt}")
                return
        except Exception:
            continue
    scene.cycles.device = "CPU"


def make_image_plane(name: str, img_path: str, width: float, height: float, loc, rot_deg=(0, 0, 0), alpha_glass=False):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = (width, height, 1.0)
    ob.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    mat = bpy.data.materials.new(f"Mat_{name}")
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(img_path)

    if alpha_glass:
        # Cinema-skill Light Path glass shadow fix so cards stay bright & readable
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Roughness"].default_value = 0.08
        transp = nodes.new("ShaderNodeBsdfTransparent")
        lp = nodes.new("ShaderNodeLightPath")
        mix_alpha = nodes.new("ShaderNodeMixShader")
        mix_shad = nodes.new("ShaderNodeMixShader")

        links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(tex.outputs["Alpha"], mix_alpha.inputs["Fac"])
        links.new(transp.outputs["BSDF"], mix_alpha.inputs[1])
        links.new(bsdf.outputs["BSDF"], mix_alpha.inputs[2])

        links.new(lp.outputs["Is Shadow Ray"], mix_shad.inputs["Fac"])
        links.new(mix_alpha.outputs["Shader"], mix_shad.inputs[1])
        links.new(transp.outputs["BSDF"], mix_shad.inputs[2])
        links.new(mix_shad.outputs["Shader"], out.inputs["Surface"])
    else:
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Roughness"].default_value = 0.72
        links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    ob.data.materials.append(mat)
    return ob


def add_3d_text(name: str, text_str: str, size: float, loc, color, rot_deg=(0, 0, 0), extrude=0.008):
    bpy.ops.object.text_add(location=loc)
    ob = bpy.context.active_object
    ob.name = name
    ob.data.body = text_str
    ob.data.size = size
    ob.data.extrude = extrude
    ob.data.align_x = "LEFT"
    ob.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    mat = bpy.data.materials.new(f"TextMat_{name}")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.35
    ob.data.materials.append(mat)
    return ob


def build_scene() -> None:
    tex = generate_textures()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    setup_cycles(scene)

    # Bright sunlit studio world
    world = bpy.data.worlds.new("HormoziBrightWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.85, 0.84, 0.81, 1.0)
        bg.inputs[1].default_value = 0.9

    # 1. Architectural Grid Paper Stage
    make_image_plane("GridBackdrop", tex["grid"], width=14.0, height=7.88, loc=(0, 0, 0))

    # 2. Matte-Black 3D Smartphone on left
    bpy.ops.mesh.primitive_cube_add(size=1, location=(-2.35, -0.1, 0.14), rotation=(0, 0, math.radians(14)))
    phone_body = bpy.context.active_object
    phone_body.name = "SmartphoneBody"
    phone_body.scale = (1.68, 3.36, 0.16)
    bpy.ops.object.modifier_add(type="BEVEL")
    phone_body.modifiers["Bevel"].width = 0.08
    phone_body.modifiers["Bevel"].segments = 4
    pmat = bpy.data.materials.new("PhoneMatteBlack")
    pmat.use_nodes = True
    pmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.04, 0.042, 0.046, 1.0)
    pmat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.32
    phone_body.data.materials.append(pmat)

    make_image_plane(
        "PhoneScreen",
        tex["phone_screen"],
        width=1.52,
        height=3.08,
        loc=(-2.35, -0.1, 0.225),
        rot_deg=(0, 0, 14),
    )

    # 3. Floating Frosted Google 5.0 Card lifting off smartphone
    gcard = make_image_plane(
        "FloatingGoogleCard",
        tex["google_card"],
        width=2.05,
        height=1.28,
        loc=(-1.35, 0.25, 0.72),
        rot_deg=(-12, 8, 10),
        alpha_glass=True,
    )

    # 4. Typography on right + Crimson Highlighter Strip
    t1 = add_3d_text("Line1_Referrals", "Even referrals", 0.56, (0.35, 0.78, 0.04), (0.08, 0.08, 0.09))
    t2 = add_3d_text("Line2_Search", "search you on", 0.58, (0.35, 0.05, 0.04), (0.05, 0.05, 0.06))
    brush = make_image_plane(
        "CrimsonHighlight",
        tex["crimson_brush"],
        width=3.65,
        height=0.72,
        loc=(2.15, -0.58, 0.02),
        rot_deg=(0, 0, 2),
        alpha_glass=True,
    )
    t3 = add_3d_text("Line3_GoogleFirst", "Google first.", 0.62, (0.45, -0.78, 0.05), (0.04, 0.04, 0.05))

    # 5. Blurred Foreground 3D Dark Geometric Pyramids passing lens for Z-depth
    fg_objs = []
    for idx, (loc, scale, rot) in enumerate([
        ((-3.8, -2.5, 2.45), 0.72, (25, 18, -30)),
        ((3.9, -2.3, 2.55), 0.85, (-18, 22, 40)),
        ((2.2, -2.7, 2.2), 0.42, (12, -28, 15)),
    ]):
        bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.65, depth=0.95, location=loc)
        fg = bpy.context.active_object
        fg.name = f"ForegroundPyramid_{idx}"
        fg.scale = (scale, scale, scale)
        fg.rotation_euler = tuple(math.radians(a) for a in rot)
        fg.data.materials.append(pmat)
        fg_objs.append(fg)

    # 6. Sunlit Natural Key + Soft Fill Lighting
    bpy.ops.object.light_add(type="AREA", location=(-4.8, 3.2, 5.5))
    key = bpy.context.active_object
    key.rotation_euler = (math.radians(38), math.radians(-28), 0)
    key.data.energy = 680
    key.data.color = (1.0, 0.97, 0.92)
    key.data.size = 4.2

    bpy.ops.object.light_add(type="AREA", location=(4.2, -2.5, 4.5))
    fill = bpy.context.active_object
    fill.rotation_euler = (math.radians(-26), math.radians(24), 0)
    fill.data.energy = 240
    fill.data.color = (0.90, 0.94, 1.0)
    fill.data.size = 6.0

    # 7. Camera with Tilted 3D Push-In + Shallow DOF
    bpy.ops.object.camera_add(location=(-0.4, -4.6, 5.4))
    cam = bpy.context.active_object
    scene.camera = cam
    cam.data.lens = 38
    bpy.ops.object.empty_add(location=(0.05, -0.05, 0.25))
    focus_empty = bpy.context.active_object
    focus_empty.name = "FocusTarget"
    track = cam.constraints.new(type="TRACK_TO")
    track.target = focus_empty
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"
    cam.data.dof.use_dof = True
    cam.data.dof.focus_object = focus_empty
    cam.data.dof.aperture_fstop = 2.8

    # Animate camera push-in (1 -> 180)
    cam.location = (-0.6, -4.9, 5.8)
    cam.keyframe_insert(data_path="location", frame=START_FRAME)
    cam.location = (0.15, -3.5, 4.35)
    cam.keyframe_insert(data_path="location", frame=END_FRAME)

    # Staggered pop-in & crimson sweep animations
    def animate_pop(ob, start_f, base_scale):
        ob.scale = (0.001, 0.001, 0.001)
        ob.keyframe_insert(data_path="scale", frame=max(1, start_f - 1))
        ob.scale = tuple(s * 1.06 for s in base_scale)
        ob.keyframe_insert(data_path="scale", frame=start_f + 8)
        ob.scale = base_scale
        ob.keyframe_insert(data_path="scale", frame=start_f + 13)

    animate_pop(gcard, 32, (2.05, 1.28, 1.0))
    animate_pop(t1, 58, (1.0, 1.0, 1.0))
    animate_pop(t2, 82, (1.0, 1.0, 1.0))
    animate_pop(brush, 108, (3.65, 0.72, 1.0))
    animate_pop(t3, 112, (1.0, 1.0, 1.0))

    # Subtle foreground drift
    for idx, fg in enumerate(fg_objs):
        x0, y0, z0 = fg.location
        fg.keyframe_insert(data_path="location", frame=START_FRAME)
        fg.location = (x0 + (0.35 if idx % 2 == 0 else -0.35), y0 - 0.25, z0)
        fg.keyframe_insert(data_path="location", frame=END_FRAME)

    # Render either 1 hero still (Step 5) or full PNG sequence (Step 6)
    if TEST_STILL:
        scene.frame_set(HERO_FRAME)
        still_path = os.path.join(OUT_DIR, f"hero_still_f{HERO_FRAME:04d}.png")
        scene.render.filepath = still_path
        bpy.ops.render.render(write_still=True)
        print(f"[STILL OK] {still_path}")
    else:
        for f in range(START_FRAME, END_FRAME + 1):
            p = os.path.join(OUT_DIR, f"frame_{f:04d}.png")
            if os.path.exists(p) and os.path.getsize(p) > 1024:
                continue
            scene.frame_set(f)
            scene.render.filepath = p
            bpy.ops.render.render(write_still=True)
            print(f"[DONE] frame_{f:04d}.png")


if __name__ == "__main__":
    build_scene()
