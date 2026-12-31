import assert from 'node:assert/strict';
import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {createBossPlayer} from '../systems/boss-map/skill/player.mjs';
import {prepareStartup, prepareTravel, prepareMarketChange} from '../systems/boss-map/travel.mjs';
import {createSettings} from '../systems/game-settings/settings.mjs';
import {equipmentReference} from '../../shared/avatar-presets/content.mjs';

export async function checkAvatarLoadout(t, field, content, viewport) {
  let missing;
  const source = {...content, resource: (db, ns, key, options) =>
    key === missing ? undefined : content.resource(db, ns, key, options)};
  const player = createBossPlayer(source);
  const {handler} = player;
  t.after(() => player.close());
  const signal = new AbortController().signal;
  const choices = createSettings(field.settings);
  const getBody = root => root.children.find(n => n.key === field.player.nodeKey).children[0];
  const {value} = await content.record('adventure', 'struct.BossBattleLoadouts', 'brawler');
  assert.deepEqual(field.equipment, equipmentReference('dragon-knight', getBody(field.root), field.locomotionActions));
  assert.deepEqual(value.equipment, equipmentReference('brawler', value.avatar, value.locomotionActions));
  const keys = new Set();
  let active;
  const ids = ['dragon-knight','brawler','striker','ice-lightning','fire-poison','blaze-wizard','bishop','archer','marksman','night-lord','chief-bandit','captain','dawn-warrior','paladin','hero'];
  // Visit every ordered pair even when the role count is composite.
  const route = [ids[0]];
  for (let i=1; i<ids.length; i++) {
    route.push(ids[i]);
    for (let j=i+1; j<ids.length; j++) route.push(ids[j],ids[i]);
    route.push(ids[0]);
  }
  for (const id of route) {
    const preset = id === 'dragon-knight' ? field : (await content.record('adventure','struct.BossBattleLoadouts',id)).value;
    const saved = {...choices.saved, loadout: id, speed: 130, jump: 115};
    choices.remember(saved);
    const {configuration, body, movement} = handler.avatar;
    const previous = handler.loadout, state = active?.host.state;
    const unchanged = () => {
      assert.equal(handler.loadout, previous);
      assert.equal(handler.avatar.configuration, configuration);
      assert.deepEqual(handler.avatar.body, body);
      assert.equal(handler.movement, movement);
      assert.equal(active?.host.state, state);
    };
    const prepare = () => active
      ? prepareMarketChange(source, active.field, state, signal, saved, player)
      : prepareStartup(source, field, saved, signal, player);
    if (id === 'brawler') {
      missing = collectRenderResources(value.set.tracks)[0].resource.key;
      await assert.rejects(prepare(), /Changed scene resource/);
      unchanged();
      missing = undefined;
    }
    const next = await prepare();
    t.after(() => next.host.close());
    const publish = callback => next.host.publish({viewport}, callback);
    assert.throws(() => publish(() => { throw Error('scene rejected'); }), /scene rejected/);
    unchanged();
    const result = publish((_, root) => {
      unchanged();
      const check = validateFieldTree(root);
      assert.ok(check.ok, check.detail);
    });
    if (active) {
      assert.throws(() => active.host.publish({viewport}, () => {}), /map host closed/);
      assert.equal(result.movement, movement);
      active.host.close();
    }
    active = next;
    choices.arrived(next.field.mapId);
    const avatar = getBody(result.root);
    assert.equal(avatar.attrs.facing, result.movement.facing);
    assert.equal(avatar.attrs.action, preset.locomotionActions.stand);
    assert.equal(keys.has(avatar.key), false);
    keys.add(avatar.key);
    assert.equal(next.host.configuration, handler.avatar.configuration);
    assert.deepEqual(next.host.configuration.equipment, preset.equipment);
    assert.deepEqual(next.host.configuration.attributes, {speed: 130, jump: 115});
    assert.equal(next.host.configuration.skills.revision, next.field.skillSet.revision);
    assert.equal(result.repeatButton, null);
    assert.equal(result.skills.activeCast, null);
    const {combat} = handler.loadout;
    const mage = next.field.skillSet.teleport;
    const button = mage ? 'leftBumper' : 'rightBumper';
    const command = combat.bindings.command('normal', button);
    const secondary = {brawler:'5101003',striker:'5101003','chief-bandit':'4201005',archer:'3111006',marksman:'3211003',
      'night-lord':'4111005',captain:'5210000','dawn-warrior':'11001002',paladin:'1001004',hero:'1001004','dragon-knight':'1311001'};
    assert.equal(command.skillId, mage ? next.field.skillSet.buttons.leftBumper : secondary[id]);
    assert.ok(combat.bodyFor(result.skills).geometry[command.definition.action][0].mainRect);
    const press = () => next.host.publish({viewport, ticks: 1, held: [button], presses: [button]}, () => {});
    const cast = press();
    if (id==='dawn-warrior') assert.equal(cast.skills.activeCast.dawn.id,command.skillId);
    else if (id==='hero') assert.equal(cast.skills.activeCast.hero.id,command.skillId);
    else if (id==='paladin') assert.equal(cast.skills.activeCast.paladin.id,command.skillId);
    else assert.equal(cast.skills.activeCast.skill, command.definition);
    const requests = [];
    let snapshot = result.movement;
    if (command.definition.body.prepare) {
      assert.equal(getBody(cast.root).attrs.action,'alert5');
      for (let i=0; i<5; i++) next.host.publish({viewport,ticks:8}, () => {});
      const before = next.host.publish({viewport,ticks:3}, () => {});
      assert.equal(before.skills.activeCast.elapsedMs,880);
      assert.equal(getBody(before.root).attrs['frame-index'],'2');
      assert.throws(()=>next.host.publish({viewport,ticks:1},()=>{throw new Error('reject transition');}),/reject transition/);
      assert.equal(next.host.state.skills.activeCast.elapsedMs,880);
      const attack = next.host.publish({viewport,ticks:1}, () => {});
      assert.equal(getBody(attack.root).attrs.action,'magic3');
      assert.equal(getBody(attack.root).attrs['frame-index'],'0');
      snapshot = attack.movement;
    }
    let launched;
    for (let i = 0; i < 10 && !requests.length; i++) {
      const result = next.host.publish({viewport, ticks: 8}, () => {});
      requests.push(...result.requests);
      launched ??= result.skills.projectile;
    }
    if (id === 'bishop') {
      // The arrow flies to maximum range, with no recipient to damage in the market.
      assert.equal(launched.id,command.skillId);
      assert.equal(launched.originX,snapshot.worldX);
      assert.equal(launched.lock,null);
      assert.ok(!next.host.state.skills.projectile);
      assert.deepEqual(requests,[]);
    } else if (id === 'marksman') {
      assert.deepEqual(requests,[]);
      assert.equal(combat.bindings.command('normal','north').kind,'summon');
      assert.ok(!next.host.state.skills.volleys);
    } else if (id === 'archer') {
      assert.deepEqual(requests,[]);
      assert.ok(!next.host.state.skills.volleys);
      const hold = (ticks,presses=[])=>next.host.publish({viewport,ticks,held:['east'],presses},()=>{});
      const start = hold(5,['east']);
      assert.equal(start.skills.volleys.channel.pulse,0);
      assert.equal(start.repeatButton,null);
      for (let i=0;i<6;i++) hold(8);
      const held = next.host.state.skills;
      assert.equal(held.volleys.channel.pulse,8);
      assert.equal(held.activeCast.elapsedMs,799);
      const stop = next.host.publish({viewport,ticks:1},()=>{});
      assert.equal(stop.skills.activeCast,null);
      assert.ok(stop.skills.volleys.shots.some(s=>s.phase==='keydownend'));
      for (let i=0;i<4;i++) next.host.publish({viewport,ticks:8},()=>{});
      assert.ok(!next.host.state.skills.volleys);
    } else if (id === 'night-lord' || id === 'captain') {
      assert.equal(combat.bindings.command('normal','north').kind,id==='captain' ? 'attack' : 'shadowPartner');
      assert.deepEqual(requests,[]); // The market has no receivers.
      assert.ok(!next.host.state.skills.volleys);
    } else {
      assert.equal(requests[0].id, command.skillId);
      assert.equal(requests[0].originX, snapshot.worldX);
    }
    if (id === 'fire-poison') {
      // The first sparks start 150 ms after the transition, before release.
      next.host.publish({viewport,ticks:8}, () => {});
      const hosts = next.host.state.root.children.filter(n => n.tag === 'ms-effect' &&
        n.data.clip.frames[0].resource.key.startsWith('skill/2111002/special/'));
      assert.equal(hosts.length,1); // next preparation overlaps the tail, not the next spark group
      const visible = hosts.filter(n => n.attrs.visible === 'true');
      assert.equal(visible.length,1);
      assert.equal(visible[0].data.clip.particles.sprites.length,78);
    }
    for (let i = 0; i < 10 && next.host.state.skills.activeCast; i++) next.host.publish({viewport, ticks: 8}, () => {});
    if (mage) {
      assert.equal(combat.bindings.command('normal','north').kind,['ice-lightning','bishop'].includes(id) ? 'summon' : 'attack');
      if (id === 'ice-lightning' || id === 'bishop') {
        const summon = () => {
          const sounds = [];
          const result = next.host.publish({viewport,ticks:1,held:['north'],presses:['north']},()=>{},s=>sounds.push(s));
          return {...result,sounds};
        };
        const count = next.host.state.root.children.length;
        const held = () => next.host.publish({viewport,ticks:8,held:['north']},()=>{});
        for (let i=0;i<25;i++) {
          const enabled = summon();
          assert.equal(enabled.skills.summon.id,id === 'bishop' ? '2321003' : '2121005');
          if (id === 'bishop') assert.deepEqual(['leftBumper','rightBumper'].map(button =>
            combat.bindings.command('normal',button,enabled.skills.summon).skillId),['2321007','2311004']);
          assert.equal(enabled.skills.companion.action,'summoned');
          assert.equal(enabled.sounds.length,1);
          for (let j=0;j<4;j++) assert.equal(held().skills.companion.serial,enabled.skills.serial);
          const cancelled = summon();
          assert.ok(!cancelled.skills.summon);
          assert.equal(cancelled.skills.companion.action,'die');
          assert.equal(cancelled.sounds.length,0);
          assert.equal(next.host.state.root.children.length,count);
        }
      }
      if (id === 'bishop') {
        const step = (presses=[],ticks=8)=>next.host.publish({viewport,ticks,held:['rightBumper',...presses],presses},()=>{});
        const enabled = step(['rightBumper','north'],1);
        assert.equal(enabled.skills.summon.id,'2321003');
        assert.equal(enabled.repeatButton,null);
        for (let j=0;j<4;j++) step();
        assert.equal(next.host.state.skills.activeCast,null);
        assert.equal(step(['rightBumper'],1).skills.activeCast.skill.id,'2311004');
        const cancelled = step(['north']);
        assert.equal(cancelled.skills.summon,null);
        assert.equal(cancelled.repeatButton,null);
        assert.equal(cancelled.skills.activeCast.skill.id,'2311004');
        for (let j=0;j<8;j++) step();
        assert.equal(next.host.state.skills.activeCast,null);
        const fresh = step(['rightBumper'],1);
        assert.equal(fresh.skills.activeCast.skill.id,'2301002');
        assert.equal(fresh.requests.length,1);
        assert.deepEqual(fresh.requests[0].targets,[]);
        for (let j=0;j<4;j++) next.host.publish({viewport,ticks:8},()=>{});
      }
      const secondary = combat.bindings.command('normal','rightBumper');
      assert.equal(secondary.kind,'attack');
      assert.equal(secondary.skillId,next.field.skillSet.buttons.rightBumper);
      assert.ok(combat.bodyFor(result.skills).geometry[secondary.definition.action][0].mainRect);
      const before = next.host.state.movement;
      const direction = before.worldX > 450 ? 'left' : 'right';
      const input = {viewport, ticks:1, held:[direction,'east'], presses:['east']};
      assert.throws(() => next.host.publish(input, () => {throw Error('reject landing');}), /reject landing/);
      assert.equal(next.host.state.movement,before);
      const moved = next.host.publish(input,()=>{});
      assert.ok(Math.abs(moved.movement.worldX - before.worldX) >= 149);
      assert.equal(moved.requests.length,0);
      assert.equal(moved.repeatButton,null);
      assert.equal(moved.skills.teleportReadyAt,before.simulationTimeMs+600);
      const flashes = moved.skills.effects.filter(e=>e.id===mage.id);
      assert.equal(flashes.length,1);
      assert.equal('origin' in flashes[0],false);
      const following = next.host.publish({viewport, ticks:5, held:[direction]},()=>{});
      assert.notEqual(following.movement.worldX, moved.movement.worldX);
      const blocked = next.host.publish({...input,held:[direction==='left'?'right':'left','east']},()=>{});
      assert.equal(blocked.skills.serial,moved.skills.serial);
      assert.equal(blocked.skills.teleportReadyAt,moved.skills.teleportReadyAt);
      for (const frame of [moved, following]) {
        const visible = frame.root.children.filter(n => n.tag === 'ms-effect' && n.attrs.visible === 'true' &&
          n.data.clip.frames[0].resource.key.startsWith('skill/Teleport/'));
        assert.equal(visible.length,1);
        assert.equal(Number(visible[0].attrs['world-x']),frame.movement.worldX);
        assert.equal(Number(visible[0].attrs['world-y']),frame.movement.worldY);
      }
    }
    assert.equal(press().repeatButton, button);
  }
}

