import json
import unittest

if __package__:
    from .export_fixture import ExportTestCase, load_exporter
else:
    from export_fixture import ExportTestCase, load_exporter

module = load_exporter('map')


class ExportTests(ExportTestCase):
    exporter = module

    def change(self,name,fn):
        p=module.CANDIDATE/name;v=json.loads(p.read_text(encoding='utf-8'));fn(v);module.dump(p,v)
    def test_reproducible_export(self):
        a = self.assert_reproducible_export()
        self.assertEqual(a['resources'],22)
        ropes=json.loads((self.root/'a/definitions/spatial/rope-definitions.json').read_text(encoding='utf-8'))
        well=ropes['maps']['222000001']['segments'][0]
        self.assertEqual([well[k] for k in ['x','y1','y2','l','uf','page','id']],[-51,-499,474,0,0,4,1])
    def test_rope_source_validation_rejects_invalid_geometry_flags_and_identity(self):
        row={'x':-51,'y1':-499,'y2':474,'l':0,'uf':0,'page':4,'id':1}
        for patch in [{'y2':-499},{'l':2},{'uf':-1},{'page':8},{'x':float('nan')},{'id':0},{'extra':1}]:
            with self.subTest(patch=patch), self.assertRaisesRegex(ValueError,'Rope'):
                module.derive_ropes('222000001',[{**row,**patch}])
        with self.assertRaisesRegex(ValueError,'Rope'):
            module.derive_ropes('222000001',[row,row])
    def test_checkout_newlines_do_not_change_export(self):
        first=module.export(self.root/'lf')
        for p in module.CANDIDATE.rglob('*.json'):
            p.write_bytes(p.read_bytes().replace(b'\r\n',b'\n').replace(b'\n',b'\r\n'))
        self.assertEqual(first,module.export(self.root/'crlf'))
    def test_digest_tampering_rejected(self):
        self.change('source-lock.json',lambda v:v['records'][0].update(contentSha256='0'*64))
        with self.assertRaisesRegex(ValueError,'digest'):module.export(self.root/'out')
    def test_spatial_tampering_rejected(self):
        self.change('spatial/spatial-definitions.candidate.json',lambda v:v['maps']['222000000']['footholds'][0].update(x1=999999))
        with self.assertRaisesRegex(ValueError,'Spatial candidate'):module.export(self.root/'out')
    def test_missing_dependency_rejected(self):
        self.change('mob/mob-template.2230108.candidate.json',lambda v:v['resourceDependencies'].pop())
        with self.assertRaisesRegex(ValueError,'Resource closure'):module.export(self.root/'out')
    def test_wrong_portal_rejected(self):
        self.change('maps/map.222000000.json',lambda v:v['portals'][0]['target'].update(entryPointId='missing'))
        with self.assertRaisesRegex(ValueError,'Portal target entry'):module.export(self.root/'out')
    def test_nonempty_output_rejected(self):
        out=self.root/'out';out.mkdir();(out/'sentinel').write_text('keep')
        with self.assertRaisesRegex(ValueError,'empty'):module.export(out)
        self.assertEqual((out/'sentinel').read_text(),'keep')

if __name__=='__main__':unittest.main()
