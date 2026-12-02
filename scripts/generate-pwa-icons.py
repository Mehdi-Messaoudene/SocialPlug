"""Icônes de la prise SocialPlug, équivalentes au SVG source ; Pillow requis."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1] / 'apps/web/public'
icons = root / 'icons'
icons.mkdir(parents=True, exist_ok=True)
scale = 4

def draw_icon(maskable=False):
    image = Image.new('RGBA', (512*scale, 512*scale), '#0866ff' if maskable else (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    def rect(box, radius, fill):
        draw.rounded_rectangle(tuple(round(x*scale) for x in box), radius=radius*scale, fill=fill)
    if not maskable:
        rect((0, 0, 511, 511), 112, '#0866ff')
    rect((202, 125, 228, 205), 13, 'white')
    rect((284, 125, 310, 205), 13, 'white')
    rect((164, 182, 348, 318), 42, 'white')
    points = [(256, 308), (256, 340)]
    for step in range(1, 81):
        t = step / 80
        x = (1-t)**3*256 + 3*(1-t)**2*t*256 + 3*(1-t)*t*t*228 + t**3*192
        y = (1-t)**3*340 + 3*(1-t)**2*t*376 + 3*(1-t)*t*t*406 + t**3*406
        points.append((x, y))
    points.append((172, 406))
    draw.line([(round(x*scale), round(y*scale)) for x,y in points], fill='white', width=28*scale, joint='curve')
    draw.ellipse((158*scale, 392*scale, 186*scale, 420*scale), fill='white')
    return image

image = draw_icon()
for size in (16, 32, 192, 512):
    image.resize((size, size), Image.Resampling.LANCZOS).save(icons/f'icon-{size}.png', optimize=True)
image.resize((180, 180), Image.Resampling.LANCZOS).save(icons/'apple-touch-icon.png', optimize=True)
draw_icon(True).resize((512, 512), Image.Resampling.LANCZOS).save(icons/'icon-maskable-512.png', optimize=True)
image.resize((512,512),Image.Resampling.LANCZOS).save(root/'favicon.ico', format='ICO', sizes=[(16,16),(32,32),(48,48)])
print('Favicon ICO et six icônes PNG générées ; aucune dépendance produit ajoutée.')
