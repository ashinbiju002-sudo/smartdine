"""Builds the SmartDine hero tabletop: a slate table with plated dishes, plus a transparent
cut-out of every plate drawn exactly where it sits on the table.

Source photos are the local Unsplash images in public/images (see docs/IMAGE_CREDITS.md).
Run: python scripts/build-hero-table.py  -> writes public/images/hero/*.webp and prints the
plate boxes (left, top, width, height in percent) used by src/components/smartdine-hero.tsx.
"""
import json, math, os, random
from PIL import Image, ImageDraw, ImageFilter, ImageChops

SRC = "public/images"
OUT = "public/images/hero"
W, H = 1600, 1066
os.makedirs(OUT, exist_ok=True)
random.seed(7)

# id: source, crop circle (cx, cy, r) in source px, board centre, food diameter on board, rim style
DISHES = {
    "kerala":  ("c-kerala.jpg",     (280, 175, 160), (300, 300), 380, "steel"),
    "biryani": ("r-biryani.jpg",    (505, 395, 172), (775, 230), 262, "ivory"),
    "prawn":   ("r-coastal.jpg",    (500, 405, 178), (1090, 340), 240, "stone"),
    "grill":   ("food-spread.jpg",  (655, 525, 215), (1395, 265), 270, "stone"),
    "pizza":   ("c-italian.jpg",    (292, 344, 280), (335, 800), 330, "board"),
    "pasta":   ("c-continental.jpg",(300, 200, 170), (770, 615), 250, "ivory"),
    "salad":   ("food-bowl.jpg",    (395, 392, 278), (1180, 735), 330, "none"),
    "dessert": ("c-desserts.jpg",   (305, 415, 185), (765, 930), 165, "stone"),
    "coffee":  ("c-cafe.jpg",       (296, 120, 62),  (1475, 610), 105, "cup"),
    "tea":     ("c-cafe.jpg",       (370, 226, 64),  (1475, 870), 105, "cup"),
}
RIM = {"ivory": ((241, 236, 226), 1.32), "stone": ((52, 49, 46), 1.30), "steel": ((150, 152, 155), 1.18),
       "board": ((92, 64, 42), 1.16), "cup": ((236, 231, 222), 1.55), "none": (None, 1.0)}

