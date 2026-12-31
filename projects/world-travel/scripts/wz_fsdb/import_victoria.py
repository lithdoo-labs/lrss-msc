"""Create an isolated FSDB for cumulative Victoria Island batches from the pinned CMS archive."""
import argparse
import json
import shutil
from contextlib import ExitStack, closing
from pathlib import Path
from runpy import run_path

import import_adventure_field as field
from audit_helios import WZ, require, rows
from build_helios_slice import export_life
from import_prairie import canvas, cms, export_body, mob
from import_deep import export_clip

SCRIPTS = Path(__file__).resolve().parents[1]
BATCHES = json.loads((SCRIPTS / 'm11/maps.json').read_bytes())


def read_rows(path):
    return [json.loads(line) for line in path.read_bytes().splitlines()]


def order_portals(dest, maps, ids):
    # The physical property order differs from the numeric WZ child ID in
    # several maps. Spawn decisions and the reviewed graph use the child ID.
    for mid in ids:
        group = maps[f'Map/Map{mid[0]}/{mid}.img'].parse().get('portal')
        order = [int(p.name) for p in group.children()]
        path = dest / '[group]map.Portal' / f'map.{mid}.jsonl'
        portals = read_rows(path)
        require(sorted(order) == list(range(len(portals))), 'portal sequence ' + mid)
        if order != sorted(order):
            mob.write_rows(path, [p for _,p in sorted(zip(order, portals))])


# #103. The first batch and exact Obj row/resource for each reviewed r=1
# placement. The flag's meaning is unresolved, so do not infer any motion.
REVIEWED_ORNAMENTS = {
    '102000004': (3, {0: 'acc1/lv200/warrior/0', 1: 'acc1/lv200/warrior/1'}),
    '103000008': (3, {0: 'acc1/lv200/thief/0', 2: 'acc1/lv200/thief/2'}),
    '120000000': (6, {
        61: 'acc9/nautilus/cannon/0',
        81: 'acc9/nautilus/shark/0', 82: 'acc9/nautilus/shark/1',
        83: 'acc9/nautilus/shark/2', 84: 'acc9/nautilus/shark/3',
        85: 'acc9/nautilus/shark/4', 86: 'acc9/nautilus/shark/5',
        87: 'acc9/nautilus/shark/10', 88: 'acc9/nautilus/shark/11',
        183: 'acc9/nautilus/land/20', 184: 'acc9/nautilus/land/19',
        188: 'acc9/nautilus/land/18', 189: 'acc9/nautilus/land/17',
    }),
    '120000200': (6, {3: 'acc9/inside/back/3', 7: 'acc9/inside/back/3'}),
}


def normalize_visual_rows(out, dest, ids, stage):
    # Keep the archive and its converted tables intact. Only adjust staging data.
    defaults, ornaments = [], []
    pending = {(mid, index): key.split('/')
               for mid, (batch, entries) in REVIEWED_ORNAMENTS.items() if batch <= stage
               for index, key in entries.items()}
    for mid in ids:
        path = dest / '[group]map.Back' / f'map.{mid}.jsonl'
        backs = read_rows(path)
        for index, row in enumerate(backs):
            if row.get('bS') and ('ani' not in row or 'front' not in row):
                defaults.append([mid, index])
                row.setdefault('ani', 0)
                row.setdefault('front', 0)
        mob.write_rows(path, backs)
        path = dest / '[group]map.Obj' / f'map.{mid}.jsonl'
        if not path.exists():
            continue
        objects = read_rows(path)
        for index, row in enumerate(objects):
            if not row.get('r'):
                continue
            key = [row.get(k) for k in ('oS', 'l0', 'l1', 'l2')]
            require(type(row['r']) is int and row['r'] == 1 and pending.pop((mid, index), None) == key,
                    f'#103 unexpected ornament {mid}/{index} {key}')
            ornaments.append(dict(mapId=mid, index=index, source=dict(row)))
            del row['r']
        mob.write_rows(path, objects)
    require(not pending, f'#103 missing ornaments {sorted(pending)}')
    tiles = dest / '[group]map.TileFrame/map.tile.blueCave2.jsonl'
    depths = []
    if tiles.exists():
        frames = read_rows(tiles)
        for frame in frames:
            if 'z' not in frame:
                require(frame['u'] == 'bsc' and frame['no'] in (0,1,2), frame['resource'])
                # All other Victoria bsc tiles including blueCave use the base layer.
                frame['z'] = 0
                depths.append(frame['resource'])
        mob.write_rows(tiles, frames)
    mob.write_json(out / 'visual-adoption.json', dict(staticBackgrounds=defaults,
                   baseTileDepth=depths, ornaments=ornaments))


