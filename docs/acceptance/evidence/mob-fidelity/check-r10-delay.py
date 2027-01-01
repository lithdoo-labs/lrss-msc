"""Focused source check for r10 item 09. Read only the local M11 metadata and pinned references."""
from collections import Counter
from contextlib import ExitStack
import json
import os
from pathlib import Path
import subprocess
import sys

from probe import ROOT, child, cms, digest, fixed_source, indexed, load, prop, require

WT = ROOT / 'projects/world-travel'
READ_M11 = """
import {readInstalledBundle} from './tools/pwa/offline-release.mjs';
import {decodeEntry} from './projects/world-travel/scripts/test-hub/field-codec.mjs';
const stage=await readInstalledBundle(process.argv[2])
const seen=new Map();
for(const e of stage.content) {
    if(e.namespace!=='struct.AdventureFieldPlan'||!e.key.startsWith('map')) continue;
    const p=decodeEntry(e);
    for(const {templates} of [p.mobPlan,...(p.mobSuccessors??[])]) for(const t of templates) for(const a of t.ordinaryAttacks) {
        const key = t.templateId+'/'+a.action;
        const clips = {};
        for(const [name,clip] of Object.entries({body:a.body,...a.clips})) {
            if(!['body','hit','ball','effect'].includes(name)) continue;
            clips[name] = clip.frames.map(f=>[f.sourceFrame,f.sourceDelay]);
        }
        const value = [a.sourceType,clips];
        if(seen.has(key)&&JSON.stringify(seen.get(key))!==JSON.stringify(value)) throw Error(key);
        seen.set(key,value);
    }
}
console.log(JSON.stringify(Object.fromEntries([...seen].sort())));
"""


def references():
    base = ROOT / '.work/references'
    for name, pin in [('maplestory-v62-decomp', 'e7e4ca75337fbb9581127614f7de8b6bfa83e4be'),
                      ('openms', '07994de02756356e3e025e3aca9e79433898d2c8')]:
        rev = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=base / name, text=True)
        require(rev.strip() == pin, name)
    src = base / 'maplestory-v62-decomp/src'

    def sites(chunk, *lines):
        code = (src / f'lifted/msmain/chunk_{chunk}.c').read_text(encoding='utf8')
        for line in lines:
            require(f'/* {line} */' in code, f'{chunk} {line}')

    # Body and layer loaders use the same variant helper with independent default arguments.
    convert = (src / 'c/gmsv62/FUN_00412550.c').read_text(encoding='utf8')
    require('sVar1 != 0' in convert and 'sVar1 != 10' in convert and
            'uVar3 = *(undefined4 *)(unaff_EBP + 0xc)' in convert, 'variant fallback')
    sites('00102', '0040a970 push 0x78', '0040a978 push 0x474', '0040a9a4 call 0x412550',
          '0040a9a9 mov dword ptr [edi + 0x4c], eax')
    sites('0010a', '0042b666 call 0x42e3f0')
    sites('0010b', '0042e529 call 0x42e5bf', '0042e9c2 call 0x42ea7d',
          '0042ea8d push 0x78', '0042ea95 push 0x474', '0042eae0 call 0x412550',
          '0042eae5 mov dword ptr [ebp - 0x1c], eax', '0042ed26 push dword ptr [ebp - 0x1c]',
          '0042ed67 call 0x4250ac')
    sites('00171', '005c5faf call 0x40a66d', '005c617c mov eax, dword ptr [edi + 0x4c]',
          '005c61ca call 0x4250ac', '005c645b call 0x40a66d', '005c648d add eax, dword ptr [edx + 0x4c]',
          '005c77fe mov eax, dword ptr [esi + 0x78]', '005c7817 or dword ptr [ebp - 0x1c], 0xffffffff',
          '005c7847 mov eax, dword ptr [esi + 0x80]', '005c79c1 call 0x5ca3b4',
          '005c79e3 inc dword ptr [ebp - 0x1c]', '005c7a14 mov esi, dword ptr [esi + 0xa4]',
          '005c7dcc lea eax, [esi + 0x20]', '005c7ee4 call 0x42e5bf')
    sites('00172', '005ca745 push 0', '005ca74d push 0xb60', '005ca776 call 0x412550',
          '005ca79c je 0x5cad41', '005ca7a3 je 0x5cab05', '005ca7f6 call 0x42e5bf')
    sites('00173', '005cc5b1 call 0x5c6409', '005cc656 call 0x5c5f49', '005cc65e cmp eax, 0xc',
          '005cc663 cmp eax, 0x14', '005cc685 call 0x5cdf7c', '005cc6be cmp eax, 0x15',
          '005cc6c3 cmp eax, 0x19', '005cdfe7 call 0x4e67c9', '005ce015 lea edi, [ebx + 0x80]',
          '005ce02e mov eax, dword ptr [esi + 0x74]', '005ce03c mov eax, dword ptr [esi + 0x88]',
          '005ce046 mov dword ptr [ebx + 0x78], eax', '005ce054 mov ecx, dword ptr [esi + 0xc]',
          '005ce247 lea eax, [esi + 0x7c]', '005ce3b2 call 0x5d157a', '005ce3d2 lea ecx, [edi + 0x20]',
          '005ce3f9 call 0x402f41')
    sites('00174', '005d0897 call 0x4e67c9', '005d08a7 add eax, 0x78',
          '005d0933 cmp dword ptr [eax + 0x84], edi', '005d09a9 call 0x42b613')
    sites('00176', '005dc255 push 0x674', '005dc2dd lea esi, [eax + 0x74]',
          '005dc312 push 0x3d8', '005dc396 lea esi, [eax + 0x78]',
          '005dc3cb push 0x420', '005dc44f lea esi, [eax + 0x7c]')
    evidence = (base / 'openms/docs/client-evidence.md').read_text(encoding='utf8')
    tools = (base / 'openms/client/tools/life-data.js').read_text(encoding='utf8')
    require('0x0043f768` reads frame `delay` with default **120 ms**' in evidence and
            'kind === "npc" ? 180 : null' in tools and 'untimed first-frame preview' in tools, 'OpenMS')