def slate():
    base = Image.new("RGB", (W, H), (38, 35, 32))
    # Large soft mottling, then fine grain: reads as honed dark stone
    small = Image.effect_noise((W // 40, H // 40), 60).resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(30))
    mid = Image.effect_noise((W // 6, H // 6), 40).resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(3))
    fine = Image.effect_noise((W, H), 18)
    tex = Image.blend(Image.blend(small, mid, 0.35), fine, 0.25)
    tex = tex.point(lambda v: (v - 128) * 0.22 + 128)
    out = ImageChops.add(base, Image.merge("RGB", (tex, tex, tex)), 1, -128)
    # Warm window light from the top left, falling off to the corners
    glow = Image.new("L", (W, H), 0)
    ImageDraw.Draw(glow).ellipse((-500, -600, 1100, 700), fill=60)
    glow = glow.filter(ImageFilter.GaussianBlur(220))
    warm = Image.new("RGB", (W, H), (255, 214, 170))
    return Image.composite(warm, out, glow.point(lambda v: int(v * 0.55)))

def radial(size, color, light=0.18, dark=0.22):
    """A disc with a soft top-left highlight, the way a glazed plate catches a window."""
    s = size
    img = Image.new("RGB", (s, s), color)
    hi = Image.new("L", (s, s), 0)
    ImageDraw.Draw(hi).ellipse((-s * 0.2, -s * 0.25, s * 0.75, s * 0.7), fill=int(255 * light))
    hi = hi.filter(ImageFilter.GaussianBlur(s * 0.12))
    img = Image.composite(Image.new("RGB", (s, s), (255, 255, 255)), img, hi)
    sh = Image.new("L", (s, s), 0)
    ImageDraw.Draw(sh).ellipse((s * 0.3, s * 0.35, s * 1.3, s * 1.3), fill=int(255 * dark))
    sh = sh.filter(ImageFilter.GaussianBlur(s * 0.15))
    return Image.composite(Image.new("RGB", (s, s), (0, 0, 0)), img, sh)

def disc_mask(s, inset=0, blur=1.2):
    m = Image.new("L", (s * 4, s * 4), 0)
    ImageDraw.Draw(m).ellipse((inset * 4, inset * 4, s * 4 - 1 - inset * 4, s * 4 - 1 - inset * 4), fill=255)
    return m.resize((s, s), Image.LANCZOS).filter(ImageFilter.GaussianBlur(blur))

def plate(dish):
    src, (cx, cy, r), _, food_d, style = dish
    im = Image.open(os.path.join(SRC, src)).convert("RGB")
    food = im.crop((cx - r, cy - r, cx + r, cy + r)).resize((food_d, food_d), Image.LANCZOS)
    color, ratio = RIM[style]
    d = round(food_d * ratio)
    out = Image.new("RGBA", (d, d), (0, 0, 0, 0))
    off = (d - food_d) // 2
    if color:
        rim = radial(d, color, light=0.22 if style != "stone" else 0.1)
        out.paste(rim, (0, 0), disc_mask(d))
        if style == "cup":  # a saucer with the cup sitting in it
            cup_d = round(food_d * 1.2)
            cup = radial(cup_d, (248, 244, 236), light=0.3, dark=0.3)
            co = (d - cup_d) // 2
            sh = Image.new("L", (d, d), 0)
            ImageDraw.Draw(sh).ellipse((co + 4, co + 8, co + cup_d + 4, co + cup_d + 8), fill=120)
            out.paste((0, 0, 0, 255), (0, 0), sh.filter(ImageFilter.GaussianBlur(6)))
            out.paste(cup, (co, co), disc_mask(cup_d))
        # The food sits a touch below the rim: a soft ring of shade around the well
        well = Image.new("L", (d, d), 0)
        ImageDraw.Draw(well).ellipse((off - 3, off - 1, off + food_d + 3, off + food_d + 5), fill=110)
        out.paste((0, 0, 0, 255), (0, 0), well.filter(ImageFilter.GaussianBlur(5)))
    out.paste(food, (off, off), disc_mask(food_d, blur=0.8))
    # restore the outer alpha so nothing spills past the rim
    a = out.getchannel("A")
    out.putalpha(ImageChops.multiply(a, disc_mask(d)))
    return out

board = slate()
shadow = Image.new("L", (W, H), 0)
plates, boxes = {}, {}
for key, dish in DISHES.items():
    p = plate(dish)
    (bx, by), d = dish[2], p.size[0]
    x, y = bx - d // 2, by - d // 2
    plates[key] = (p, x, y)
    ImageDraw.Draw(shadow).ellipse((x + 10, y + 18, x + d + 10, y + d + 22), fill=150)
    boxes[key] = [round(x / W * 100, 3), round(y / H * 100, 3), round(d / W * 100, 3), round(d / H * 100, 3)]
    assert 0 <= x and 0 <= y and x + d <= W and y + d <= H, (key, x, y, d)

shadow = shadow.filter(ImageFilter.GaussianBlur(18))
board = Image.composite(Image.new("RGB", (W, H), (8, 7, 6)), board, shadow)
for key, (p, x, y) in plates.items():
    board.paste(p, (x, y), p)
    p.save(os.path.join(OUT, f"dish-{key}.webp"), quality=82, method=6)

board.save(os.path.join(OUT, "table.webp"), quality=80, method=6)
board.resize((960, round(960 * H / W)), Image.LANCZOS).save(os.path.join(OUT, "table-960.webp"), quality=78, method=6)
print(json.dumps(boxes))
