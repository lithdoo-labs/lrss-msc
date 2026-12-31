"""Lossless presentation pieces for the 2493px Free Market background; source stays intact."""
from pathlib import Path
import hashlib,json
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]

def derive_back(base, layout_path):
    """Split the oversized Free Market `back/2` into two lossless pieces.

    `base` is an FSDB root that already holds the 910000000 map rows and PNGs;
    the source PNG, its BackFrame row and the map rows are left untouched. The
    derived frame group, its struct and the two piece PNGs are written below
    `base`; the lossless-reconstruction report is written to `layout_path`.
    """
    return split_back(base, layout_path, ['910000000'])

def split_back(base, layout_path, map_ids):
    base=Path(base)
    rows=[json.loads(l) for l in (base/'[group]map.BackFrame/map.back.grassySoil.jsonl').read_text(encoding='utf-8').splitlines()]
    original=next(r for r in rows if r['no']==2)
    source=base/'[resource]Map'/(original['resource']+'.png')
    image=Image.open(source).convert('RGBA');assert image.size==(2493,340)
    pieces=[];frames=[r for r in rows if r['no']!=2];assembled=Image.new('RGBA',image.size)
    for no,left,right in [(200,0,1247),(201,1247,2493)]:
        part=image.crop((left,0,right,image.height));key=f'back/testHubGrassySoil/back/{no}'
        path=base/'[resource]Map'/(key+'.png');path.parent.mkdir(parents=True,exist_ok=True);part.save(path)
        actual=Image.open(path).convert('RGBA');assembled.paste(actual,(left,0))
        frames.append({**original,'no':no,'width':part.width,'origin':[original['origin'][0]-left,original['origin'][1]],'resource':key})
        pieces.append({'no':no,'sourceRect':[left,0,right-left,image.height],'resource':key,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
    assert assembled.tobytes()==image.tobytes(),'lossless reconstruction'
    frames.sort(key=lambda f:f['no'])
    (base/'[group]map.BackFrame/map.back.testHubGrassySoil.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False,separators=(',',':'))+'\n' for r in frames),encoding='utf-8')
    (base/'[struct]map.Back/map.back.testHubGrassySoil.json').write_text('{}\n',encoding='utf-8')
    by_map = {}
    for mid in map_ids:
        raw = (base/f'[group]map.Back/map.{mid}.jsonl').read_text(encoding='utf-8').splitlines()
        derived = by_map[mid] = []
        for line in raw:
            row = json.loads(line)
            if row.get('bS') == 'grassySoil' and row.get('no') == 2 and not row.get('ani'):
                assert not row.get('type') and not row.get('f')
                derived.extend({**row, 'bS':'testHubGrassySoil', 'no':no} for no in (200,201))
            else:
                derived.append({**row,'bS':'testHubGrassySoil'} if mid == '910000000' else row)
    derived = by_map['910000000'] if map_ids == ['910000000'] else by_map
    report={'schemaVersion':1,'sourceResource':original['resource'],'sourceSha256':hashlib.sha256(source.read_bytes()).hexdigest(),
        'sourceSize':list(image.size),'rgbaSha256':hashlib.sha256(image.tobytes()).hexdigest(),'losslessReconstruction':True,
        'pieces':pieces,'derivedBackRows':derived}
    layout_path=Path(layout_path);layout_path.parent.mkdir(parents=True,exist_ok=True)
    layout_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    return {'sourceSize':list(image.size),'pieces':[1247,1246],'lossless':True}

if __name__=='__main__':
    print(json.dumps(derive_back(ROOT/'content/[FSDB]adventure',ROOT/'content/test-hub/back-layout.json')))
