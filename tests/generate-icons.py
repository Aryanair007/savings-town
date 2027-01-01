"""Generate crisp Swiss Minimal 3D PNG icons (192x192, 512x512, maskable-512)."""
import os
import struct
import zlib

os.makedirs("icons", exist_ok=True)


def write_png(path, width, height, rgba_bytes):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)
        raw.extend(rgba_bytes[y * stride:(y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def hex_rgba(h, a=255):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def in_round_rect(x, y, cx, cy, hw, hh, r):
    dx = max(abs(x - cx) - (hw - r), 0.0)
    dy = max(abs(y - cy) - (hh - r), 0.0)
    return dx * dx + dy * dy <= r * r


def in_poly(x, y, pts):
    inside = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def render_icon(size, maskable=False):
    bg = hex_rgba("#292B2D")
    slab_top = hex_rgba("#D5D7D3")
    slab_left = hex_rgba("#9FA2A0")
    slab_right = hex_rgba("#777B7D")
    b_top = hex_rgba("#ECEEEB")
    b_left = hex_rgba("#C5C7C3")
    b_right = hex_rgba("#8C908E")
    lime = hex_rgba("#B8F500")
    lime_left = hex_rgba("#9BD100")
    lime_right = hex_rgba("#7CA800")

    art_scale = 0.78 if maskable else 1.0
    buf = bytearray(size * size * 4)

    for py in range(size):
        for px in range(size):
            nx = (px + 0.5) / size * 512.0
            ny = (py + 0.5) / size * 512.0

            if maskable or in_round_rect(nx, ny, 256, 256, 256, 256, 112):
                col = bg
                ax = (nx - 256.0) / art_scale + 256.0
                ay = (ny - 256.0) / art_scale + 256.0

                # Concrete floating island
                if in_poly(ax, ay, [(256, 286), (382, 344), (256, 404), (130, 344)]):
                    col = slab_top
                if in_poly(ax, ay, [(130, 344), (256, 404), (256, 432), (130, 372)]):
                    col = slab_left
                if in_poly(ax, ay, [(256, 404), (382, 344), (382, 372), (256, 432)]):
                    col = slab_right

                # Concrete hero tower
                if in_poly(ax, ay, [(186, 144), (256, 176), (256, 342), (186, 310)]):
                    col = b_left
                if in_poly(ax, ay, [(256, 176), (326, 144), (326, 310), (256, 342)]):
                    col = b_right
                if in_poly(ax, ay, [(256, 112), (326, 144), (256, 176), (186, 144)]):
                    col = b_top
                # Electric lime roof crown
                if in_poly(ax, ay, [(256, 102), (308, 126), (256, 150), (204, 126)]):
                    col = lime

                # Minimal architectural windows
                for wy in (200, 244):
                    if in_poly(ax, ay, [(204, wy), (238, wy + 16), (238, wy + 36), (204, wy + 20)]):
                        col = bg
                    if in_poly(ax, ay, [(274, wy + 16), (308, wy), (308, wy + 20), (274, wy + 36)]):
                        col = lime if wy == 200 else bg

                # Geometric electric-lime tree
                if 336 <= ax <= 346 and 314 <= ay <= 338:
                    col = bg
                if in_poly(ax, ay, [(314, 288), (341, 302), (341, 322), (314, 308)]):
                    col = lime_left
                if in_poly(ax, ay, [(341, 302), (368, 288), (368, 308), (341, 322)]):
                    col = lime_right
                if in_poly(ax, ay, [(341, 246), (368, 288), (341, 302), (314, 288)]):
                    col = lime
            else:
                col = (0, 0, 0, 0)

            i = (py * size + px) * 4
            buf[i] = col[0]
            buf[i + 1] = col[1]
            buf[i + 2] = col[2]
            buf[i + 3] = col[3]

    return buf


write_png("icons/icon-192.png", 192, 192, render_icon(192, False))
write_png("icons/icon-512.png", 512, 512, render_icon(512, False))
write_png("icons/maskable-512.png", 512, 512, render_icon(512, True))
print("Regenerated Swiss Minimal 3D PNG icons.")
