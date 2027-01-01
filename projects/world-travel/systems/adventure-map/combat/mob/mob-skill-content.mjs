import { victoriaRegions } from './victoria-map-stamps.mjs';
import { deepMapStamps, deepCatalogStamp } from './deep-map-stamps.mjs';
/** Verify the reviewed skill maps before allocating their population or using player v3. */
import { canonicalJson } from '../../../../../../src/content/identity/canonical-json.mjs';
import { freezeDeep, requireMob } from './mob-contract.mjs';
import { townMapStamps } from './town-map-stamps.mjs';
import { factoryMapStamps, factoryCatalogStamp } from './factory-map-stamps.mjs';
import { prairieMapStamps, prairieCatalogStamp } from './prairie-map-stamps.mjs';
import { westMapStamps, westCatalogStamp } from './west-map-stamps.mjs';
import { FREE_MARKET_MOB_STAMP } from '../../test-hub-admission.mjs';
import { withMobMotion } from './mob-motion-content.mjs';
import { withOrdinaryPoison } from './ordinary-poison.mjs';
import { withAreaBuff } from './mob-area-buff.mjs';
import { withVisualSlots } from './mob-visual-slots.mjs';
import { withMobSuccessors } from './mob-successors.mjs';
import { withGroundAttacks } from './ground-attack.mjs';
import { withMobDisplay, withMobDepth } from './mob-display.mjs';
import { withAttackVisuals } from './mob-attack-visuals.mjs';
import { withMobPursuit } from './mob-flight.mjs';
import { withMobRemoval } from './mob-removal.mjs';