def delays(node):
    return [prop(frame, 'delay') for frame in indexed(node)]


def boss(mobs):
    clock = mobs['8500001.img'].parse()
    slots = indexed(child(child(clock, 'info'), 'skill'))
    require(any([prop(slot, key) for key in ('skill', 'level', 'action', 'effectAfter')] == [126, 1, 2, 0]
                for slot in slots), 'skill2 binding')
    for k in range(1, 5):
        require(delays(child(clock, f'skill{k}')) == [None if k == 2 else 70] * 15, f'skill{k}')
    for tid in [8500001, 9500180, 9500331]:
        for k, after in enumerate([810, 0, 540], 2):
            info = child(child(mobs[f'{tid}.img'].parse(), f'attack{k}'), 'info')
            effect = child(info, 'effect')
            require(prop(info, 'attackAfter') == after and all(f.name.isdigit() for f in effect.children())
                    and delays(effect) == [None] + [90] * 13 + [None], f'{tid} attack{k}')
            for f in [child(effect, '0'), child(effect, '14')]:
                require((f.width, f.height) == (15, 38), 'end caps')
    extra = child(child(child(clock, 'attack3'), 'info'), 'effect0')
    require(prop(extra, 'effectType') == 1 and prop(extra, 'delay') == 1100 and len(indexed(extra)) == 5
            and all(all(v is not None for v in delays(g)) for g in indexed(extra)), 'effect0 variants')
    info = child(child(mobs['8150000.img'].parse(), 'attack1'), 'info')
    require(prop(info, 'attackAfter') == 400 and prop(info, 'type') == 2, '8150000')
    for name in ('hit', 'ball'):
        track = child(info, name)
        require(all(f.name.isdigit() for f in track.children()) and delays(track) == [None] * 3, name)
    print('BB 8500001 15 body + 6 effect, 8150000 3 hit + 3 ball')


def travel(mobs, stage):
    meta = json.loads(subprocess.check_output(['node', '--input-type=module', '-', str(stage)],
                                              input=READ_M11, cwd=ROOT, text=True))
    counts, templates, paths = Counter(), set(), set()
    total = 0
    for key, (kind, clips) in meta.items():
        tid, action = key.split('/')
        root = mobs[f'{tid}.img'].parse()
        link = prop(child(root, 'info'), 'link')
        if link is not None:
            root = mobs[f'{link}.img'].parse()
        body = child(root, action)
        info = child(body, 'info')
        for name, frames in clips.items():
            absent = [number for number, value in frames if value is None]
            if not absent:
                continue
            track = body if name == 'body' else child(info, name)
            numbers = sorted((c.name for c in track.children() if c.name.isdigit()), key=int)
            require(prop(info, 'type') == kind and [n for n, _ in frames] == numbers and
                    [d for _, d in frames] == delays(track), f'{key}/{name} source')
            if name == 'effect':
                require(all(f.name.isdigit() for f in track.children()), f'{key} main track')
            suffix = '' if name == 'body' else '/info/' + name
            paths.update(f'Mob.wz/{tid}.img/{action}{suffix}/{n}' for n in absent)
            counts[name] += len(absent)
            total += 1
            templates.add(tid)
            print(key, name, len(absent), sum(120 if d is None else d for _, d in frames))
    require((len(meta), len(templates), total) == (85, 33, 43), 'M11 inventory')
    require(counts == dict(body=8, effect=18, hit=75, ball=27), 'M11 absent counts')
    registry = load(WT / 'design/references/M8.5-ADOPTION-REGISTRY.json')['delayOverrides']
    require(len(registry) == 40 and all(r['sourcePath'] in paths and r['sourceDelay'] is None and
                                       r['adoptedDelayMs'] == 100 for r in registry), 'M8.5 baseline')
    print('M11', len(templates), total, counts, len(paths))


if __name__ == '__main__':
    references()
    parser = Path(os.getenv('WZ_PYTHON_CHECKOUT', ROOT / '.work/tools/wz-python')).resolve()
    pins = load(WT / 'scripts/source-build/reviewed-pins.json')
    for filename, sha in pins['parser']['files'].items():
        require(digest((parser / filename).read_bytes()) == sha, filename)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        archives = {}
        images = fixed_source(stack, 'Mob', archives)
        print('079', archives)
        boss(images)
        travel(images, Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else WT / 'dist/mob-candidate-r9/m11')