def exclude_reversed_rope(out, dest):
    # #102. The gap between ropes 5 and 7 has a landing at y=435.
    # Only the reviewed, reversed two-pixel segment is excluded.
    path = dest / '[group]map.Rope/map.105040302.jsonl'
    ropes = read_rows(path)
    invalid = [r for r in ropes if r['y1'] >= r['y2']]
    valid = [r for r in ropes if r['y1'] < r['y2']]
    require(invalid == [dict(id=6, x=-414, y1=374, y2=372, l=1, uf=0, page=3)], '#102 source')
    require([r['id'] for r in valid] == [1, 2, 3, 4, 5, 7, 8, 9], '#102 remaining ropes')
    mob.write_json(out / 'excluded-rope.json', dict(issue=102, mapId='105040302', rows=invalid,
                   sourceCount=len(ropes), retainedCount=len(valid)))
    mob.write_rows(path, valid)


def derive_layout(out, dest, ids, stage):
    wide = []
    for mid in ids:
        path = dest / '[group]map.Back' / f'map.{mid}.jsonl'
        for row in read_rows(path):
            if row.get('bS') == 'grassySoil' and row.get('no') == 2 and not row.get('ani'):
                wide.append(mid)
    require(len(set(wide)) == len(wide) == sum([6, 3, 9, 6, 0, 0][:stage]), 'wide backdrops')
    layout = out / 'back-layout.json'
    run_path(str(SCRIPTS / 'test-hub/derive-back.py'))['split_back'](dest, layout, wide)
    for mid, derived in json.loads(layout.read_bytes())['derivedBackRows'].items():
        mob.write_rows(dest / '[group]map.Back' / f'map.{mid}.jsonl', derived)
    if '105040302' in ids:
        exclude_reversed_rope(out, dest)


def export_encounters(out, dest, archives, ids):
    result = dict(attacks={}, skills={}, reactors={}, bindings={})
    templates = set()
    for mid in ids:
        source = archives['Map'][f'Map/Map{mid[0]}/{mid}.img'].parse()
        placements = [dict(sourceIndex=i, **r) for i, r in enumerate(rows(source.get('life'))) if r['type'] == 'm']
        if placements:
            for placement in placements:
                # The CMS default is unflipped. Keep explicit values subject to validation.
                placement.setdefault('f', 0)
            templates.update(r['id'] for r in placements)
            mob.write_rows(dest / '[group]mob.Placement' / f'map.{mid}.jsonl', placements)
        for index, item in enumerate(rows(source.get('reactor'))):
            rid = item['id']
            node = archives['Reactor'][rid + '.img'].parse().get('0/0')
            key = 'reactor.' + rid + '.0.0'
            row = canvas(node, dest, 'Map', key)
            frame = dict(key=key, origin=row['properties']['origin'], width=row['width'], height=row['height'],
                         sha256=mob.digest(dest / '[resource]Map' / (key + '.png')))
            result['reactors'].setdefault(mid, []).append(dict(
                formatVersion=1, templateId=rid, frames=[frame], states=[dict(frame=0, transitions=[])],
                placements=[dict(mapId=mid, index=index, **item)]))
    names = archives['String']['Mob.img'].parse()
    skills = archives['Skill']['MobSkill.img'].parse()
    for tid in sorted(templates):
        root = archives['Mob'][tid + '.img'].parse()
        info = mob.property_value(root.get('info'))
        target = str(info.get('link', tid))
        if target != tid:
            root = archives['Mob'][target + '.img'].parse()
            require(not root.get('info/link'), target)
        actions = export_body(root, tid, dest, info, names)
        for action in actions:
            if not action.startswith('attack'):
                continue
            properties, clips = {}, {}
            for item in root.get(action + '/info').children():
                if item.name in ('hit', 'effect', 'areaWarning', 'ball'):
                    clips[item.name] = export_clip(item, dest, 'Mob', f'mob/{tid}/{action}/{item.name}')
                else:
                    properties[item.name] = mob.property_value(item)
            result['attacks'].setdefault(tid, []).append(dict(action=action, properties=properties, clips=clips))
        if 'ban' in info:
            destination = info['ban']['banMap']['0']
            require(tid == '5090000' and destination == {'field':103000100, 'portal':'sp'}, tid)
            portals = read_rows(dest / '[group]map.Portal/map.103000100.jsonl')
            matches = [dict(sourceIndex=i, **p) for i,p in enumerate(portals)
                       if p['pt'] == 0 and p['pn'] == destination['portal']]
            require(matches, 'missing subway ticket booth spawn')
            result.setdefault('banish', {})[tid] = dict(destination=destination, matchingPortals=matches)
        for binding in info.get('skill', {}).values():
            result['bindings'].setdefault(tid, []).append(binding)
            sid, level = binding['skill'], binding['level']
            key = f'{sid}/level/{level}'
            if key in result['skills']:
                continue
            props, clips = {}, {}
            for item in skills.get(key).children():
                if item.name == 'tile':
                    require(sid == 131 and len(item.children()) == 11, key)
                    for variant in item.children():
                        name = 'tile/' + variant.name
                        clips[name] = dict(frames=export_clip(variant, dest, 'MobSkill', f'{sid}/{level}/{name}'))
                    continue
                if item.name not in ('affected', 'effect', 'mob', 'mob0'):
                    props[item.name] = mob.property_value(item)
                    continue
                meta = {p.name: mob.property_value(p) for p in item.children() if not p.name.isdecimal()}
                frames = export_clip(item, dest, 'MobSkill', f'{sid}/{level}/{item.name}')
                clips[item.name] = dict(frames=frames, **meta)
            result['skills'][key] = dict(props=props, clips=clips)
    mob.write_json(out / 'victoria.json', result)


