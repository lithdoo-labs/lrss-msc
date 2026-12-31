import {buildHero} from '../../../shared/avatar-presets/hero.mjs';
import {buildPaladin} from '../../../shared/avatar-presets/paladin.mjs';
import {buildDawnWarrior} from '../../../shared/avatar-presets/dawn-warrior.mjs';
import {buildArcher} from '../../../shared/avatar-presets/archer.mjs';
import {buildMarksman} from '../../../shared/avatar-presets/marksman.mjs';
import {buildChiefBandit, buildNightLord} from '../../../shared/avatar-presets/chief-bandit.mjs';
import {buildCaptain} from '../../../shared/avatar-presets/captain.mjs';
import {buildStriker} from '../../../shared/avatar-presets/striker.mjs';
import {buildDropContent} from '../../../shared/field-drops/build.mjs';
import {buildMages} from '../../../shared/avatar-presets/mages.mjs';
import {buildDragonPreset} from '../../../shared/avatar-presets/loadouts.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {canonicalJson} from '../../../../src/content/identity/canonical-json.mjs';
import {validateFormConfig, FORM_NAMESPACE, FORM_KEY} from '../../systems/adventure-map/avatar/form-skills.mjs';

export async function buildFormSkills({gameRoot,parser,wzRoot,out}) {
  validateFormConfig(JSON.parse(await readFile(join(gameRoot,'content/skills.json'))));
  const dir = await mkdtemp(join(out,'travel-skills-'));
  try {
    await promisify(execFile)(process.env.PYTHON ?? 'python',['-B','-X','utf8',
      join(gameRoot,'scripts/test-hub/extract-form-skills.py'),parser,wzRoot,dir]);
    const data = JSON.parse(await readFile(join(dir,'skills.json')));
    const pages = await Promise.all(['1100','1101','attacks','dragon'].map(async name => ({
      databasePath:'adventure',kind:'resource',namespace:'resource.Skill',key:'travel/'+name,
      mime:'image/png',encoding:'base64',body:(await readFile(join(dir,name+'.png'))).toString('base64')
    })));
    const names = JSON.parse(await readFile(join(dir,'icons.json')));
    const icons = await Promise.all(Object.keys(data.config.levels).map(async id => ({
      id, name: names[id], bytes: await readFile(join(dir,id+'.png')),
    })));
    const install = (content,record) => {
      const base = content.get('struct.AdventurePlayerAttackPlan/m86.player-attack');
      const baseStamp = JSON.parse(Buffer.from(base.body,'base64')).compatibilityStamp;
      const plan = {...data,baseStamp};
      const digest = 'sha256:'+createHash('sha256').update(canonicalJson(plan)).digest('hex');
      for (const e of [...pages,record(FORM_NAMESPACE,FORM_KEY,plan)]) content.set(e.namespace+'/'+e.key,e);
      return digest;
    };
    const dragon = await buildDragonPreset({root: dir, parserRoot: parser, wzRoot, rank: 30,
      player: {nodeKey: 'player:adventure'}, native: 'brawler'});
    const mages = await buildMages({root:dir, parserRoot:parser, wzRoot, player:{nodeKey:'player:adventure'}});
    const bandit = await buildChiefBandit({root:dir, parserRoot:parser, wzRoot, player:{nodeKey:'player:adventure'}});
    const archer = await buildArcher({root:dir, parserRoot:parser, wzRoot, player:{nodeKey:'player:adventure'}});
    const marksman = await buildMarksman({root:dir, parserRoot:parser, wzRoot, packSheets:true, player:{nodeKey:'player:adventure'}});
    const hero = await buildHero({root:dir,parserRoot:parser,wzRoot,player:{nodeKey:'player:adventure'}});
    const paladin = await buildPaladin({root:dir,parserRoot:parser,wzRoot,player:{nodeKey:'player:adventure'}});
    data.chargeBar = paladin.preset.set.chargeBar;
    const assembleStriker = await buildStriker({root:dir,parserRoot:parser,wzRoot},data.chargeBar);
    const dawn = await buildDawnWarrior({root:dir,parserRoot:parser,wzRoot,player:{nodeKey:'player:adventure'}});
    const lord = await buildNightLord({root:dir, parserRoot:parser, wzRoot, player:{nodeKey:'player:adventure'}});
    const captain = await buildCaptain({root:dir, parserRoot:parser, wzRoot, player:{nodeKey:'player:adventure'}});
    const drops = await buildDropContent({root:dir, parserRoot:parser, wzRoot});
    return Object.assign(install, {icons, dragon, mages, bandit, lord, archer, marksman, captain, dawn, paladin, hero, drops, assembleStriker});
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}
