"""Build the map figure markup from overlay.json."""
import json
import sys

d = json.load(open(sys.argv[1]))
W, H = d["W"], d["H"]

def place(p):
    x, y, kind, name = p["x"], p["y"], p["kind"], p["name"]
    r = 10 if kind == "main" else 7
    # Places outside the area sit near the right edge, so label them on the left.
    if kind == "outside":
        label = f'<text x="{x - r - 8:.1f}" y="{y + 10:.1f}" text-anchor="end">{name}</text>'
    else:
        label = f'<text x="{x + r + 8:.1f}" y="{y + 10:.1f}">{name}</text>'
    return f'<g class="place {kind}"><circle cx="{x}" cy="{y}" r="{r}"/>{label}</g>'


lx, ly = d["lesser_slave"]
svg = f'''<svg class="map-overlay" viewBox="0 0 {W} {H}" aria-hidden="true" focusable="false">
              <path class="province" d="{d['alberta']}"/>
              <path class="area" d="{d['area']}"/>
              <text class="region" x="{W/2:.0f}" y="{d['y60'] - 26:.0f}" text-anchor="middle">NORTHWEST TERRITORIES</text>
              <text class="region" transform="translate({d['x120'] / 2 + 10:.0f} 520) rotate(-90)" text-anchor="middle">BRITISH COLUMBIA</text>
              <text class="region big" x="745" y="560" text-anchor="middle">ALBERTA</text>
              <text class="water" x="{lx - 10:.0f}" y="{ly - 30:.0f}" text-anchor="middle">Lesser Slave Lake</text>
              {"".join(place(p) for p in d["places"])}
            </svg>'''
print(svg)
