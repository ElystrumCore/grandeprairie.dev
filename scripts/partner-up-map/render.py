"""Render Partner Up's service-area map from Natural Earth data.

Outputs a relief basemap raster (land, water, terrain) and an SVG overlay
fragment (borders, service area, places) sharing one coordinate system.
"""
import json
import sys as _s
_s.setrecursionlimit(20000)
import math
import sys
from pathlib import Path

import numpy as np
import shapefile
from PIL import Image, ImageDraw, ImageFilter

NE = Path(sys.argv[1])
OUT = Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)

LON0, LON1 = -121.6, -111.6
LAT0, LAT1 = 53.15, 60.45
H = 1200
K = H / (LAT1 - LAT0)
COS = math.cos(math.radians((LAT0 + LAT1) / 2))
W = round((LON1 - LON0) * K * COS)
SS = 2  # supersampling for the raster


def xy(lon, lat, s=1):
    return ((lon - LON0) * K * COS * s, (LAT1 - lat) * K * s)


def in_view(points, pad=1.0):
    return any(LON0 - pad <= x <= LON1 + pad and LAT0 - pad <= y <= LAT1 + pad for x, y in points)


def parts(shape):
    idx = list(shape.parts) + [len(shape.points)]
    return [shape.points[idx[i]:idx[i + 1]] for i in range(len(idx) - 1)]


# ---------- relief ----------
Image.MAX_IMAGE_PIXELS = None
tif = Image.open(NE / "GRAY_HR_SR" / "GRAY_HR_SR.tif")
px_per_deg = tif.width / 360
box = (
    int((LON0 + 180) * px_per_deg), int((90 - LAT1) * px_per_deg),
    int(math.ceil((LON1 + 180) * px_per_deg)), int(math.ceil((90 - LAT0) * px_per_deg)),
)
relief = tif.crop(box).convert("L").resize((W * SS, H * SS), Image.BICUBIC)
relief = relief.filter(ImageFilter.GaussianBlur(1.2 * SS))
r = np.asarray(relief, dtype=np.float32)
flat = float(np.median(r))
shade = np.clip(r / flat, 0.45, 1.22)

# ---------- masks ----------
def mask_from(polys, s=SS):
    m = Image.new("L", (W * s, H * s), 0)
    d = ImageDraw.Draw(m)
    for ring in polys:
        d.polygon([xy(x, y, s) for x, y in ring], fill=255)
    return m


prov = shapefile.Reader(str(NE / "ne_10m_admin_1_states_provinces" / "ne_10m_admin_1_states_provinces"))
fields = [f[0] for f in prov.fields[1:]]
alberta_rings = []
for rec, shp in zip(prov.iterRecords(), prov.iterShapes()):
    if dict(zip(fields, rec)).get("name") == "Alberta":
        alberta_rings = parts(shp)
ab_mask = np.asarray(mask_from(alberta_rings), dtype=np.float32) / 255

lakes = shapefile.Reader(str(NE / "ne_10m_lakes" / "ne_10m_lakes"))
lake_rings = [ring for shp in lakes.iterShapes() for ring in parts(shp) if in_view(ring)]
lakes_na = shapefile.Reader(str(NE / "ne_10m_lakes_north_america" / "ne_10m_lakes_north_america"))
lake_rings += [ring for shp in lakes_na.iterShapes() for ring in parts(shp) if in_view(ring)]
water = mask_from(lake_rings)
wd = ImageDraw.Draw(water)
rivers = shapefile.Reader(str(NE / "ne_10m_rivers_lake_centerlines" / "ne_10m_rivers_lake_centerlines"))
rfields = [f[0] for f in rivers.fields[1:]]
def draw_rivers(reader, base_w):
    flds = [f[0] for f in reader.fields[1:]]
    for rec, shp in zip(reader.iterRecords(), reader.iterShapes()):
        rank = dict(zip(flds, rec)).get("scalerank", 9) or 9
        width = max(1.1, base_w - 0.4 * rank) * SS
        for line in parts(shp):
            if in_view(line):
                wd.line([xy(x, y, SS) for x, y in line], fill=255, width=round(width), joint="curve")


draw_rivers(rivers, 4.4)
draw_rivers(shapefile.Reader(str(NE / "ne_10m_rivers_north_america" / "ne_10m_rivers_north_america")), 3.6)
water_m = np.asarray(water, dtype=np.float32) / 255

# ---------- colour ----------
land_ab = np.array([236, 238, 224], np.float32)     # soft sage
land_out = np.array([244, 244, 240], np.float32)    # neighbouring provinces, quieter
water_c = np.array([158, 190, 216], np.float32)

land = land_out[None, None] * (1 - ab_mask[..., None]) + land_ab[None, None] * ab_mask[..., None]
strength = 1.0 * ab_mask + 0.55 * (1 - ab_mask)
lit = land * (1 + (shade[..., None] - 1) * strength[..., None])
img = lit * (1 - water_m[..., None]) + water_c[None, None] * water_m[..., None]
base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB").resize((W, H), Image.LANCZOS)
base.save(OUT / "service-area-base.webp", "WEBP", quality=80, method=6)
base.save(OUT / "service-area-base.png")

# ---------- SVG overlay ----------
def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    a, b = np.array(pts[0]), np.array(pts[-1])
    ab = b - a
    n = np.hypot(*ab) or 1e-9
    dmax, idx = 0.0, 0
    for i in range(1, len(pts) - 1):
        px, py = pts[i][0] - a[0], pts[i][1] - a[1]
        d = abs(ab[0] * py - ab[1] * px) / n
        if d > dmax:
            dmax, idx = d, i
    if dmax > tol:
        return simplify(pts[: idx + 1], tol)[:-1] + simplify(pts[idx:], tol)
    return [pts[0], pts[-1]]


def path(points, close=False):
    q = [xy(x, y) for x, y in points]
    h = len(q) // 2
    pp = simplify(q[: h + 1], 0.8)[:-1] + simplify(q[h:], 0.8)
    d = "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in pp)
    return d + ("Z" if close else "")


ab_path = " ".join(path(r, True) for r in alberta_rings if len(r) > 50)

AREA = [(-120.0, 60.0), (-115.3, 60.0), (-115.3, 55.6), (-114.75, 55.28), (-119.0, 53.86), (-120.0, 54.0)]
area_path = "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in (xy(lo, la) for lo, la in AREA)) + "Z"

PLACES = [  # name, lon, lat, label side, kind
    ("Grande Prairie", -118.7947, 55.1707, "right", "main"),
    ("Peace River", -117.2898, 56.2333, "right", "town"),
    ("High Level", -117.1361, 58.5169, "right", "town"),
    ("Indian Cabins", -117.0333, 59.8667, "right", "town"),
    ("Slave Lake", -114.7690, 55.2833, "right", "town"),
    ("Grande Cache", -119.1197, 53.8888, "right", "town"),
    ("Edmonton", -113.4938, 53.5461, "right", "outside"),
]
places = []
for name, lon, lat, side, kind in PLACES:
    x, y = xy(lon, lat)
    places.append({"name": name, "x": round(x, 1), "y": round(y, 1), "kind": kind})

json.dump({"W": W, "H": H, "alberta": ab_path, "area": area_path, "places": places,
           "lesser_slave": [round(v, 1) for v in xy(-115.45, 55.47)],
           "x120": round(xy(-120, 57)[0], 1), "y60": round(xy(-117, 60)[1], 1)},
          open(OUT / "overlay.json", "w"))
print("size", W, H)
