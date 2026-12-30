"""Import supplemental avatar parts from the supplied Unity exports."""
import hashlib
import json
import posixpath
import struct
import sys
from pathlib import Path

import UnityPy

ROOT = Path(__file__).resolve().parent
ITEMS = {"01051864": "Longcoat", "01004829": "Cap", "00064070": "Hair",
         "01472297": "Weapon", "01102088": "Cape", "01000161": "Cap",
         "01053257": "Longcoat"}
JSON_BUNDLE = "json_c32a59ee3c932de5a701d0a99da05c7d.bundle"
SHEET_BUNDLE = "spritesheet_20e010fab3671bb1376e25716a42edd6.bundle"


def check(condition, detail):
    if not condition:
        raise ValueError(detail)


def character_nodes(raw, item):
    # Unity MonoBehaviour header and eight-byte name, then WZJS v6 table offsets.
    header = struct.unpack_from("<36I", raw, 40)
    body = raw[184:]
    check(raw[32:40].decode() == item and body[:8] == b"WZJS\x06\0\0\0"
          and header[-1] == len(body), item)

    def strings(index):
        count, start, offsets = header[index:index+3]
        bounds = struct.unpack_from(f"<{count + 1}I", body, offsets)
        return [body[start+a:start+b].decode() for a, b in zip(bounds, bounds[1:])]

    names, paths, values = map(strings, (26, 29, 32))
    tree, links, canvases = {"": {}}, {}, set()
    for j in range(1, header[0]):
        kind, name, index, _, _, _, full, _ = struct.unpack_from("<8i", body, header[1] + j*32)
        path = paths[full]
        parent, _, key = path.rpartition("/")
        node = tree[parent]
        check(key == names[name] and path not in tree and key not in node, path)
        if kind in (2, 18, 19):
            value = {}
            if kind != 2:
                canvases.add(path)
        elif kind == 5:
            value, = struct.unpack_from("<h", body, header[9] + 2*index)
        elif kind == 6:
            value, = struct.unpack_from("<i", body, header[11] + 4*index)
        elif kind == 11:
            value = values[index]
        elif kind == 12:
            if key == "$inlink":
                links[parent] = values[index]
                continue
            links[path] = posixpath.normpath(posixpath.join(parent, values[index]))
            value = {}
        elif kind == 14:
            xy = struct.unpack_from("<2f", body, header[17] + 8*index)
            check(all(x.is_integer() for x in xy), path)
            value = list(map(int, xy))
        else:
            raise ValueError((path, kind))
        tree[path] = node[key] = value
    return tree, links, canvases


def sprite_table(raw, path):
    offset = 40

    def read(fmt):
        nonlocal offset
        result = struct.unpack_from("<" + fmt, raw, offset)
        offset += struct.calcsize("<" + fmt)
        return result

    def integer():
        return read("I")[0]

    def string():
        nonlocal offset
        size = integer()
        value = raw[offset:offset+size].decode()
        offset += (size + 3) // 4 * 4
        return value

    check(string() == path and integer() == 1, path)
    string()  # atlas GUID
    check(read("II") == (0, 0), path)
    sprites, refs = [], {}
    for _ in range(integer()):
        key = string()
        page, *rect, px, py = read("i6f")
        check(key not in refs and all(part.isalnum() for part in key.split("/")), key)
        check(page == 0 and all(x.is_integer() for x in rect), key)
        refs[key] = (len(sprites), px, py)
        sprites.append((key, *map(int, rect)))
    for _ in range(integer()):
        key, index = string(), integer()
        check(key not in refs, key)
        refs[key] = (index, *refs[sprites[index][0]][1:])
    # An alias may share the rectangle but override the pivot.
    for _ in range(integer()):
        key = string()
        check(key not in refs, key)
        refs[key] = read("Iff")
    check(integer() == 0 and offset == len(raw), path)
    return sprites, refs


def write_json(path, value):
    path.write_bytes((json.dumps(value, indent=2, ensure_ascii=False) + "\n").encode())


def export(item, raw, sheet, image):
    directory = ROOT / item
    tree, links, canvases = character_nodes(raw, item)
    sprites, refs = sprite_table(sheet, f"Character/{ITEMS[item]}/{item}")
    check(refs.keys() == canvases | links.keys(), item)
    files = {}

    def record(name):
        files[name] = hashlib.sha256((directory / name).read_bytes()).hexdigest()

    for key, x, y, w, h in sprites:
        check(0 <= x < x+w <= image.width and 0 <= y < y+h <= image.height, key)
        name = "sprites/" + key + ".png"
        path = directory / name
        path.parent.mkdir(exist_ok=True, parents=True)
        # Unity stores bottom-left rectangles. UnityPy returns a top-down image.
        image.crop((x, image.height-y-h, x+w, image.height-y)).save(path)
        record(name)
    for key, (index, px, py) in refs.items():
        node = tree[key]
        if key in links:
            target = links[key]
            check(target in canvases and refs[target][0] == index, (key, target))
            if key not in canvases:
                node.update(tree[target])
        source, _, _, w, h = sprites[index]
        origin = [round(w*px), round(h*(1-py))]
        check(node["origin"] == origin, (key, node["origin"], origin))
        if not key.startswith("info/"):
            check(node.get("map") and node.get("z"), key)
        node.update(resource="sprites/" + source, width=w, height=h)

    look = tree[""]
    write_json(directory / "look.json", look)
    record("look.json")
    print(item, len(look)-1, "actions,", len(refs), "references,", len(sprites), "sprites")
    return {"slot": ITEMS[item].lower(), "files": files}


def main(source):
    env = UnityPy.load(str(source / JSON_BUNDLE))
    nodes = {item: env.container[f"Assets/WzAssets/Json/Character/{folder}/{item}.wzjson"]
             .deref().get_raw_data() for item, folder in ITEMS.items()}
    del env
    env = UnityPy.load(str(source / SHEET_BUNDLE))
    manifest = {}
    for item, folder in ITEMS.items():
        base = f"Assets/WzAssets/SpriteSheet/CN/Character/{folder}/{item}"
        sheet = env.container[base + ".asset"].deref().get_raw_data()
        image = env.container[base + "_0.png"].read().image
        manifest[item] = export(item, nodes[item], sheet, image)
    write_json(ROOT / "manifest.json", manifest)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