export async function checkSessionTravel(t, field, content, viewport) {
  const player = createBossPlayer(content);
  t.after(() => player.close());
  const signal = new AbortController().signal;
  const settings = createSettings(field.settings, {loadout: 'brawler', speed: 140, jump: 123, balrogCount: 8, zakumHpDivisor: 12});
  const start = await prepareStartup(content, field, settings.saved, signal, player);
  t.after(() => start.host.close());
  const publish = (host, input = {}) => host.publish({viewport, ...input}, () => {});
  publish(start.host);
  settings.arrived(start.field.mapId);
  assert.equal(publish(start.host, {ticks: 1, presses: ['north']}).skills.form,'transform');
  assert.equal(publish(start.host, {ticks: 1, presses: ['north']}).skills.form,'super');
  const travel = (from, choices) => prepareTravel(content, from.field, from.field.portals[0], 'left', signal,
    from.host.state.incoming, choices, from.host.state.skills, player);
  const original = player.handler.loadout;
  const ship = await travel(start, settings.active);
  t.after(() => ship.host.close());
  assert.equal('remainingMs' in publish(ship.host).skills, false);
  assert.equal(player.handler.loadout, original);
  assert.equal(ship.field.boss.event.count, 8);
  assert.equal(player.handler.avatar.body.form, 'super');
  const held = player.handler.avatar.configuration;
  settings.remember({...settings.saved, loadout: 'dragon-knight', speed: 110, jump: 105, balrogCount: 2, zakumHpDivisor: 3});
  const back = await travel(ship, settings.saved);
  t.after(() => back.host.close());
  assert.throws(() => back.host.publish({viewport}, () => { throw Error('render failed'); }), /render failed/);
  assert.equal(player.handler.avatar.configuration, held);
  assert.equal(player.handler.loadout, original);
  assert.equal(player.handler.avatar.body.form, 'super');
  publish(ship.host, {ticks: 1});
  assert.throws(() => publish(back.host), /STALE/);
  const retry = await travel(ship, settings.saved);
  t.after(() => retry.host.close());
  publish(retry.host);
  settings.arrived(retry.field.mapId);
  assert.equal(player.handler.avatar.body.form, 'normal');
  assert.equal(retry.host.configuration.skills.id, 'dragon-knight');
  assert.deepEqual(retry.host.configuration.attributes, {speed: 110, jump: 105});
  const choices = {...settings.active, loadout:'fire-poison'};
  const changed = await prepareMarketChange(content, retry.field, retry.host.state, signal, choices, player);
  t.after(() => changed.host.close());
  const newState = publish(changed.host);
  assert.equal(changed.host.configuration.skills.id, choices.loadout);
  assert.equal(newState.incoming, retry.host.state.incoming);
  const altar = await prepareTravel(content, changed.field, changed.field.portals[1], 'left', signal,
    newState.incoming, choices, newState.skills, player);
  t.after(() => altar.host.close());
  publish(altar.host);
  assert.equal(altar.field.boss.event.hpDivisor, 3);
}