// Exact map digests from the reviewed complete v5 candidate.
const mapStamps = new Map([
  ...victoriaRegions.flatMap(region => Object.entries(region.maps)),
  ...Object.entries(westMapStamps),
  ...Object.entries(prairieMapStamps),
  ...Object.entries(factoryMapStamps),
  ...Object.entries(deepMapStamps),
  ...Object.entries(townMapStamps),
  ['910000000', FREE_MARKET_MOB_STAMP],
  ['222020110', 'sha256:ad7a61fe005c18334166db8ef98559a90fe9148ea2410f3282291c77d8ff7846'],
  ['222020111', 'sha256:a744b4bfe138e2103ae448bcc7a66d857bc829de12dfcad54931220fb933443d'],
  ['222020210', 'sha256:d8d321556aec85e1c971c24a52f4532c23042d9f6fb9ee01327afd551fbe0cf1'],
  ['222020211', 'sha256:9a198a703de41b334f421b4ba87344bdbee87d18885a42802924f8a7282ad7bc'],
  ['222020200', 'sha256:391387359d1b8e6bb7c386d0078fd3c4774b2c7d821616e11b05c66308aad6ed'],
  ['222020300', 'sha256:d7f5b164a7192a980e398194d53847ed9187c80832ce1f2a9e7802ba323aac2f'],
  ['220000500', 'sha256:6f2bb2a6aea3ea081dea4b4766419492c951718c66f185228559fd17cdc48574'],
  ['220000000', 'sha256:906c6fd3cb373fb189485c211772214db15770d1a48920e425f6f816316d1dc1'],
  ['200000000', 'sha256:7aa1df470ea80c19c27267cd0e774db25bdb8f9bc8cb378831e502518ba90055'],
  ['200000001', 'sha256:c6b7e41b4c10a5d2ff6971e21f9c39a379471e328e76638f390f7f30ed14d359'],
  ['200000002', 'sha256:94d754d9a0456063ccef5be5ca8f87df2f22c46f0723e35165cbaf93f342e55b'],
  ['200000100', 'sha256:c4afce7cbcf6454eaf838660ff5ff02d618fcdc1ab3e3bdf5a99293e5fcf695d'],
  ['200000200', 'sha256:7a893289676478d3eef427a392ebf546c97b2dea3dea71b801fd7e0a8b15d7bb'],
  ['200000201', 'sha256:9d9570013eb484aec050b54a9428949f015680753a0062614194ef346ec48ea2'],
  ['200000202', 'sha256:44ae1faf135188e5b1750010f491ea090b1dac66e2664acc5a0506d40c17429a'],
  ['200000203', 'sha256:0e57fc89cb9eef6b53c58d72554b078aec4b8df261da8cff4cd79f6a66b8afa3'],
  ['200000300', 'sha256:bb686af0fc714473e73d0931877a0b0d5e2ad85fb8091c15e62283219a884cc4'],
  ['200000301', 'sha256:4c81fefc62efbf00013e83d7c80a723b3d0dace867371c73cd4ccb6d7e49cbec'],
  ['200010000', 'sha256:5a25381dfa2f8f16f5ff027d0f2a90ba4cc411e1348ce3dc389e8141bb4a85b5'],
  ['200010100', 'sha256:7aaf0d27f0ad3a1d621f6e750958ba93494a4d26ec024cc8f87bfcb037b9b7ef'],
  ['200010110', 'sha256:f749650e79077f44bf89898b42cb3ed074e3853e91bd250f415645e1c902ab59'],
  ['200010111', 'sha256:d4139c30b4ea39dd101d912809ddce04756889a7ebaecf17e07a2ad68c56633e'],
  ['200010120', 'sha256:666301e27e3fb3498684a60127dc80376ae4965cb41328fdc7ffaad54fa8e706'],
  ['200010121', 'sha256:c2c04bc1e6ddf1ead9b61c984569615cf80b82602fa3fab6c12c9c25dfabfbf8'],
  ['200010130', 'sha256:a1c330f394fa0d83e86d39176b530496c3cae78f9617c806f06bd198a654cdee'],
  ['200010131', 'sha256:abca2e3d332cd302a04dfa55d0707f8c27953021729348867e83ecd75d37c261'],
  ['200010200', 'sha256:b2d4dbe362216227974245c9822e95be37580c685bb50684885e6620388c6af2'],
  ['200010300', 'sha256:418e0768fc5d70e6352a75f7384888aa7c4c16c3d883e5cbee9f1936cbd4d3e4'],
  ['200010301', 'sha256:89bd5ec2297707cd4cad7067b1ef77b3dd4d24b61689849d0f01d05787d9bbf8'],
  ['200010302', 'sha256:395fac7d3f440507289fb7c710e3b1aa4d9b77bf23cab5d047b354b596adcd24'],
  ['200020000', 'sha256:b9833f822b8d0ec2e23d79d9148666b5b480642f6267c57ec032644b76c3f813'],
  ['200030000', 'sha256:436f6b5d78c143f5c789dca32ee486b91521ef935fdd736a3d91eadbea391af0'],
  ['200040000', 'sha256:e812be56a6202b4ec14f3a589055dee0f21ef5dea3ab4d2d49aa54f8c9a4be51'],
  ['200040001', 'sha256:32bb4a6918dfad44f7f05b0e8ff3ef8d59bc9280f4343cde0b3c1285771cd432'],
  ['200050000', 'sha256:6a94a3b907984cb0b7e983d3d63ae16e127a7d0697811066b275775e5e2fbe93'],
  ['200050001', 'sha256:7d039618633daddd272de4da8ca58884182dff2876cfa8da1d17b1a9eb75bca5'],
  ['200060000', 'sha256:db1dc5de7cfc26aa76c421e41b88722329ea26a4d54c2f22c704ab8eaf9c3a77'],
  ['200070000', 'sha256:09f2b88174c2722b54ddc7736d3d9832a9bb956270ce5c161e4f7bf451dc5d37'],
  ['200080000', 'sha256:d9004c6bd36d5ec9bbbf6e139d186a27dcc602118db76ae0fa6c3edfba4f77b2'],
  ['200080100', 'sha256:3cf01107763cd1920c1a8800b659becfa527c2ef2d91bea72fe69858866b90b5'],
  ['200080101', 'sha256:ff959af335c33afa72cf02d4fcf7068887cba3192788eba4fe5d60493bce1dab'],
  ['200080200', 'sha256:a862a9861f44a5c10d251daf2dde40730075685ce2e2c3e5cb4698c466199460'],
  ['200080300', 'sha256:128145a64a8fa4b9c0ab4f444742a1853798a90a28fe485455f58e4c42ad9614'],
  ['200080400', 'sha256:5761cfe8ccf7fe3cec4cc3f4a41fd8dc45b35670444d73c438bb58ecef81475e'],
  ['200080500', 'sha256:31d20136acb5d6519738b26cbefc54ad8b1772cf88f6822e80c074460e131bbe'],
  ['200080600', 'sha256:a794d566aa30073db3e77b28a78c1cecfde8428261c199941a0304dacecbccae'],
  ['200080700', 'sha256:f402ea1f80a53befadc909e058c752adf78440151600023381f87a332c03f069'],
  ['200080800', 'sha256:4091e812f9bddce2dcaf0d872a7b56dccbc3ceeb1ab0c5403ed3f6df11a84c0d'],
  ['200080900', 'sha256:43909b013fdde5fcadab87d371e3f0dd3a368e670041cbd440a94403cc785170'],
  ['200081000', 'sha256:7abe04c0c8d059906f4b1db54e9b458ceac947ae384120114ed04ee8cdb98b2b'],
  ['200081100', 'sha256:963be734267c4c3a78e522487e8505c69aa01e092a6f2318507aacbedfc1d94d'],
  ['200081200', 'sha256:4ab00fc63fb1fd0100901d6323f65d862bc471f2319d93f0c50b74e070dde09e'],
  ['200081201', 'sha256:27b750494ca2d281d2339304a70f1aeca0fb543edb23921ac95f9cb91f533253'],
  ['200081300', 'sha256:21ff9f8635207c18736c72930da87ecf449e1bd04ec8ddefddd72599217f6089'],
  ['200081400', 'sha256:76948e9c37cde650dbd2078e80e87c7afe1837c6f205ba2759533620872023f7'],
  ['200081500', 'sha256:68b898309ccee56f619ee7e8666c7b2686b993667db16052398c89585b068aa9'],
  ['200081600', 'sha256:8756d916cef141c346bd3399b1bc02625b33f58921b3b5ce95382911cd4524b7'],
  ['200081700', 'sha256:5a4281b3aa3254a125bec3d12472e6b4a4d50504510a53c0fbb406b102a8b8c7'],
  ['200081800', 'sha256:3bad90d7ac5f0be729f9b7eb810eb94f91a7efbe041d58560c821272e9d4929a'],
  ['200081900', 'sha256:547ba42988e9d19333d26517a125a6d964f35d93e7d6b152138df7227b16b4b6'],
  ['200082000', 'sha256:30ce1c97cfe7f946f9220097e19eea91ffa9df71ec8f9d5970d6209ef0d99331'],
  ['200082100', 'sha256:420f0608c3add0b99b979264ff5da96c89979b408a792491a9e02eb54ffc7bb5'],
  ['200082200', 'sha256:36e6f17f33c17a7649e07ed9028032599877e8ae5c848906c7bc0549e4d80292'],
  ['200082300', 'sha256:bda0af4d8c9d3190f6faa4f5c7a9667c40c20582f445a0d8b0f4b527195d7047'],
  ['200082301', 'sha256:b9ec2a056cc559d112e8ef8f4809b5abe319db2da6d1865491239868e1db411e'],
  ['211000000', 'sha256:49903fac40a566b63b38af925e2d08c6de5a8254b4b1d5709f4528b85e1a2fea'],
  ['211000001', 'sha256:2b61225e436e4df622ab2760d094425ecef790fc308be30d9bd029ceeb06fbea'],
  ['211000100', 'sha256:ba102b921b153e45518dd443458686b937e8d5f82fddc85816511acfb5b09f43'],
  ['211000101', 'sha256:96dd40225dcba4e8d7946c87432548457adf395a07502c5b5c2eb37588b8f9ef'],
  ['211000102', 'sha256:7bb4cde7cfb717b30797818fd91b5c4109a3030e58e02cefefce187848c4ce29'],
  ['211000200', 'sha256:93033609cdcbb021a093c5bfcc709862c154b33fd6ca6aa1a38b319db2a0e700'],
  ['211010000', 'sha256:2fb4a839d693714e82e545c010e2a9feceed4f90d89dfdc9edbedc54df1bf935'],
  ['211020000', 'sha256:0d5e6ac9b54d7dd3e99290509c5c79b44938da454b0341ee24f7d4b592cf81d1'],
  ['211030000', 'sha256:8fe7c4454d3784707543f77c4da7f6ebd208ba8af0b78cbe4bbfe393cef5b892'],
  ['211040000', 'sha256:f7eac7611a6b1f95062ec28d57a2c5f56daeab2e645cbd9fc94a33ccd6152a71'],
  ['211040001', 'sha256:54b54c84294fbe38b9d3df7eebe59cb0483a0ca422c8f8bfa18b452f772ae640'],
  ['211040100', 'sha256:cf948d98358bf25ac30047de4bcba618598fa3e927ddf3b67a06ceec78cfb3c0'],
  ['211040101', 'sha256:51ffbcd6e376e4c5d781a239280e71f2f27c1f86e21cc4dec79ea7d791339610'],
  ['211040102', 'sha256:1326acfec714f3c676d52735cc8e4ddc8b945e518b5ba19f63c29958831414c1'],
  ['211040200', 'sha256:56c332db53722da05a05d305986f1718261ab2513951cdcfe9f6c17c5c7739d5'],
  ['211050000', 'sha256:bc512f67da7695f78ba857d3b7699245f48a78ac634092f12b86f1b66952a126'],
  ['222000000', 'sha256:7b7d130d84c96e604c6f560b84087b0e6f7da1f9f89edb0870a72eee4b7c5a3d'],
  ['222000001', 'sha256:a6e3c74e3eacc9f2c777e0923a345e763fb040f0a941eb828755521f635f7bc8'],
  ['222010000', 'sha256:fe24a94fa7c5e4cabe07e7d08c244137e2399f83f839900ae6f4fe2a71433d11'],
  ['222010001', 'sha256:245c90579ee061b6d8474a6f4ed61cccd7e9a835cf17af4905fd5bc8845d78f2'],
  ['222010002', 'sha256:76d45886f622d3d93bdd33a81728f7b63fb83d87cd621b609907493863dd9c0a'],
  ['222010100', 'sha256:49bdcd272c3282b3743e3018b9cc15f9ea45c458c7ee8e61a018c2053058995f'],
  ['222010101', 'sha256:2f3bac99f2955a6ee69a1a766fd67abd6e171f425803140085c726de32cb8066'],
  ['222010102', 'sha256:f5447232ae7b1256e7f27a43dd852f4fe3f623810021618d6d01c351fa71d154'],
  ['222010200', 'sha256:9e72bfb0d086bbb1c0347a53f0e70f00e50f21bf5be49e64a9d39daae3daf96a'],
  ['222010201', 'sha256:b3b841d3eaa499e9edc0c3fb718842c4be1ed212f8f325ddde637400460798c9'],
  ['222010300', 'sha256:046fa2b33c2794bb7a51f079f0c785634fbf4aae49031bd100c962fd5fae3d80'],
  ['222010310', 'sha256:5667202356bdec1ea95cc74de6881250ff7a610986dbf06c9c041f18b63e6bc3'],
  ['222010400', 'sha256:11c45b1c909f9314ca3918d2df62cfebfadefbd4bb483ede1db27e8d736621f3'],
  ['222010401', 'sha256:1aa6279e8cfa0ce4863129807c97cd6b5161babf7408f1f8b15dae848eebc040'],
  ['222010402', 'sha256:6fae26f89c086db3c6d4276f7eeb239c45992c933dc8d95f39ab09e16992632e'],
  ['222020000', 'sha256:cc16a21d03a0d916db7ad469b56f719a1874a2e20a248451a04c41a201133fd0'],
  ['222020100', 'sha256:318790b9e4676d090642cc13792e805263b4afc48cd5ddd73cf832567e952dec'],
  ['230000000', 'sha256:a4f18f4761037926d945a7d62c175c4d97ac30e8f5235571c57270313b915060'],
  ['230000001', 'sha256:2e4e3e440da7a4e11ecd0905f318a7ba42ea9f0df94a648c644c09b1438434be'],
  ['230000002', 'sha256:438f83df0de87b0794c46ce6d6b19975ffc45be41d00aa234a3b6d2eb3fe8574'],
  ['230000003', 'sha256:6a1b4be9a6f1c6c6b4e79e7fffefed81153a490b8fa59a3427901bf529ef302f'],
  ['230010000', 'sha256:5c3f9b0f837f3d1729c49165484245226e8fe26db50f147eef4c52f97554c674'],
  ['230010001', 'sha256:8c1096d1db341d1861b78590137e72db8923c8f0578c0cc7128f741e9a58d5db'],
  ['230010100', 'sha256:2a5a005f0b70b1bc8b4399357960b3c10f3706025999d4acc2344c0047008115'],
  ['230010200', 'sha256:6d890abc37fb4db5517e61ecc5bd34d219a6045110b3ba5f21f429d165d6dfd3'],
  ['230010201', 'sha256:59193e057271ffa6f312d1f90b8d2e92799fe4a3f4d702280bb9a38f0f52b520'],
  ['230010300', 'sha256:b7845f629d8a43af6300466ce91445119910b29b685dfd7030d68e25189f3dc9'],
  ['230010400', 'sha256:22f5882fdbc51e2a594b5a6c816387ddf6edb8f3c94f6bcbf3d3c0d8bdd8cc43'],
  ['230020000', 'sha256:8566a0ea3e4adf9251741f426e9b29f5e117645aa5d763bf7dad31698649c746'],
  ['230020100', 'sha256:0aaf5e29cfca282ab0389272d377b13bbe68b3cbff34f12787fec2714c5e2bad'],
  ['230020101', 'sha256:0a5220bc17c0d38c53b21d4696706c744a030daff769e88232014cba19131adf'],
  ['230020200', 'sha256:54e5283d475ab30a828be3e2ea36e630a1213f85da8d5459bb66fb1593c93806'],
  ['230020201', 'sha256:db0ad82f1b5beebb777ee7226dd0ea7fd6c390b8506b17b3c20b721dd33d89c6'],
  ['230020300', 'sha256:f4ec6cb82e9457a537cea24734f353f5555b2f41625df83f267afcb14a904a60'],
  ['230030000', 'sha256:4b8707bcd46d38ba74493e1499e0953dd106d6700cf28cc8088d68150d0d8acb'],
  ['230030001', 'sha256:365bbcc254c2ceca1018fefcd04140f893efc5286b178f38345cd2f75a622b08'],
  ['230030100', 'sha256:1c100c1259fadf418c93857135b61f5198ea8120593f67b727a63caf34785b8e'],
  ['230030101', 'sha256:900e085655533df28fc66c564b6660a79d1145c8e1fcde515505c9ca9ad35ccd'],
  ['230030200', 'sha256:56b06fecfa366a83933c5cb8c29a105600e9bf1d5b99c977cce844797ad82d3a'],
  ['230040000', 'sha256:56ec9407d3bba8f8f80066040e7ad486c6eb493df14f5cbb255f47b05f8e2acb'],
  ['230040001', 'sha256:21929e5559eb09f34eb626c1fc82e42b06d16734292e30f17fa6f01353e7ca94'],
  ['230040100', 'sha256:eac0841ae1fa616c0226aa4d1f69b89a4c2db4106bcd8b45231558b012704f7a'],
  ['230040200', 'sha256:869d76832f20044a9f990f5896ca306e98da346fdbb73e9ac2ad4ae79e0408b3'],
  ['230040300', 'sha256:ae842f1bc22844dbc253b72588cfb8c752ccb14334cee4e230eaa7bb9181fa8d'],
  ['230040301', 'sha256:476cda6d03d25d127ee69dab5e1442b84484f4fa077a8ae038cbba6f1616e271'],
  ['230040400', 'sha256:35e10cf0689cd8717f8eb63906103666210f9fcf52a3fff67026c2456fd2b013'],
  ['230040401', 'sha256:9777656477731ceceeeb78a02c6989d0454a1a33050684c579111e93e1dc2e31'],
  ['230040410', 'sha256:ef7afdb684cca94ced23bad90ad183309cc4102249d1a58381b53408b086545f'],
  ['922200000', 'sha256:5e16bc3a80a3558ef34c820493e0f7782aaa443b6eb999524086ef6147276ac1'],
]);
const playerStamp = 'sha256:013859b59e5c53b7e25a2f83b40f290f5bc446f41f86c121e91eee6547ef72ec';
const maps = new WeakSet();
const sourcePlans = new WeakMap();
export const admittedSkillBinding = (template, index = 0) => template.skillBindings?.[index];
export const isImmunity = binding => binding?.family === 'physical' || binding?.family === 'magic';
const players = new WeakSet();
export const isReviewedSkillMap = plan => maps.has(plan);
export const hasOrdinaryCombat = plan => plan?.formatVersion === 4 || maps.has(plan);
export const isReviewedSkillPlayer = plan => players.has(plan);

