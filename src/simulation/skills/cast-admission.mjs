// GMS062 007AB174 (ordinary magic), 007BAE63 (charge start) and
// 007BB5EB (summon). Dismissal and the release of a charge are not starts.
const groundedMagic = new Set(['2111002','2111003','2111006','2211002','2211003']);
export function canStartMagic(id, grounded, swimming = false) {
  if (id === '2121005') return grounded;
  return grounded || swimming || !groundedMagic.has(id);
}
