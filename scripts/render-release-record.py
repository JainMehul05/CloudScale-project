"""Render CloudScale's original release diagrams with Blender 4.5 LTS.

Run: blender -b -t 8 -P scripts/render-release-record.py -- <output-directory>
"""

from pathlib import Path
import sys

import bpy
from mathutils import Vector


def material(name, color, metal=0, roughness=.4, emission=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = emission
    return mat


def block(name, location, dimensions, mat, radius=.045):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if radius:
        bevel = obj.modifiers.new("Machined edge", "BEVEL")
        bevel.width = radius
        bevel.segments = 3
        obj.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
    return obj


def rail(name, start, end, width, mat):
    direction = Vector(end) - Vector(start)
    obj = block(name, (Vector(start) + Vector(end)) / 2, (direction.length, width, width), mat, width / 3)
    obj.rotation_euler = direction.to_track_quat("X", "Z").to_euler()


def screw(location, mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=.065, depth=.034, location=location)
    bpy.context.object.data.materials.append(mat)


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def lamp(name, location, color, watts, size, target=(0, 0, 0)):
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.color, data.shape, data.size = watts, color, "DISK", size
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    aim(obj, target)


def build(stage):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    dark = material("Anodized graphite", (.065, .053, .041), .63)
    ground = material("Graphite studio floor", (.023, .020, .017), .24, .63)
    silver = material("Satin aluminium", (.38, .34, .28), .70, .25)
    black = material("Recesses", (.016, .015, .012), .26)
    orange = material("Signal orange ceramic", (.94, .24, .078), .29, .25)
    filament = material("Signal filament", (1, .25, .074), .15, .24, 2.8)
    inactive = material("Unlit conduit", (.19, .096, .053), .66)
    paper = material("Revision plate", (.75, .68, .54), .58)

    block("Studio floor", (0, 0, -.27), (200, 200, .14), ground, 0)
    block("Base", (0, 0, -.10), (10.75, 4.20, .33), dark, .09)
    block("Inlaid deck", (0, 0, .09), (10.40, 3.88, .16), silver, .045)
    block("Equipment surface", (0, 0, .184), (10.20, 3.70, .045), dark, .015)
    for x in (-4.93, 4.93):
        for y in (-1.70, 1.70):
            screw((x, y, .211), silver)
    for x in [index * .28 for index in range(-16, 17)]:
        block("Front vent", (x, -2.108, -.03), (.13, .018, .074), black, .008)
    for y in (-1.45, -1.36, 1.40):
        for index in range(3):
            left = -4.7 + index * 3.16
            rail("Deck conductor", (left, y, .225), (left + 3.02, y, .225), .027, filament if stage == index else inactive)
    for x in (-3.57, -.25, 3.39):
        rail("Conductor branch", (x, -1.45, .225), (x, -.90, .225), .036, inactive)

    block("Git reader", (-3.55, 0, .38), (2.18, 2.02, .30), silver)
    block("Reader slot", (-3.55, 0, .55), (1.91, 1.76, .14), black)
    revision_z = 1.32 if stage == 0 else .69
    block("Checked out revision", (-3.55, 0, revision_z), (1.67, 1.26, .18), orange if stage == 0 else paper)
    for y, length in ((-.31, .85), (-.12, 1.04), (.08, .65), (.27, .97)):
        block("Etched revision line", (-3.55, y, revision_z + .094), (length, .052, .011), black, .004)

    block("Build press base", (-.18, 0, .40), (3.36, 2.80, .35), silver, .06)
    block("Build plate", (-.18, 0, .64), (3.01, 2.44, .14), black)
    for index in range(4):
        z = .83 + index * (.48 if stage == 1 else .20)
        width = 2.76 - index * .12
        block(f"Image layer {index + 1}", (-.18, 0, z), (width, 2.19 - index * .11, .145), orange if index == 3 else silver, .035)
        for x in (-1.06, -.65, -.24, .17, .58):
            block("Layer relief", (x, -.65, z + .08), (.21, .73, .026), black, .009)
        for x in (-.98, -.58, -.18, .22, .62):
            block("Face vent", (x, -(2.19 - index * .11) / 2, z), (.20, .014, .052), filament if index == 3 and stage == 1 else black, .006)
    for x in (-1.62, 1.26):
        for y in (-1.09, 1.09):
            block("Guide pin", (x, y, .91), (.096, .096, .5), silver, .018)

    block("Runtime cradle", (3.41, 0, .38), (2.91, 2.51, .31), silver)
    block("Enclosure floor", (3.41, 0, .65), (2.53, 2.17, .21), dark)
    for x in (2.22, 4.60):
        block("Workload sidewall", (x, 0, 1.11), (.15, 2.17, .87), dark)
    block("Workload back", (3.41, .98, 1.11), (2.40, .18, .87), dark)
    for bay in range(3):
        z = .84 + bay * .24
        block("Container bay", (3.41, -.15, z), (2.08, 1.45, .184), orange if stage == 2 and bay == 1 else silver)
        for index in range(9):
            block("Container ventilation", (2.60 + index * .174, -.884, z), (.104, .019, .051), black, .005)
        block("Readiness light", (4.31, -.89, z), (.11, .021, .044), filament if stage == 2 else inactive, .005)
    block("Workload lid", (3.41, 0, 1.60), (2.53, 2.17, .15), dark)
    for y in (-.62, -.31, 0, .31, .62):
        block("Lid vent", (3.41, y, 1.68), (1.63, .09, .022), black, .007)

    bpy.ops.object.camera_add(location=(7.4, -13, 9.1))
    camera = bpy.context.object
    camera.data.type, camera.data.ortho_scale = "ORTHO", 12.25
    aim(camera, (0, 0, .73))
    scene.camera = camera
    lamp("Warm softbox", (-4.2, -8.2, 8), (1, .82, .67), 1750, 7)
    lamp("Steel rim", (3.6, 6.5, 7), (.68, .78, 1), 2200, 5)
    lamp("Front fill", (7.2, -4, 4), (1, .91, .77), 700, 5)
    scene.world = bpy.data.worlds.new("Studio ambient")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get("Background").inputs["Strength"].default_value = .24
    scene.render.engine = "CYCLES"
    scene.cycles.samples, scene.cycles.use_denoising = 20, True
    scene.render.resolution_x, scene.render.resolution_y = 1200, 840
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    return scene


if __name__ == "__main__":
    output = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    output.mkdir(parents=True, exist_ok=True)
    selection = sys.argv[sys.argv.index("--") + 2:]
    for stage, name in enumerate(("source", "build", "runtime")):
        if selection and name not in selection:
            continue
        scene = build(stage)
        scene.render.filepath = str(output / f"{name}.png")
        bpy.ops.render.render(write_still=True)