async function setupSkillTravel(t,field,content,viewport,loadout) {
  const player = createBossPlayer(content);
  t.after(()=>player.close());
  const signal = new AbortController().signal;
  const {saved} = createSettings(field.settings,{loadout,speed:140,jump:123,balrogCount:2,zakumHpDivisor:12});
  const publish = (scene,ticks=0,presses=[])=>scene.host.publish({viewport,ticks,presses},()=>{});
  const visit = async scene => {
    const next = await prepareTravel(content,scene.field,scene.field.portals[0],'left',signal,
      scene.host.state.incoming,saved,scene.host.state.skills,player);
    t.after(()=>next.host.close());
    return next;
  };
  const market = await prepareStartup(content,field,saved,signal,player);
  t.after(()=>market.host.close());
  publish(market);
  for (let i=0;i<8;i++) publish(market,8);
  return {publish,visit,market,saved,player,signal};
}

export async function checkDarkSightTravel(t,field,content,viewport) {
  const {publish,visit,market,saved,player,signal} = await setupSkillTravel(t,field,content,viewport,'chief-bandit');
  const hidden = publish(market,8,['east']);
  assert.equal(hidden.skills.darkSightMs,199840);
  assert.ok(hidden.skills.effects.length);
  const cancelled = await visit(market);
  assert.throws(()=>cancelled.host.publish({viewport},()=>{throw Error('rollback');}),/rollback/);
  cancelled.host.close();
  assert.equal(market.host.state.skills.darkSightMs,199840);
  const ship = await visit(market);
  const entry = publish(ship);
  assert.equal(entry.skills.darkSightMs,199840);
  assert.equal(entry.skills.effects.length,0);
  publish(ship,8);
  const back = await visit(ship);
  assert.equal(publish(back).skills.darkSightMs,199680);
  const changed = await prepareMarketChange(content,back.field,back.host.state,signal,
    {...saved,loadout:'brawler'},player);
  t.after(()=>changed.host.close());
  assert.ok(!publish(changed).skills.darkSightMs);
}

