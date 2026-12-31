import assert from 'node:assert/strict';
import test from 'node:test';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {createSettings} from '../systems/game-settings/settings.mjs';
import {prepareStartup,prepareTravel} from '../systems/boss-map/travel.mjs';

// Exercise the published installation including slot allocation and actual
// movement. The market has no monsters, so all casts here must work empty.
export function registerPunchControls({field,content,viewport,signal}) {
  async function setup(t,loadout) {
    const saved = {...createSettings(field.settings).saved,loadout};
    const {host,field:market} = await prepareStartup(content,field,saved,signal);
    t.after(()=>host.close());
    const sounds = [];
    const step = (opts={},render=()=>{}) =>
      host.publish({viewport,ticks:1,...opts},render,cue=>sounds.push(cue));
    function hold(ticks,...held) {
      for (let n=0;n<ticks;n+=8) step({ticks:Math.min(ticks-n,8),held});
      return host.state;
    }
    const press = button => step({held:[button],presses:[button]});
    const visible = id => {
      const hosts = host.state.root.children.filter(n=>n.key.startsWith('use:'));
      return hosts.filter((n,i)=>market.skillSet.tracks[i].id===id && n.attrs.visible==='true');
    };
    const travel = async () => {
      const next = await prepareTravel(content,market,market.portals[0],'left',signal,null,saved,host.state.skills);
      t.after(()=>next.host.close());
      return next.host.publish({viewport,ticks:1,held:['east'],eastReleased:true},()=>{});
    };
    hold(16);
    assert.ok(host.state.movement.grounded);
    return {host,step,press,hold,visible,sounds,travel};
  }

  for (const [role,id] of [['brawler','5101004'],['striker','15101003']]) {
    test(role+' holds and turns, displays native light and blue bar, releases exactly once before a simultaneous North', async t=>{
      const {host,press,step,hold,sounds,visible,travel} = await setup(t,role);
      if (role==='brawler') assert.equal(press('north').skills.form,'transform');
      const start = press('east');
      assert.equal(start.action,'alert');
      assert.equal(start.skills.activeCast.skill.id,id);
      assert.equal(start.repeatButton,null);
      assert.equal(visible('keydown'+id).length,1);
      assert.equal(visible('chargeBar')[0].attrs['frame-index'],'1');
      const moved = hold(8,'left','east');
      assert.ok(moved.movement.worldX<start.movement.worldX);
      assert.equal(moved.action,role==='brawler' ? 'walk' : 'walk1');
      const blocked = step({presses:['north'],held:['north','east']});
      assert.equal(blocked.skills.activeCast.skill.id,id);
      hold(40,'east');
      assert.equal(visible('chargeBar')[0].attrs['frame-index'],'66');
      const full = hold(71,'east');
      assert.equal(full.skills.activeCast.chargeAgeMs,2420);
      assert.equal(full.skills.activeCast.chargeMs,1000);
      assert.equal(full.skills.serial,start.skills.serial);
      assert.equal(visible('chargeBar')[0].attrs['frame-index'],'67');
      assert.equal(visible('keydown'+id).length,1);
      assert.equal(visible(id).length,0);
      assert.ok(validateFieldTree(full.root).ok);
      const loops = sounds.filter(s=>s.data.clip==='loop'+id);
      assert.equal(loops.length,3);
      const arrival = await travel();
      assert.equal(arrival.skills.form,full.skills.form);
      assert.equal(arrival.skills.activeCast,null);
      assert.deepEqual(arrival.requests,[]);
      const release = {eastReleased:true,presses:['north'],held:['north','right']};
      assert.throws(()=>step(release,()=>{throw Error('rejected release')}),/rejected release/);
      assert.equal(host.state,full);
      assert.equal(sounds.at(-1),loops.at(-1));
      const fired = step(release);
      assert.equal(fired.skills.form,full.skills.form);
      assert.ok(!fired.skills.energy);
      assert.equal(fired.skills.serial,start.skills.serial);
      assert.equal(fired.action,'screw');
      assert.equal(fired.skills.activeCast.facing,'right');
      assert.deepEqual(fired.requests.map(r=>[r.id,r.serial,r.targets.length]),[[id,start.skills.serial,0]]);
      assert.equal(sounds.at(-2).name,'stop');
      assert.equal(sounds.at(-2).data.eventId,loops.at(-1).data.eventId);
      assert.equal(sounds.at(-1).data.clip,id);
      assert.equal(visible('chargeBar').length,0);
      assert.equal(visible('keydown'+id).length,0);
      assert.equal(visible(id).length,1);
      assert.deepEqual(step({eastReleased:true}).requests,[]);
      assert.equal(hold(40,'east').skills.activeCast,null);
      assert.equal(host.state.skills.serial,start.skills.serial);
      const tap = step({presses:['east'],eastReleased:true});
      assert.equal(tap.action,'screw');
      assert.equal(tap.requests.length,1);
      assert.equal(tap.skills.serial,start.skills.serial+1);
      assert.equal(sounds.filter(s=>s.data.clip==='loop'+id).length,3);
    });

    test(role+' leaves no pending punch or loop after cancellation, lost input or jumping', async t=>{
      const {press,step,sounds,visible} = await setup(t,role);
      if (role==='brawler') press('north');
      for (const options of [{cancelCharge:true,eastReleased:true},{held:[]},{jumpPressed:true,held:['east']}]) {
        press('east');
        assert.equal(step({eastPending:true}).skills.activeCast.skill.id,id);
        const interrupted = step(options);
        assert.equal(interrupted.skills.activeCast,null);
        assert.equal(visible('chargeBar').length,0);
        assert.equal(sounds.at(-1).name,'stop');
        assert.deepEqual(step({eastReleased:true}).requests,[]);
      }
      assert.equal(sounds.filter(s=>s.data.clip===id).length,0);
    });

    test(role+' repeats both uppercut strikes every 1140 ms, preserves the tail and drops the old shoulder on North', async t=>{
      const {press,step,hold,visible,host} = await setup(t,role);
      const shoulder = 'rightBumper';
      const first = press(shoulder);
      const hits=[];
      for (let n=2;n<=114;n++) {
        const state = step({held:[shoulder]});
        for (const r of state.requests) hits.push([n*20,r.nodeIndex]);
        if (n===58) {
          assert.equal(state.skills.serial,first.skills.serial+1);
          assert.equal(visible('5101003').length,2);
        }
      }
      assert.deepEqual(hits,[[420,0],[780,1],[1560,0],[1920,1]]);
      const switched = step({presses:['north'],held:['north',shoulder]});
      assert.equal(switched.repeatButton,null);
      assert.equal(hold(24,'north',shoulder).skills.activeCast,null);
      if (role==='striker') assert.equal(host.state.skills.energy,true);
      else assert.equal(host.state.skills.form,'transform');
    });
  }

  test('North + East chooses one new row, no charge or free attacks on the new row',async t=>{
    for (const role of ['brawler','striker']) {
      const {host,step,hold,visible,press,travel,sounds} = await setup(t,role);
      const first = step({presses:['east','north'],held:['east','north']});
      assert.equal(first.skills.activeCast,null);
      hold(80,'north','east');
      assert.equal(host.state.skills.activeCast,null);
      if (role==='striker') {
        assert.equal(host.state.skills.energy,true);
        assert.equal(visible('energyAura').length,1);
        assert.equal((await travel()).skills.energy,true);
        assert.equal(press('north').skills.energy,false);
        assert.equal(visible('energyAura').length,0);
        assert.equal(sounds.filter(s=>s.data.clip==='15100004').length,1);
      } else {
        assert.equal(host.state.skills.form,'transform');
        assert.equal(press('north').skills.form,'super');
        assert.equal(press('north').skills.form,'normal');
        assert.equal(host.state.skills.bodySerial,3);
      }
    }
  });
}
