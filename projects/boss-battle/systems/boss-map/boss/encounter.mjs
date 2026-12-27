import {setReactorState} from '../../../../../src/simulation/map/reactor.mjs';
import {roll} from './motion.mjs';
import {cancelPlan} from './core-action.mjs';
import {activateSlot} from './roster.mjs';

// Controllers own scene events only. The roster, hit ordering and projection stay in boss-runtime.
const controllers = {
  'ship-invasion': {
    enter(event, state) { state.ship = approachShip(event, state); },
    advance(event, state) {
      state.ship = approachShip(event, state);
      return state.time >= event.spawnMs;
    },
    backdrop(state) { return state.ship; },
  },
  altar: {
    enter(event, state) { state.phase = 'waiting'; state.stage = 0; state.ailments = []; },
    advance(event, state) {
      if (state.phase === 'waiting' && state.time >= event.spawnMs) state.phase = 'arms';
      return state.phase !== 'waiting';
    },
    afterDamage(state) {
      // Finish the complete multi-target request before changing eligibility.
      if (state.phase === 'arms' && !state.mobs.some(m => m.part === 'arm' && m.hp > 0)) {
        state.phase = 'arms-cleared';
        state.clearedAt = state.time;
      } else if (state.phase === 'core' && !state.mobs.some(m => m.part === 'core' && m.hp > 0)) {
        state.phase = 'core-dying';
      }
    },
    afterStep(plan, state) {
      if (state.phase === 'core-dying') {
        const oldId = plan.event.cores[state.stage - 1];
        if (!state.mobs.find(m => m.templateId === oldId).retired) return;
        if (!plan.templates[oldId].info.revive) {
          state.phase = 'victory';
          state.ailments = [];
          state.visuals = [];
          delete state.mist;
          for (const mob of state.mobs) if (mob.part === 'summon') {
            mob.hidden = true;
            mob.hp = 0;
          }
          state.victoryAt = state.time;
          return;
        }
      } else if (state.phase !== 'arms-cleared') return;

      // Unlock the visible first body in place. Later stages have their own scene keys.
      const id = plan.event.cores[state.stage];
      const core = state.mobs.find(m => m.templateId === id);
      const {maxHP, maxMP} = plan.templates[id].info;
      Object.assign(core, {locked: false, hidden: false, hp: maxHP, mp: maxMP,
        spawnedAt: state.time, readyAt: state.time + plan.event.attackIntervalMs, planned: 'attack1'});
      state.stage++;
      state.phase = 'core';
    },
  },
  sequence: {
    enter(event, state) {
      Object.assign(state,{phase:'waiting',stage:0,ailments:[],visuals:[],streams:{}});
    },
    advance(event,state) {
      if (event.reactor && !state.reactor && state.time >= event.reactorAt) {
        state.reactor = setReactorState(event.reactor,1,event.reactorAt);
      }
      if (state.phase === 'waiting' && state.time >= event.spawnMs) {
        if (event.music) state.musicIntent = {serial:1,track:event.music,at:state.time};
        state.phase = 'active';
        state.stage = 1;
      }
      return state.phase !== 'waiting';
    },
    afterDamage(state,plan) {
      if (state.phase !== 'active') return;
      const goals = state.mobs.filter(m => m.capabilities.goal && !m.hidden);
      if (goals.length && goals.every(m => !m.hp)) {
        state.phase = 'dying';
        if (plan.event.clearOnStage) {
          state.pendingAreas = [];
          for (const m of state.mobs) if (!m.capabilities.goal) {
            Object.assign(m,{hp:0,hidden:true,retired:true});
            cancelPlan(m,'stage');
            delete m.impact;
            delete m.pendingSpell;
          }
        }
      }
    },
    afterStep(plan,state) {
      if (state.phase !== 'dying') return;
      const goals = state.mobs.filter(m => m.capabilities.goal && !m.hidden);
      if (goals.some(m=>!m.retired)) return;
      const old = goals.find(m=>m.templateId===plan.event.sequence[state.stage-1]);
      const nextId = !plan.event.parallel && plan.event.sequence[state.stage];
      if (!nextId) {
        state.phase = 'victory';
        state.victoryAt = state.time;
        // The sequence clock stops here. A trailing damage line cannot age out afterwards.
        state.numbers = [];
        state.pendingAreas = [];
        state.ailments = [];
        state.visuals = [];
      } else {
        const index = plan.slots.findIndex(s=>s.capabilities.goal && s.templateId === nextId);
        activateSlot(state,plan,index,old);
        state.stage++;
        state.phase = 'active';
      }
      if (!nextId || plan.event.clearOnStage) {
        for (const m of state.mobs) if (!m.capabilities.goal) {
          Object.assign(m,{hidden:true,retired:true,hp:0});
          delete m.pendingSpell;
          delete m.impact;
        }
      }
    },
  },
  formation: {
    advance() { return true; },
  },
};

export function encounterFor(event) {
  if (!Object.hasOwn(controllers, event.kind)) throw new Error('unknown encounter: ' + event.kind);
  return controllers[event.kind];
}

function approachShip(plan, state) {
  const {x, y, f, tMove} = plan.ship;
  const duration = tMove * 1000;
  if (state.time <= duration) {
    const k = state.time / duration;
    return {x: x + (f ? -100 : 100) * (1 - k), y: y - 100 * (1 - k), opacity: Math.round(255 * k)};
  }
  // GMS062 004FDFC8: bias the direction at the 50/100px bands, don't clamp the step.
  let path = state.drift;
  if (!path || state.time >= path.end) {
    const step = (at, center, band) => {
      const distance = 20 + roll(state, 30);
      const direction = roll(state, 2) ? 1 : -1;
      return distance * (at <= center - band ? 1 : at >= center + band ? -1 : direction);
    };
    const fromX = path ? path.fromX + path.dx : x, fromY = path ? path.fromY + path.dy : y;
    const start = path?.end ?? duration;
    path = state.drift = {fromX, fromY, dx: step(fromX, x, 50), dy: step(fromY, y, 100),
      start, end: start + (10 + roll(state, 10)) * 100};
  }
  const k = (state.time - path.start) / (path.end - path.start);
  return {x: path.fromX + path.dx * k, y: path.fromY + path.dy * k, opacity: 255};
}