export async function checkStrikerTravel(t,field,content,viewport) {
  const {publish,visit,market,saved,player,signal} = await setupSkillTravel(t,field,content,viewport,'striker');
  assert.equal(publish(market,1,['north']).skills.energy,true);
  assert.equal(publish(market,1,['east']).skills.activeCast.skill.id,'15111007');
  for (let i=0;i<6;i++) publish(market,8);
  const active = publish(market,4).skills;
  assert.equal(active.projectile.id,'15111007');
  const ship = await visit(market);
  const entry = publish(ship);
  assert.equal(entry.skills.energy,true);
  assert.ok(!entry.skills.projectile);
  assert.deepEqual(entry.requests,[]);
  const back = await visit(ship);
  const arrived = publish(back);
  assert.equal(arrived.skills.energy,true);
  const changed = await prepareMarketChange(content,back.field,arrived,signal,{...saved,loadout:'brawler'},player);
  t.after(()=>changed.host.close());
  const normal = publish(changed);
  assert.ok(!normal.skills.energy);
  assert.equal(normal.skills.form,'normal');
  assert.equal(publish(changed,1,['east']).skills.activeCast.skill.id,'5001002');
}

export async function checkCaptainTravel(t,field,content,viewport) {
  const {publish,visit,market,saved,player,signal} = await setupSkillTravel(t,field,content,viewport,'captain');
  const hold = market.host.publish({viewport,ticks:1,presses:['east','north'],held:['north']},()=>{});
  assert.equal(hold.skills.form,'armed');
  assert.ok(Number.isFinite(hold.skills.chargeStartedAt));
  const ship = await visit(market);
  const entry = publish(ship);
  assert.equal(entry.skills.form,'armed');
  assert.equal(player.handler.avatar.body.form,'armed');
  assert.equal(entry.skills.chargeStartedAt,undefined);
  assert.deepEqual(entry.skills.effects,[]);
  for(let i=0;i<10 && !ship.host.state.movement.grounded;i++) publish(ship,8);
  assert.equal(publish(ship,1,['leftBumper']).skills.activeCast.skill.id,'5221007');
  const back = await visit(ship);
  const arrived = publish(back);
  assert.equal(arrived.skills.form,'armed');
  assert.equal(arrived.skills.activeCast,null);
  assert.equal(arrived.skills.volleys,undefined);
  const changed = await prepareMarketChange(content,back.field,arrived,signal,{...saved,loadout:'brawler'},player);
  t.after(()=>changed.host.close());
  assert.equal(publish(changed).skills.form,'normal');
}

