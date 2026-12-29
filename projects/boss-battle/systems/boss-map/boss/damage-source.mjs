// G6 is opt-in. Keep the existing altar and deck requests on their old policy.
const physical = new Set([
  '1001004','1001005','1211002','1221009',
  '1100003','1111004','1111006',
  '11001002','11001003','1111008','11111002','11101004','11111004','11111006',
  '1311001','1311003','1311006','1321003',
  '5001001','5001002','5111006','5121004','5121005','5121007',
  '5201004','5210000','5201002','5221007','5221008',
  '4201005','4211002','4211006','4221001','4111005','4121007',
]);
const magical = new Set([
  '2121005','2211002','2211003',
  '2111002','2111003','2111006',
  '12101006','12111005','12111006',
]);

export function isMagicSource(id) {
  if (magical.has(id)) return true;
  if (physical.has(id)) return false;
  throw new Error('Missing Pianus damage source: '+id);
}