def build(out, wz, stage, converted=None):
    out.mkdir(parents=True, exist_ok=True)
    ids = [mid for n in range(1, stage + 1) for mid in BATCHES[str(n)]]
    dest = out / 'content/[FSDB]adventure'
    dest.mkdir(parents=True, exist_ok=True)
    for source in (SCRIPTS.parent / 'content/[FSDB]adventure').iterdir():
        if source.is_dir() and ']avatar' in source.name.lower():
            shutil.copytree(source, dest / source.name, dirs_exist_ok=True)
    manifest = wz / 'manifest.json'
    require(mob.digest(manifest) == '65335bb2a5dacc431c5a218456963162ce0db099b1c35b50bfcffdfa56e7cd4d', 'CMS manifest')
    pins = {e['path']: e['sha256'] for e in json.loads(manifest.read_bytes())['archives']}
    with ExitStack() as stack:
        def archive(name):
            file = name + '.wz'
            require(mob.digest(wz / file) == pins[file], file)
            return stack.enter_context(closing(cms.open_package(wz, file)))

        package = archive('Map')
        if converted is None:
            converted = out / 'cms'
            store = cms.Store(converted, roundtrip=False)
            cms.convert_map_package(store, package, 'phase1', set(ids))
            cms.emit_metadata(store)
            require(not store.errors and not store.collisions, 'Victoria conversion')
        field.SOURCE, field.DEST = converted, dest
        field.import_maps(tuple(ids), keep_existing=True)
        normalize_visual_rows(out, dest, ids, stage)
        derive_layout(out, dest, ids, stage)
        maps = dict(package.root.walk_images())
        order_portals(dest, maps, ids)
        export_life(out, wz, dest, maps, ids)
        archives = {name: dict(archive(name).root.walk_images()) for name in ('Mob', 'String', 'Skill', 'Reactor')}
        export_encounters(out, dest, dict(archives, Map=maps), ids)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--stage', type=int, choices=range(1, 7), required=True)
    parser.add_argument('--parser-root', type=Path, required=True)
    parser.add_argument('--wz-root', type=Path, default=WZ)
    parser.add_argument('--converted', type=Path)
    args = parser.parse_args()
    cms.load_dependencies(args.parser_root.resolve())
    build(args.out.resolve(), args.wz_root.resolve(), args.stage, args.converted)
