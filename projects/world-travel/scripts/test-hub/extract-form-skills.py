"""Compile the Travel brawler's morph frames, charge and attack clips."""
import json
import sys
from contextlib import ExitStack
from hashlib import file_digest, sha256
from pathlib import Path

from PIL import Image

parser, root, out = map(Path, sys.argv[1:])
sys.path.insert(0, str(parser))
from wzpy import WzCanvasProperty, WzFile, WzUolProperty
from wzpy.canvas import decode_canvas

config = json.loads((Path(__file__).resolve().parents[2] / 'content/skills.json').read_text())
hashes = {a['path']: a['sha256'] for a in json.loads((root / 'manifest.json').read_text())['archives']}
locomotion = ['stand', 'walk', 'jump', 'prone', 'fly', 'sit', 'ladder', 'rope']


def archive(stack, name):
    with (root / name).open('rb') as stream:
        if file_digest(stream, 'sha256').hexdigest() != hashes[name]:
            raise ValueError('Unexpected archive ' + name)
    package = WzFile.open(str(root / name), region='EMS')
    stack.callback(package.close)
    return dict(package.root.walk_images())


def resolve(node):
    seen = set()
    while isinstance(node, WzUolProperty):
        if id(node) in seen:
            raise ValueError('Cyclic frame reference')
        seen.add(id(node))
        node = node.parent.get(node.value)
    return node


def frames(branch, images):
    rows = []
    for node in branch.children():
        if not node.name.isdigit():
            continue
        canvas = resolve(node)
        if not isinstance(canvas, WzCanvasProperty):
            raise ValueError('Expected a frame in ' + branch.name)
        props = {c.name: c.value for c in canvas.children() if c.name in ('origin', 'delay', 'lt', 'rb')}
        image = decode_canvas(canvas, region='EMS').convert('RGBA')
        identity = (image.size, sha256(image.tobytes()).digest())
        frame = dict(width=image.width, height=image.height, origin=props['origin'], durationMs=props['delay'])
        images.setdefault(identity, (image, []))[1].append(frame)
        rows.append(dict(frame=node.name, properties=props, visual=frame))
    if not rows:
        raise ValueError('Empty clip ' + branch.name)
    return sorted(rows, key=lambda row: int(row['frame']))


def pack(name, images):
    # Exact, unscaled RGBA frames. Share repeated pixels without sharing origins or hit boxes.
    shelves = []
    width = height = 0
    for image, refs in sorted(images.values(), key=lambda item: -item[0].height):
        shelf = next((r for r in shelves if r[0] + image.width <= 1024), None)
        if shelf is None:
            shelf = [0, height]
            shelves.append(shelf)
            height += image.height
        for ref in refs:
            ref.update(sourceX=shelf[0], sourceY=shelf[1])
        shelf[0] += image.width
        width = max(width, shelf[0])
    page = Image.new('RGBA', (width, height))
    for image, refs in images.values():
        page.paste(image, (refs[0]['sourceX'], refs[0]['sourceY']))
    path = out / (name + '.png')
    page.save(path)
    resource = dict(namespace='resource.Skill', key='travel/' + name,
                    contentVersion='sha256:' + sha256(path.read_bytes()).hexdigest())
    for _, refs in images.values():
        for ref in refs:
            ref.update(pageWidth=width, pageHeight=height, resource=resource)


with ExitStack() as stack:
    skills = archive(stack, 'Skill.wz')
    morphs = archive(stack, 'Morph.wz')
    strings = archive(stack, 'String.wz')['Skill.img'].parse()
    icons = {}
    levels, bodies, effects, images, dragon = {}, {}, {}, {}, {}
    for skill, level in config['levels'].items():
        node = skills[skill[:-4]+'.img'].parse().get('skill/' + skill)
        icon = decode_canvas(resolve(node.get('icon')), region='EMS').convert('RGBA')
        if icon.size != (32, 32):
            raise ValueError('Invalid skill icon ' + skill)
        icon.save(out / (skill + '.png'))
        icons[skill] = strings.get(skill).get('name').value
        props = {c.name: c.value for c in node.get('level/' + str(level)).children()}
        if node.get('action'):
            props['action'] = node.get('action/0').value
        levels[skill] = props
        if 'morph' in props or skill in ('5121004', '5121005'):
            continue
        tracks = [('use', 'effect'), ('hit', 'hit/0')]
        if skill == '5111006':
            # Successive ground columns have authored origins and leading blank delays.
            tracks.extend((f'effect{i}', f'effect{i}') for i in range(4))
        if skill == '5121007':
            tracks.extend([('hit0', 'hit0/0'), ('hit1', 'hit1/0')])
        if skill == '5101003':
            tracks.append(('hit1', 'hit/1'))
            props['attackCount'] = int(props['attackCount'])
        if skill == '5101004':
            tracks.append(('keydown', 'keydown'))
            tracks.extend((f'hit{i}', f'hit/{i}') for i in range(1, 6))
        if skill == '5121001':
            tracks.extend((f'hit{i}', f'hit/{i}') for i in range(1, 3))
            tracks.extend((f'tile{i}', f'tile/{i}') for i in range(4))
        atlas = dragon if skill == '5121001' else images
        effects[skill] = {key: [r['visual'] for r in frames(node.get(path), atlas)]
                          for key, path in tracks}
    pack('attacks', images)
    pack('dragon', dragon)
    for form in config['forms'].values():
        if 'morphId' not in form:
            continue
        mid = form['morphId']
        morph = morphs[mid + '.img'].parse()
        actions = locomotion + [levels[i]['action'] for i in form['bindings'].values() if i in effects or i in ('5121004', '5121005')]
        if mid == '1100':
            actions.append('alert')
        images = {}
        bodies[mid] = {action: frames(morph.get(action), images) for action in sorted(actions)}
        pack(mid, images)
    (out / 'icons.json').write_text(json.dumps(icons))
    (out / 'skills.json').write_text(json.dumps(dict(config=config, levels=levels, bodies=bodies, effects=effects)))