export async function checkSummonTravel(t,field,content,viewport,role='ice-lightning') {
  const {publish,visit,market,saved,player,signal} = await setupSkillTravel(t,field,content,viewport,role);
  const first = publish(market,1,['north']);
  assert.equal(first.skills.summon.id,{bishop:'2321003',marksman:'3221005','ice-lightning':'2121005'}[role]);
  for (let i=0;i<16;i++) publish(market,8);
  const before = market.host.state.skills.companion;
  assert.equal(before.action,'stand');
  const cancelled = await visit(market);
  assert.throws(()=>cancelled.host.publish({viewport},()=>{throw Error('rollback');}),/rollback/);
  assert.equal(market.host.state.skills.companion,before);
  cancelled.host.close();
  const ship = await visit(market);
  const entry = publish(ship);
  assert.deepEqual(entry.skills.summon,first.skills.summon);
  assert.ok(!entry.skills.companion);
  let fresh;
  for (let i=0;i<20&&!fresh;i++) fresh = publish(ship,8).skills.companion;
  assert.equal(fresh.action,'summoned');
  assert.notEqual(fresh.footholdId,19);
  assert.deepEqual(fresh.targets,[]);
  const back = await visit(ship);
  assert.ok(!publish(back).skills.companion);
  for (let i=0;i<8;i++) publish(back,8);
  // At 1280 ms both flying summons have entered. The grounded
  // Ice Beast can start its entrance later, once the player has landed.
  assert.equal(back.host.state.skills.companion.action,role==='ice-lightning'?'summoned':'stand');
  assert.equal(back.host.state.skills.companion.serial,first.skills.summon.serial);
  const switched = await prepareMarketChange(content,back.field,back.host.state,signal,
    {...saved,loadout:'fire-poison'},player);
  t.after(()=>switched.host.close());
  assert.ok(!publish(switched).skills.summon);
  assert.ok(!publish(switched,1).skills.companion);
}