async function contentStamp(payload) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(payload)));
  return 'sha256:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function verifiedRecord(value, stamp) {
  requireMob(value?.compatibilityStamp === stamp, 'unreviewed M8.6 content stamp');
  const copy = structuredClone(value);
  const { compatibilityStamp, ...payload } = copy;
  requireMob(await contentStamp(payload) === compatibilityStamp, 'M8.6 record payload differs from reviewed content');
  return freezeDeep(copy);
}

export async function prepareSkillMap(plan) {
  if (maps.has(plan)) return plan;
  requireMob(plan?.formatVersion === 5 && mapStamps.has(plan.mapId), 'unsupported M8.6 map bindings');
  const verified = await verifiedRecord(plan, mapStamps.get(plan.mapId));
  maps.add(verified);
  return verified;
}

const regionalCatalogs = [
  ...victoriaRegions,
  { maps:deepMapStamps, key:'m10.deep-combat', stamp:deepCatalogStamp },
  { maps:factoryMapStamps, key:'m10.factory-combat', stamp:factoryCatalogStamp },
  { maps:prairieMapStamps, key:'m10.prairie-combat', stamp:prairieCatalogStamp },
  { maps:westMapStamps, key:'m9.west-combat', stamp:westCatalogStamp },
];

export async function prepareSkillField(field, content, signal) {
  if (field?.mobPlan?.formatVersion !== 5) return field;
  const original = sourcePlans.get(field.mobPlan);
  const mobPlan = original ?? await prepareSkillMap(field.mobPlan);
  requireMob(field.movementConfig?.source?.contentVersion === mobPlan.motionConfig.physicsVersion, 'v5 physics source mismatch');
  const region = regionalCatalogs.find(row => Object.hasOwn(row.maps, mobPlan.mapId));
  const key = region?.key ?? 'm86.mob-skill.v2';
  const { value } = await content.record('adventure', 'struct.AdventureMobSkillPlan', key, { signal });
  const skill = await verifiedRecord(value, mobPlan.skillContentStamp);
  if (region) {
    requireMob(skill.compatibilityStamp === region.stamp &&
      skill.ordinaryContentStamp === mobPlan.ordinaryContentStamp, 'foreign regional combat catalog');
  }
  for (const template of mobPlan.templates) {
    const source = skill.templates.find(row => row.templateId === template.templateId);
    requireMob(source && canonicalJson(source.bindings) === canonicalJson(template.skillBindings),
      'map bindings differ from skill content');
    if (region) {
      requireMob(source.contentStamp === template.contentStamp &&
        canonicalJson(source.ordinaryAttacks) === canonicalJson(template.ordinaryAttacks),
        'regional attack differs from catalog');
    }
  }
  // Verify the original map and regional catalog first. Only the admitted
  // additions below participate in the derived map / snapshot identity.
  let prepared = await withMobMotion(mobPlan, field, contentStamp);
  prepared = await withAreaBuff(prepared, field, contentStamp);
  prepared = await withVisualSlots(prepared, field, skill, contentStamp);
  prepared = await withOrdinaryPoison(prepared, field, content, signal, verifiedRecord);
  prepared = await withMobSuccessors(prepared, field, contentStamp);
  prepared = withGroundAttacks(prepared,field);
  prepared = withAttackVisuals(prepared,field);
  prepared = withMobPursuit(prepared,field);
  prepared = withMobRemoval(prepared,field);
  prepared = withMobDisplay(prepared,field);
  if (prepared === mobPlan) {
    requireMob(!original, 'missing previously admitted Mob additions');
    return { ...field, mobPlan };
  }
  requireMob(field.worldDepthPlan?.mobCompatibilityStamp === field.mobPlan.compatibilityStamp, 'foreign source mob depth stamp');
  const {compatibilityStamp: base, ...payload} = prepared;
  const compatibilityStamp = await contentStamp(payload);
  if (original) {
    requireMob(compatibilityStamp === field.mobPlan.compatibilityStamp, 'changed previously admitted Mob additions');
    return field;
  }
  prepared = freezeDeep({...payload, compatibilityStamp});
  maps.add(prepared);
  sourcePlans.set(prepared, mobPlan);
  return {...field, mobPlan: prepared, worldDepthPlan: withMobDepth(prepared,field.worldDepthPlan)};
}

export async function loadSkillPlayer(content, signal, map) {
  requireMob(maps.has(map), 'M8.6 player requires an admitted map');
  const { value } = await content.record('adventure', 'struct.AdventurePlayerAttackPlan', 'm86.player-attack', { signal });
  const player = await verifiedRecord(value, playerStamp);
  players.add(player);
  return player;
}
