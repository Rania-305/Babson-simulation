"""Generates the two shared grey tiles (brick courses, roof slate) in assets/models/.

They are multiplied by vertex color, so one texture serves every brick or roof color.
Run: Blender -b --factory-startup -P textures.py
"""
import os
import random
import sys

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import campus_data

N = 512  # pixels per 3.2 m tile (kit.TEX_SIZE)


def save(name, px):
    img = bpy.data.images.new(name, N, N)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels = [c for v in px for c in (v, v, v, 1.0)]
    img.filepath_raw = os.path.join(campus_data.MODELS, f'{name}.png')
    img.file_format = 'PNG'
    img.save()


def tile(name, seed, courses, per_row, shade):
    """Running-bond tile. shade(tone, f, u) gets the unit's tone and the pixel's place in it."""
    rnd = random.Random(seed)
    h, w = N / courses, N / per_row
    tone = [[rnd.gauss(0.86, 0.055) * (0.8 if rnd.random() < 0.1 else 1) for _ in range(per_row)] for _ in range(courses)]
    out = []
    for y in range(N):
        r = int(y / h)
        for x in range(N):
            u = (x + (w / 2 if r % 2 else 0)) % N
            c = int(u / w) % per_row
            out.append(max(0.45, min(1.0, shade(tone[r][c], y - r * h, u - int(u / w) * w))))
    save(name, out)


if __name__ == '__main__':
    os.makedirs(campus_data.MODELS, exist_ok=True)
    # 10 cm courses: a little oversized so they survive the pixel filter
    tile('brick', 7, 32, 12, lambda t, f, u: 0.64 if f < 2 or u < 2 else t)
    # shadow line under each slate course
    tile('slate', 11, 16, 12, lambda t, f, u: t * (0.72 if f < 4 else 0.84 if u < 2 else 1))
