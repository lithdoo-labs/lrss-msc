/** Node-only compilation against the reviewed adoption and exact DR-01 source bytes. */
import { projectionHash, contentVersionOf } from '../../../../../src/content/identity/hash.mjs';
import { requireMob } from '../combat/mob/mob-contract.mjs';
import { assertAdoptedValue } from '../combat/player/player-attack-policy.mjs';
import { MOB_ORDINARY_POLICY } from '../combat/mob/mob-ordinary-attack-policy.mjs';
import { ORDINARY_ADOPTION, ORDINARY_SOURCE_VERSIONS, ORDINARY_PUBLISHED_SOURCE_VERSIONS } from './mob-ordinary-attack-adoption.mjs';
import { ordinaryTickCeil, validateMobOrdinaryAttackPlan } from '../combat/mob/mob-ordinary-attack-plan.mjs';

export function assertOrdinarySourceBytes(path, bytes, { published = false } = {}) {
  const expected = published ? ORDINARY_PUBLISHED_SOURCE_VERSIONS : ORDINARY_SOURCE_VERSIONS;
  requireMob(Object.hasOwn(expected, path)
    && contentVersionOf(bytes) === expected[path], `unreviewed ordinary source bytes: ${path}`);
}

/** The reader provides raw facts and hashes; execution never reads this research provenance. */
export function buildMobOrdinaryAttackPlan({ templateSources, resources, sourceVersions }) {
  assertAdoptedValue(sourceVersions, ORDINARY_PUBLISHED_SOURCE_VERSIONS);
  const adoptionStamp = projectionHash({ rules: MOB_ORDINARY_POLICY, adoption: ORDINARY_ADOPTION });
  const sourceStamp = projectionHash({ original: ORDINARY_SOURCE_VERSIONS, published: sourceVersions }), usedOverrides = new Set();
  const expectedIds = [...new Set([...ORDINARY_ADOPTION.actions.map(a => a.templateId), ...ORDINARY_ADOPTION.noOrdinaryAttackTemplates])].sort();
  requireMob(templateSources.length === 68 && new Set(templateSources.map(t => t.record.mobId)).size === 68, 'incomplete ordinary template sources');
  const templates = [...templateSources].sort((a, b) => a.record.mobId.localeCompare(b.record.mobId)).map(({ record, frames, definitions, visuals }) => {
    const templateId = record.mobId, artworkId = record.artworkId;
    requireMob(expectedIds.includes(templateId), 'unreviewed ordinary template');
    const expected = ORDINARY_ADOPTION.actions.filter(a => a.templateId === templateId);
    const sourceActions = record.actions.filter(name => /^attack[1-9][0-9]*$/u.test(name)).sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
    assertAdoptedValue(sourceActions, expected.map(a => a.action));
    assertAdoptedValue(definitions.map(d => d.action), expected.map(a => a.action));
    const usedVisuals = new Set();
    const templateStamp = projectionHash(Object.fromEntries(Object.entries(sourceVersions).filter(([path]) => path.includes(`/mob.${templateId}.`))));
    const ordinaryAttacks = definitions.map(definition => {
      const adopted = expected.find(a => a.action === definition.action), props = definition.properties;
      requireMob(definition.templateId === templateId && definition.artworkId === artworkId
        && definition.source === adopted.sourcePath && `sha256:${definition.sourceSha256}` === ORDINARY_ADOPTION.mobSourceSha256, 'ordinary definition identity mismatch');
      requireMob(props.type === adopted.family, 'unreviewed ordinary family');
      const geometry = props.type === 0 ? { kind: 'rectangle', lt: props.range.lt, rb: props.range.rb }
        : { kind: 'circle-admission', sp: props.range.sp, radius: props.range.r };
      assertAdoptedValue(geometry, adopted.geometry);
      const clip = (kind, rows, properties = {}) => {
        const derived = [...rows].sort((a, b) => Number(a.frame) - Number(b.frame)).map(row => {
          const source = kind === 'body' ? `${definition.source}/${row.frame}` : row.source;
          const sourceDelay = row.properties.delay ?? null;
          const overrideIndex = ORDINARY_ADOPTION.delayOverrides.findIndex(o => o.templateId === templateId && o.action === definition.action && o.kind === kind && o.sourcePath === source);
          const override = ORDINARY_ADOPTION.delayOverrides[overrideIndex];
          requireMob(sourceDelay === null ? override?.sourceDelay === null : !override, 'missing delay outside adoption or adopted source changed');
          if (override) { requireMob(!usedOverrides.has(overrideIndex), 'duplicate ordinary delay adoption'); usedOverrides.add(overrideIndex); }
          const image = resources.get(row.resource);
          requireMob(image && image.width === row.width && image.height === row.height, 'ordinary image identity/size mismatch');
          const { a0 = null, a1 = null } = row.properties;
          return { sourceFrame: row.frame, source, resolvedSource: kind === 'body' ? null : row.resolvedSource,
            sourceDelay, delayBasis: override ? 'PRODUCT-DECISION' : 'source', durationMs: override?.adoptedDelayMs ?? sourceDelay,
            width: row.width, height: row.height, origin: row.properties.origin,
            alpha: a0 === null && a1 === null ? null : { a0, a1 },
            resource: { namespace: 'resource.Mob', key: row.resource, contentVersion: image.contentVersion } };
        });
        return { sourceFacing: 'left', playback: { mode: kind === 'body' ? 'once' : kind === 'ball' ? 'loop' : 'hold' },
          durationMs: derived.reduce((n, frame) => n + frame.durationMs, 0), properties, frames: derived };
      };
      const body = clip('body', frames.filter(row => row.action === definition.action));
      assertAdoptedValue(body.frames.map(frame => frame.durationMs), adopted.bodyFrameDurationsMs);
      const clips = {};
      for (const [name, source] of Object.entries(definition.clips)) {
        const rows = visuals.filter(row => row.action === definition.action && row.clip === name);
        assertAdoptedValue(rows.map(row => ({ frame: row.frame, resource: row.resource })), source.frames);
        rows.forEach(row => { requireMob(!usedVisuals.has(row), 'duplicate auxiliary frame'); usedVisuals.add(row); });
        clips[name] = clip(name, rows, source.properties);
        requireMob(clips[name].durationMs === adopted.clips[name]?.durationMs && rows.length === adopted.clips[name]?.frameRefs, 'unreviewed ordinary clip timing');
      }
      assertAdoptedValue(Object.keys(clips).sort(), Object.keys(adopted.clips).sort());
      const releaseAgeMs = Math.max(MOB_ORDINARY_POLICY.tickMs, ordinaryTickCeil(props.attackAfter));
      const effectStartAgeMs = clips.effect ? ordinaryTickCeil(props.effectAfter ?? 0) : null;
      requireMob(props.attackAfter === adopted.attackAfterSourceMs && releaseAgeMs === adopted.releaseAgeMs
        && (props.effectAfter ?? null) === adopted.effectAfterSourceMs
        && (effectStartAgeMs ?? 0) === adopted.effectStartAgeMs, 'unreviewed ordinary release/effect timing');
      const speed = props.bulletSpeed ?? MOB_ORDINARY_POLICY.projectileDefaultSpeedPxPerSec;
      const projectile = props.type === 2 ? { speed, maxDistance: props.range.r,
        maxAge: ordinaryTickCeil(props.range.r / speed * 1000), collision: 'relative-point-strict-main-rect' } : null;
      if (projectile) requireMob(projectile.speed === adopted.projectileSpeedPxPerSec
        && projectile.maxDistance === adopted.projectileMaxDistancePx && projectile.maxAge === adopted.projectileMaxAgeMs, 'unreviewed projectile values');
      return { action: definition.action, sourceType: props.type, geometry, attackAfterMs: props.attackAfter, releaseAgeMs,
        bodyDurationMs: body.durationMs, bodyExitAgeMs: Math.max(ordinaryTickCeil(body.durationMs), releaseAgeMs + MOB_ORDINARY_POLICY.bodyExitMinAfterReleaseMs),
        effectStartAgeMs, recoveryMs: MOB_ORDINARY_POLICY.recoveryAfterBodyMs, projectile, body, clips,
        sourceStamp: projectionHash({ templateStamp, definition }), adoptionStamp };
    });
    requireMob(usedVisuals.size === visuals.length, 'unowned ordinary auxiliary source');
    return { templateId, artworkId, sourceStamp: templateStamp, ordinaryAttacks };
  });
  requireMob(usedOverrides.size === 40, 'not all reviewed delay adoptions were used');
  const payload = { formatVersion: 1, policy: MOB_ORDINARY_POLICY, sourceStamp, adoptionStamp, templates };
  return validateMobOrdinaryAttackPlan({ ...payload, compatibilityStamp: projectionHash(payload) });
}

export function assertMobOrdinaryAttackPlanHash(input) {
  const { compatibilityStamp, ...payload } = validateMobOrdinaryAttackPlan(input);
  requireMob(projectionHash(payload) === compatibilityStamp, 'ordinary plan compatibilityStamp mismatch');
}
