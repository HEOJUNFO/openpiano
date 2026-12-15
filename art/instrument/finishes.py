"""Surface finishes for the case, action, keys and room."""
import bpy


def linear(color):
    s = bytes.fromhex(color)
    return tuple((v/255 / 12.92 if v < 11 else ((v/255 + 0.055) / 1.055) ** 2.4) for v in s)


def finish(name, color, rough=.55, metal=0, coat=0, texture=None, sheen=0, spec=.5, gloss=.115,
           wear=0, grain=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    i = shader.inputs
    mat.diffuse_color = (*linear(color), 1)
    i["Base Color"].default_value = mat.diffuse_color
    i["Roughness"].default_value = rough
    i["Metallic"].default_value = metal
    i["Coat Weight"].default_value = coat
    i["Coat Roughness"].default_value = gloss
    i["Specular IOR Level"].default_value = spec
    i["Sheen Weight"].default_value = sheen
    if texture:
        scale, strength, depth, amount = texture
        link = mat.node_tree.links.new
        uv = nodes.new('ShaderNodeTexCoord')
        uv.location = (-1210, 80)
        stretch = nodes.new("ShaderNodeVectorMath")
        stretch.operation = 'MULTIPLY'
        stretch.location = (-1010, 80)
        link(uv.outputs['Object'], stretch.inputs[0])
        stretch.inputs[1].default_value = scale
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 1.
        noise.inputs["Detail"].default_value = 3.5
        noise.inputs["Roughness"].default_value = .71
        noise.inputs["Distortion"].default_value = .35
        noise.location = (-800, 80)
        link(stretch.outputs[0], noise.inputs[0])
        tonal = nodes.new('ShaderNodeMixRGB')
        tonal.location = (-485, 160)
        for idx, f in ((1, 1-amount), (2, 1+amount)):
            tonal.inputs[idx].default_value = (*[v * f for v in linear(color)], 1)
        link(noise.outputs['Fac'], tonal.inputs[0])
        link(tonal.outputs[0], i["Base Color"])
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = strength
        bump.inputs["Distance"].default_value = depth * .001
        bump.location = (-445, -100)
        link(noise.outputs["Fac"], bump.inputs["Height"])
        link(bump.outputs[0], i["Normal"])
        # The fine pores and the much longer bands of latewood follow the
        # same cut of timber. Vary the width of the bands along the board.
        if grain:
            bands = nodes.new("ShaderNodeTexNoise")
            bands.location = (-800, 460)
            bands.inputs["Scale"].default_value = .185
            bands.inputs["Detail"].default_value = 2.2
            bands.inputs["Distortion"].default_value = .54
            link(stretch.outputs[0], bands.inputs[0])
            tint = nodes.new("ShaderNodeMixRGB")
            tint.location = (-270, 290)
            tint.blend_type = 'MULTIPLY'
            shade = nodes.new('ShaderNodeValToRGB')
            shade.location = (-550, 450)
            dark, light = shade.color_ramp.elements
            dark.position, light.position = .32, .61
            dark.color = (1-grain*.66, 1-grain, 1-grain*1.24, 1)
            link(bands.outputs["Fac"], shade.inputs[0])
            link(shade.outputs[0], tint.inputs[2])
            link(tonal.outputs[0], tint.inputs[1])
            tint.inputs[0].default_value = 1.
            link(tint.outputs[0], i["Base Color"])
        if wear:
            # A hand-polished key has both satin patches and bright ones.
            # Modulate reflected light without painting spots on the cap.
            polish = nodes.new("ShaderNodeTexNoise")
            polish.location = (-800, -350)
            polish.inputs["Scale"].default_value = 117.
            polish.inputs["Detail"].default_value = 5.
            link(uv.outputs['Object'], polish.inputs[0])
            for j, (socket, base) in enumerate([("Roughness",rough), ("Coat Roughness",gloss)]):
                variation = nodes.new("ShaderNodeMapRange")
                variation.location = (-550+j*215,-360)
                variation.inputs["From Min"].default_value = .21
                variation.inputs["From Max"].default_value = .79
                variation.inputs["To Min"].default_value = max(.035,base-wear*.65)
                variation.inputs["To Max"].default_value = base+wear
                link(polish.outputs['Fac'], variation.inputs[0])
                link(variation.outputs[0], i[socket])
            if coat:
                link(bump.outputs[0], i["Coat Normal"])
    return mat


def materials():
    out = {}

    def add(name, *args, **kwargs):
        out[name] = finish(name, *args, **kwargs)

    maple = ((1340, 38, 900), .21, .062, .69)
    birch = ((1780, 1570, 69), .24, .047, .6)
    wool = ((2650, 3120, 2920), .52, .115, .53)
    enamel = ((2500, 2300, 2800), .09, .012, .27)
    for k, color in enumerate(("d9be9f", "dfcab0", "d0b498", "dfc3a8")):
        add("ash"+str(k), color, .49, texture=maple, spec=.33, grain=.32)
    for k, color in enumerate(("dfc2a6", "dbba9e", "d5b59b", "e1c8ad")):
        add("maple"+str(k), color, .53, texture=maple, spec=.28, grain=.27)
    for k, color in enumerate(("e6caac", "d9b89f", "e9cfb1", "e1c1a7")):
        add("beech"+str(k), color, .53, texture=birch, spec=.28, grain=.33)
    add("beech", "e6c8aa", .56, texture=maple, spec=.25, grain=.25)
    add("walnut", "70452f", .42, texture=maple)
    add("leather", "946649", .77, texture=wool)
    add("scarlet", "8b2a21", .8, texture=wool, sheen=.22)
    add("tab", "c2b6a4", .62, texture=wool, sheen=.14)
    add("crimson", "1d4c36", .78, texture=wool)
    add("felt", "f5ece0", .76, texture=wool, sheen=.14)
    add("underfelt", "1d5239", .82, texture=wool, spec=.22, sheen=.16)
    add("feltBlack", "120e10", .85, texture=wool, spec=.21)
    add("dowel", "9d826e", .46, texture=birch, spec=.25)
    add("rod", "cfc6ba", .21, metal=.8, texture=enamel, wear=.13)
    add("nickel", "ffefeb", .154, metal=.93, texture=enamel, wear=.112)
    add("chrome", "d4d1d4", .115, metal=.98)
    add("agedGold", "c99c62", .26, metal=.86)
    add("capstan", "ce955b", .34, metal=.65)
    add("brass", "deb26c", .22, metal=.88)
    add("copper", "cd7244", .24, metal=.84)
    add("plate", "baa279", .38, metal=.70, coat=.06, texture=((1840,1760,1830),.34,.046,.19))
    add("rib", "c4ad84", .36, metal=.72, coat=.06, texture=enamel)
    add("rim", "262321", .32, metal=.76, coat=.12, texture=enamel)
    add("cheek", "231d19", .26, coat=.36, spec=.38, texture=((894,1628,82),.1,.012,.67))
    add("ebony", "1f1916", .22, coat=.38, texture=((58,1470,926),.1,.012,.89))
    add("rail", "443d37", .42, metal=.68, coat=0,
        texture=((24,1800,1400),.14,.02,.65), grain=.42, wear=.08)
    add("lining", "221a17", .845, texture=wool, sheen=.085)
    add("satin", "39291d", .214, coat=.19, texture=((670,1190,48),.126,.019,.89))
    add("wire", "b3aca4", .215, metal=.88)
    add("iron", "302829", .33, metal=.7)
    add("pin", "494040", .21, metal=.91)
    add("lacquer", "201c18", .208, coat=.24, spec=.28)
    add("bracket", "161316", .355, metal=.51, coat=.14)
    polish = ((2260, 540, 1950), .13, .008, .065)
    add("black", "09090a", .213, coat=.42, spec=.32, gloss=.152, texture=polish, wear=.067)
    add("white", "f9f5ef", .166, coat=.35, spec=.4, texture=polish, wear=.101)
    add("return", "ece6db", .21, spec=.31, texture=polish, wear=.076)
    add("room", "263038", .92, spec=.1)
    add("linen", "394041", .81, texture=((2186, 2190, 2020), .46, .24, .81), sheen=.24)
    add("seam", "293131", .77, sheen=.21)
    for k, color in enumerate(("403229","47362b","3f312c","45332a")):
        add("woodFloor"+str(k),color,.51,texture=((8, 205, 220), .31, .43, .86), grain=.57)
    add("shadow", "030405", .98, spec=.01)
    return out
