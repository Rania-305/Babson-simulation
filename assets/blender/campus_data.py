"""Campus data for the model scripts: footprints, heights and palette.

Mirrors js/config.js (projection, PALETTE) and cleanRing() in js/map/campus.js so
models land exactly on the footprints the game uses. x = metres east, y = metres north.
"""
import json
import math
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
MODELS = os.path.join(REPO, 'assets', 'models')

ORIGIN_LAT, ORIGIN_LON = 42.2955, -71.2665
KX = 111320 * math.cos(math.radians(ORIGIN_LAT))
KY = 110540


def project(lat, lon):
    return ((lon - ORIGIN_LON) * KX, (lat - ORIGIN_LAT) * KY)


def _load(name):
    with open(os.path.join(REPO, 'data', name), encoding='utf-8') as f:
        return json.load(f)


_osm = None


def meta():
    return _load('campus-meta.json')


def osm():
    global _osm
    _osm = _osm or _load('campus-osm.json')
    return _osm


def area(pts):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1])) / 2


def footprint(way_id):
    """Counter-clockwise footprint ring in map metres."""
    way = next(e for e in osm()['elements'] if e['id'] == way_id and e.get('geometry'))
    ring = [project(g['lat'], g['lon']) for g in way['geometry']][:-1]
    pts = []
    for p in ring:
        if not pts or math.dist(p, pts[-1]) > 0.05:
            pts.append(p)
    return pts if area(pts) > 0 else pts[::-1]


def _srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def palette():
    """PALETTE from js/config.js as linear RGB, so the models never drift from the tokens."""
    with open(os.path.join(REPO, 'js', 'config.js'), encoding='utf-8') as f:
        body = f.read().split('export const PALETTE', 1)[1]
    out = {}
    for name, hexv in re.findall(r'(\w+):\s*0x([0-9a-fA-F]{6})', body):
        out[name] = tuple(_srgb_to_linear(int(hexv[i:i + 2], 16) / 255) for i in (0, 2, 4))
    return out
