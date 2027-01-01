import {isBowAttack} from '../../../../../src/simulation/skills/bow.mjs';
import {isCrossbowAttack, PHOENIX} from '../../../../../src/simulation/skills/crossbow.mjs';
const isArcherSource = id => isBowAttack(id) || isCrossbowAttack(id) || id === PHOENIX;
// Zakum and Pianus classify every attack. Other encounters keep their explicit overrides.
const physical = new Set([
  '1001004','1001005','1211002','1221009',
  '1100003','1111004','1111006',
  '11001002','11001003','1111008','11111002','11101004','11111004','11111006',
  '1311001','1311003','1311006','1321003',
  '5001001','5001002','5111006','5121004','5121005','5121007',
  '5101002','5101003','5101004','5121001','5121002','15101003','15101005','15111007',
  '5201004','5210000','5201002','5221007','5221008',
  '4201005','4211002','4211006','4221001','4111005','4121007',
]);
const bishop = new Set(['2301002','2301005','2311004','2321003','2321007']);
export function classifyRequest(request, combat) {
  if (combat?.classify) request.magic = combat.classify(request.id);
  else if (bishop.has(request.id)) request.magic = true;
  else if (isArcherSource(request.id)) request.magic = false;
}
const magical = new Set([
  ...bishop,
  '2121005','2211002','2211003',
  '2111002','2111003','2111006',
  '12101006','12111005','12111006',
]);

export function isMagicSource(id) {
  if (magical.has(id)) return true;
  if (isArcherSource(id) || physical.has(id)) return false;
  throw new Error('Missing Boss Battle damage source: '+id);
}
