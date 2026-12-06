# Partner Up service-area map

`render.py` builds `public/partner-up/service-area.webp` (land, lakes, rivers and shaded relief) and `overlay.json`. `compose.py` turns `overlay.json` into the `<svg class="map-overlay">` markup in `partner-up/index.html`. The service-area outline is traced from the foundation's Google My Maps "Service Area".

Data: [Natural Earth](https://www.naturalearthdata.com/) 1:10m (public domain): admin-1 states and provinces, lakes, lakes (North America), rivers and lake centerlines, rivers (North America), and GRAY_HR_SR shaded relief. Unzip each into its own folder under one directory.

```bash
python -m venv env && env/bin/pip install numpy pyshp pillow
env/bin/python render.py <natural-earth-dir> <out-dir>
env/bin/python compose.py <out-dir>/overlay.json > overlay.svg
```
