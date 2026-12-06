import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';
import { BEASTFOLK_KIND_IDS } from './symbol-categories';
import { BEAST_SPECIES, registerSpeciesArt, type BeastSpecies } from './beast-species';
import { BEAST_LOOKS, beastFoot, beastHead, beastPaw, beastTail, type HeadAnchor } from './beastfolk-heads';
import {
  BLUE, BLUE_DARK, BOOT, CREAM, CRIMSON, CRIMSON_DARK, GOLD, GOLD_SHADE, GRAIN, GREEN, GREEN_DARK, L, LEATHER, LEATHER_DARK,
  M, MAIL, PLUM, Q, RED, RED_DARK, SLATE, STEEL, STEEL_SHADE, STRAW_SHADE, TAN, TAN_SHADE, WICKER, WOOD, Z, backArm, braid,
  ellipse, kiteShield, legs, longbow, place, quiver, rod, roundShield, shape, spear, sword, tunic,
} from './people-art';

/**
 * Beastfolk artwork (Beastfolk category): upright animal-folk in the roles, clothing, gear and poses of the
 * People (people-art.ts, whose body parts they reuse), with fur-coloured paws, a tail and, where bare, feet
 * on their toes. Every kind is drawn once per species (beast-species.ts): the species swaps the head, paws,
 * feet and tail; heads are drawn at a per-body anchor and scale (BEASTFOLK_HEAD_ANCHORS) wearing the body's
 * headgear. The catalogue art is the wolf. Authored for this app; not traced from any third-party asset.
 */

export type BeastfolkKind = (typeof BEASTFOLK_KIND_IDS)[number];

export const BEASTFOLK_LABELS: Readonly<Record<BeastfolkKind, string>> = {
  'beast-farmer-man': 'Beast farmer (male)',
  'beast-farmer-woman': 'Beast farmer (female)',
  'beast-farmer-child': 'Beast farmer (cub)',
  'beast-warrior-man': 'Beast warrior (male)',
  'beast-warrior-woman': 'Beast warrior (female)',
  'beast-shield-warrior-man': 'Beast shield warrior (male)',
  'beast-shield-warrior-woman': 'Beast shield warrior (female)',
  'beast-archer-man': 'Beast archer (male)',
  'beast-archer-woman': 'Beast archer (female)',
  'beast-chief': 'Beast chieftain',
  'beast-chieftess': 'Beast chieftess',
};

const ADULT = { x: 30.8, y: 13.4, s: 1 };
// The cub's body is the People child's: the adult figure scaled by 0.86 and lowered; its head is larger.
const CUB_BODY = { dx: 0.6, dy: 16.6, s: 0.86 };

/** Where each body carries its head (cranium centre and scale) and what it wears on it. */
export const BEASTFOLK_HEAD_ANCHORS: Readonly<Record<BeastfolkKind, HeadAnchor>> = {
  'beast-farmer-man': { ...ADULT, gear: 'straw-hat' },
  'beast-farmer-woman': { ...ADULT, gear: 'headscarf', gearColor: RED, female: true },
  'beast-farmer-child': { x: 31.5, y: 29.4, s: 0.84, gear: 'none' },
  'beast-warrior-man': { ...ADULT, gear: 'nasal-helm' },
  'beast-warrior-woman': { ...ADULT, gear: 'open-cap', gearColor: GOLD_SHADE, female: true },
  'beast-shield-warrior-man': { ...ADULT, gear: 'round-helm' },
  'beast-shield-warrior-woman': { ...ADULT, gear: 'open-cap', female: true },
  'beast-archer-man': { ...ADULT, gear: 'hood', gearColor: GREEN },
  'beast-archer-woman': { ...ADULT, gear: 'hood', gearColor: GREEN, female: true },
  'beast-chief': { ...ADULT, gear: 'crown', gearColor: '#efe6cf' },
  'beast-chieftess': { ...ADULT, gear: 'circlet', gearColor: '#3f7fb0', female: true },
};

/** Shapes moved by (dx, dy). */
function shift(shapes: readonly SymbolShape[], dx: number, dy = 0): SymbolShape[] {
  return shapes.map((item) => ({ ...item, path: place(item.path, dx, dy) }));
}

/** Trousers to the shin, then furred ankles and feet on their toes. */
function bareLegs(ink: string, species: BeastSpecies, trousers: string, top: number, spread = 0): SymbolShape[] {
  const back = 28.4 - spread * 0.8, front = 33.6 + spread * 0.8;
  return [
    ...beastFoot(ink, species, back, -1),
    shape([M(27 - spread, top), L(30.2 - spread * 0.4, top), L(30 - spread * 0.7, 52.6), Q(28.4 - spread * 0.8, 53.2, 26.8 - spread, 52.6), Z], trousers, ink, 1.1),
    ...beastFoot(ink, species, front, 1),
    shape([M(31.6 + spread * 0.4, top), L(34.8 + spread, top), L(35.4 + spread * 1.1, 52.6), Q(33.8 + spread * 0.9, 53.2, 32.2 + spread * 0.7, 52.6), Z], trousers, ink, 1.1),
  ];
}

type Body = (ink: string, species: BeastSpecies, head: SymbolShape[]) => SymbolArt;

const farmerMan: Body = (ink, species, head) => {
  const fur = BEAST_LOOKS[species].fur;
  return [
    ...beastTail(ink, species, 25.2, 39),
    ...backArm(ink, TAN_SHADE, 37.6, fur),
    ...bareLegs(ink, species, LEATHER, 43),
    ...tunic(ink, TAN, 45),
    ...head,
    // Pitchfork, held a little further out than the People's so the muzzle stays clear.
    ...shift([
      shape(rod(41.4, 57, 41.4, 11.6, 1.7), WOOD, ink, 0.9),
      shape([M(37.4, 4), L(37.6, 9.6), Q(37.8, 12, 41.4, 12), Q(45, 12, 45.2, 9.6), L(45.4, 4), M(41.4, 12), L(41.4, 3.4)], null, ink, 1.5),
      shape([M(37.4, 4), L(37.6, 9.6), Q(37.8, 12, 41.4, 12), Q(45, 12, 45.2, 9.6), L(45.4, 4), M(41.4, 12), L(41.4, 3.4)], null, STEEL, 0.6),
    ], 3, 0),
    shape([M(35.4, 21), Q(38.6, 21, 39.2, 24.6), L(39.4, 26.4), L(36.4, 27), Z], TAN, ink, 1.1),
    shape([M(36.6, 26.6), L(39.4, 26), L(44.6, 30), L(42.6, 32), Z], fur, ink, 1),
    ...beastPaw(ink, species, 44.3, 31.4),
    shape([M(33.6, 37), L(35.4, 42.6), M(27.6, 37.4), L(26.6, 42.4)], null, ink, 0.7),
  ];
};

const farmerWoman: Body = (ink, species, head) => {
  const fur = BEAST_LOOKS[species].fur;
  return [
    ...beastTail(ink, species, 25.6, 40),
    ...backArm(ink, SLATE, 36.8, fur),
    shape([
      M(27, 20.6), Q(31.2, 19.2, 35.8, 20.6), Q(37.6, 21.6, 37.2, 25), Q(36.6, 28.4, 35.8, 31), L(40.8, 54.8),
      Q(31.5, 57.2, 22.2, 54.8), L(27.2, 31), Q(26.2, 28.4, 25.8, 25), Q(25.4, 21.6, 27, 20.6), Z,
    ], SLATE, ink, 1.3),
    shape([M(29.4, 31.4), L(36, 31.2), L(38.8, 51.6), Q(33.4, 53.2, 27.6, 51.8), Z], CREAM, ink, 1),
    shape([M(27.2, 31), Q(31.6, 32.2, 35.8, 31), M(29.6, 31.6), L(28.2, 35.4), M(30.2, 31.7), L(30.6, 35.6)], null, ink, 0.8),
    shape([M(31.4, 37), L(32.2, 49.6), M(26, 40), L(24.6, 52)], null, ink, 0.6),
    // Toes peeking out under the hem.
    shape([...ellipse(28.4, 56.2, 2.2, 1.1), ...ellipse(35.4, 56.4, 2.4, 1.1)], fur, ink, 0.8),
    shape([M(26.6, 56.6), L(26, 57.2), M(37.4, 56.6), L(38.2, 57.2), M(36.4, 56.9), L(36.9, 57.4)], null, ink, 0.6),
    ...head,
    // Basket of grain on the hip.
    shape([M(37.2, 29.6), Q(38.4, 24.2, 39.6, 29.4), M(40.4, 29.2), Q(41.2, 23, 42.6, 29), M(43.2, 29.4), Q(45, 24.6, 45.6, 29.8)], null, ink, 1.3),
    shape([...ellipse(38.4, 26.4, 1, 2), ...ellipse(41.4, 25, 1.05, 2.2), ...ellipse(44.6, 26.4, 1, 2)], GRAIN, ink, 0.7),
    shape([M(35.8, 30.4), L(47.2, 30.4), Q(46.8, 38.6, 41.6, 39), Q(36.4, 38.6, 35.8, 30.4), Z], WICKER, ink, 1.1),
    shape([M(37, 33.4), Q(41.6, 34.6, 46.2, 33.4), M(37.8, 36.2), Q(41.6, 37.2, 45.4, 36.2), M(39.4, 30.6), L(39.8, 38.4), M(43.6, 30.6), L(43.2, 38.4)], null, LEATHER, 0.7),
    shape(ellipse(41.5, 30.4, 5.7, 1.3), GRAIN, ink, 0.9),
    shape([M(35.2, 21), Q(38.2, 21.2, 38.4, 25), L(38.2, 29.6), L(35.6, 30), L(35.4, 26), Z], SLATE, ink, 1.1),
    ...beastPaw(ink, species, 37, 31),
  ];
};

const farmerChild: Body = (ink, species, head) => {
  const fur = BEAST_LOOKS[species].fur;
  const at = (path: PathCommand[]) => place(path, CUB_BODY.dx, CUB_BODY.dy, CUB_BODY.s);
  return [
    ...beastTail(ink, species, 26.8, 45.6, 0.72),
    shape(at([M(26.6, 21.6), Q(23.8, 22, 23.6, 25.4), L(23.6, 33.6), L(26.2, 33.8), L(26.6, 26), Z]), CREAM, ink, 1),
    ...beastPaw(ink, species, 25.3, 46.2, 1.45),
    // Bare furred legs on their toes.
    shape([M(28.4, 46), L(30.4, 46), L(30.4, 53.4), L(28.2, 53.4), Z, M(32.6, 46), L(34.6, 46), L(34.6, 53.4), L(32.4, 53.4), Z], fur, ink, 0.9),
    ...beastFoot(ink, species, 29.3, -1, 57, 0.78),
    ...beastFoot(ink, species, 33.6, 1, 57, 0.78),
    shape([
      M(28, 34), Q(31.6, 32.6, 35.2, 34), Q(37, 34.8, 36.8, 37.6), L(36.6, 40.6), L(37.8, 47.2),
      Q(31.6, 48.6, 25.4, 47.2), L(26.4, 40.6), L(26.2, 37.6), Q(26.2, 34.8, 28, 34), Z,
    ], CREAM, ink, 1.2),
    shape([M(26.3, 41.2), Q(31.6, 42.2, 36.7, 41.2)], null, LEATHER, 1.1),
    ...head,
    // A sheaf of wheat held up in the front arm, clear of the muzzle.
    ...shift([
      shape([M(37.2, 51), L(40.6, 33.4), M(38.6, 51.2), L(41, 33.6), M(40.2, 51), L(41.6, 33.6), M(41.6, 50.6), L(42.2, 33.8)], null, ink, 1.6),
      shape([M(37.2, 51), L(40.6, 33.4), M(38.6, 51.2), L(41, 33.6), M(40.2, 51), L(41.6, 33.6), M(41.6, 50.6), L(42.2, 33.8)], null, STRAW_SHADE, 0.7),
      shape([
        ...ellipse(39.4, 31.6, 1, 2.3), ...ellipse(41.6, 30.4, 1, 2.4), ...ellipse(43.8, 31.6, 1, 2.3), ...ellipse(40.4, 34.4, 0.9, 2), ...ellipse(43, 34.2, 0.9, 2),
      ], GRAIN, ink, 0.7),
      shape([M(38.4, 43.4), Q(40.4, 44.6, 42.6, 43.6), L(42.4, 45.6), Q(40.2, 46.6, 38, 45.4), Z], RED, ink, 0.8),
    ], 3.2, 1.6),
    shape([M(34.6, 34.6), Q(37.2, 35, 37.6, 37.8), L(41.6, 43.4), L(39.8, 45), L(35.4, 39), Z], CREAM, ink, 1),
    ...beastPaw(ink, species, 41.8, 45.4, 1.45),
  ];
};

const warriorMan: Body = (ink, species, head) => {
  const fur = BEAST_LOOKS[species].fur;
  return [
    ...beastTail(ink, species, 25, 39),
    ...backArm(ink, MAIL, 37, fur),
    ...legs(ink, LEATHER, BOOT, 44, 1.6),
    shape([M(24.2, 24), L(38.4, 24), L(39.6, 46.6), Q(31.4, 48, 23.2, 46.6), Z], MAIL, ink, 1.1),
    shape([M(25.4, 46.2), L(25.8, 44.6), M(28.6, 46.8), L(28.8, 45.2), M(31.8, 47), L(31.8, 45.4), M(35, 46.8), L(34.8, 45.2), M(38, 46.4), L(37.6, 44.8)], null, ink, 0.6),
    ...tunic(ink, RED, 44.4, 0.8),
    shape([M(31.3, 24.4), L(31.3, 31), M(28.6, 27.2), L(34, 27.2)], null, GOLD, 1.2),
    ...head,
    shape([M(35.2, 21), Q(38.8, 21, 39.4, 24.6), L(40.8, 28.2), L(38.2, 29.8), L(36.2, 26.6), Z], MAIL, ink, 1.1),
    ...sword(ink, 41.4, 29),
    ...beastPaw(ink, species, 40.4, 29.2),
  ];
};

const warriorWoman: Body = (ink, species, head) => {
  const look = BEAST_LOOKS[species];
  return [
    ...beastTail(ink, species, 25, 39),
    ...backArm(ink, MAIL, 36.6, look.fur),
    // A braid of head fur down the back, over the far arm.
    ...braid(ink, look.shade, 25.8, 15.6, 15),
    ...legs(ink, LEATHER, BOOT, 43, 1.4),
    shape([M(25, 32), Q(31.3, 33.4, 37.6, 32), L(39.6, 44.6), Q(31.4, 46.2, 23.2, 44.6), Z], RED, ink, 1.1),
    shape([M(25.4, 33.2), L(24.2, 44.6), L(27.6, 45.2), L(28.2, 33.6), Z, M(30.2, 33.8), L(29.8, 45.6), L(33.2, 45.6), L(33, 33.8), Z, M(35, 33.6), L(35.8, 45.2), L(39, 44.6), L(37.4, 33.2), Z], LEATHER, ink, 0.8),
    shape([
      M(26.6, 20.6), Q(31.2, 19.6, 36, 20.6), Q(38.2, 21.6, 37.8, 25.2), Q(37.6, 28.4, 36.6, 30.4), L(37.2, 33.4),
      Q(31.2, 34.8, 25.4, 33.4), L(26, 30.4), Q(25, 28, 24.8, 25), Q(24.8, 21.6, 26.6, 20.6), Z,
    ], STEEL, ink, 1.3),
    shape([M(30.2, 24.2), Q(32.4, 27.8, 35.4, 25.4), M(31, 30), Q(32.6, 31, 35.6, 30.2)], null, STEEL_SHADE, 0.9),
    shape([M(27.4, 23.4), Q(27.6, 27.6, 29.2, 30.6)], null, '#f2f2ec', 0.8),
    shape([M(25.3, 32.4), Q(31.2, 33.8, 37, 32.4), L(37.2, 34.2), Q(31.2, 35.6, 25.1, 34.2), Z], LEATHER_DARK, ink, 0.8),
    ...head,
    shape([M(35.2, 21), Q(38.6, 21, 39.2, 24.6), L(40.6, 28.2), L(38.2, 29.6), L(36.2, 26.6), Z], MAIL, ink, 1.1),
    ...sword(ink, 41.2, 29),
    ...beastPaw(ink, species, 40.2, 29.2),
  ];
};

const shieldWarriorMan: Body = (ink, species, head) => [
  ...beastTail(ink, species, 25, 39),
  ...legs(ink, LEATHER, BOOT, 44, 1.4),
  shape([M(24.2, 30), L(38.4, 30), L(39.6, 46.6), Q(31.4, 48, 23.2, 46.6), Z], MAIL, ink, 1.1),
  ...tunic(ink, BLUE, 44.6, 0.8, null),
  shape([M(26, 20.6), Q(31.2, 18.8, 36.4, 20.6), L(36.6, 24), Q(31.2, 22.6, 25.8, 24), Z], MAIL, ink, 0.9),
  ...head,
  ...spear(ink, 44.2),
  shape([M(36.4, 21.2), Q(39.6, 21.6, 40.4, 25.6), L(43.6, 28.8), L(41.8, 31.2), L(38, 28.4), Z], BLUE, ink, 1.1),
  ...beastPaw(ink, species, 44, 30.2),
  ...roundShield(ink),
];

const shieldWarriorWoman: Body = (ink, species, head) => {
  const look = BEAST_LOOKS[species];
  return [
    ...beastTail(ink, species, 25, 39),
    // A long braid swinging out behind the shield.
    shape([
      M(26.4, 14.2), Q(23.2, 16.2, 22.2, 20), Q(21.4, 23.4, 20.6, 26.6), L(22.2, 27), Q(23.2, 23.6, 24, 20.6), Q(25, 17.6, 27.4, 16), Z,
    ], look.shade, ink, 0.9),
    shape([M(25.2, 15.8), L(24.2, 17.8), M(23.6, 18.6), L(22.9, 21), M(22.6, 21.8), L(22, 24.2)], null, look.dark, 0.7),
    shape(rod(20.4, 27.6, 22.6, 28.2, 1.8), RED_DARK, ink, 0.6),
    shape([M(20.6, 28.4), Q(20.2, 30.4, 20.8, 31.6), L(21.8, 31.6), Q(22, 30.2, 22.2, 28.8), Z], look.shade, ink, 0.7),
    ...legs(ink, LEATHER, BOOT, 44, 1.2),
    shape([M(24.4, 30), L(38.2, 30), L(39.4, 46.4), Q(31.4, 47.8, 23.4, 46.4), Z], RED, ink, 1.1),
    shape([
      M(26.6, 20.6), Q(31.2, 19.6, 36, 20.6), Q(38.2, 21.6, 37.8, 25.2), Q(37.6, 28.4, 36.6, 30.4), L(37.2, 33.4),
      Q(31.2, 34.8, 25.4, 33.4), L(26, 30.4), Q(25, 28, 24.8, 25), Q(24.8, 21.6, 26.6, 20.6), Z,
    ], STEEL, ink, 1.3),
    ...head,
    ...spear(ink, 43.6),
    shape([M(36.2, 21.2), Q(39.4, 21.6, 40, 25.6), L(43, 28.8), L(41.2, 31.2), L(37.6, 28.4), Z], RED, ink, 1.1),
    ...beastPaw(ink, species, 43.4, 30.2),
    ...kiteShield(ink),
  ];
};

const bowman: Body = (ink, species, head) => {
  const fur = BEAST_LOOKS[species].fur;
  return [
    ...beastTail(ink, species, 25.2, 39),
    ...quiver(ink, LEATHER_DARK),
    ...backArm(ink, GREEN_DARK, 37.2, fur),
    ...bareLegs(ink, species, TAN_SHADE, 43, 0.8),
    ...tunic(ink, GREEN, 45, 1.4),
    ...head,
    ...longbow(ink),
    shape([M(35.2, 26.2), Q(38.6, 25, 42, 28.6), L(50.4, 29.4), L(50.2, 32.6), L(41.4, 32.2), Q(37.6, 31.6, 35.6, 30), Z], GREEN_DARK, ink, 1.1),
    ...beastPaw(ink, species, 51.2, 31),
  ];
};

const bowwoman: Body = (ink, species, head) => {
  const fur = BEAST_LOOKS[species].fur;
  return [
    ...beastTail(ink, species, 25.6, 40),
    ...quiver(ink, LEATHER_DARK),
    ...backArm(ink, PLUM, 36.6, fur),
    ...bareLegs(ink, species, TAN_SHADE, 43, 0.6),
    shape([
      M(26.6, 20.6), Q(31.2, 19.4, 36, 20.6), Q(38, 21.6, 37.6, 25), Q(37, 28.6, 36.4, 31.6), L(40.6, 45.4),
      Q(31.4, 47.8, 22.4, 45.4), L(26.4, 31.6), Q(25.4, 28.6, 25, 25), Q(24.8, 21.6, 26.6, 20.6), Z,
    ], PLUM, ink, 1.3),
    shape([M(26.4, 31.2), Q(31.4, 32.4, 36.4, 31.2), L(36.6, 33.2), Q(31.4, 34.4, 26.2, 33.2), Z], LEATHER_DARK, ink, 0.8),
    shape([M(29, 34.6), L(27.4, 45.4), M(34, 34.6), L(35.6, 45.8)], null, ink, 0.6),
    ...head,
    ...longbow(ink),
    shape([M(35.2, 26.2), Q(38.6, 25, 42, 28.6), L(50.4, 29.4), L(50.2, 32.6), L(41.4, 32.2), Q(37.6, 31.6, 35.6, 30), Z], PLUM, ink, 1.1),
    ...beastPaw(ink, species, 51.2, 31),
  ];
};

const PELT = '#8a6e52';
const PELT_SHADE = '#5e4a36';
const BONE = '#efe6cf';

const chief: Body = (ink, species, head) => {
  const fur = BEAST_LOOKS[species].fur;
  return [
    // A crimson cloak to the ground behind him; the tail sweeps out over it.
    shape([M(25.2, 21.4), Q(19.4, 34, 15.8, 56.4), Q(31.4, 58.8, 47, 56.4), Q(43.4, 34, 37.4, 21.4), Z], CRIMSON, ink, 1.4),
    shape([M(19.8, 37), Q(18.6, 46, 18.4, 55.6), M(43.2, 37), Q(44.4, 46, 44.6, 55.6)], null, CRIMSON_DARK, 1.1),
    ...beastTail(ink, species, 25.6, 41),
    ...beastFoot(ink, species, 28.4, -1),
    ...beastFoot(ink, species, 34.4, 1),
    // A knee-length robe with a gold hem and belt.
    shape([M(26.4, 21.4), L(36.4, 21.4), L(38.8, 52.4), Q(31.6, 54, 24.4, 52.4), Z], BLUE, ink, 1.2),
    shape([M(24.6, 50.6), Q(31.6, 52.2, 38.6, 50.6)], null, GOLD, 1.2),
    shape([M(25.6, 32.4), Q(31.4, 33.6, 37.4, 32.4), L(37.6, 34.4), Q(31.4, 35.6, 25.4, 34.4), Z], GOLD_SHADE, ink, 0.8),
    shape([M(31.4, 21.4), L(31.6, 51.6)], null, BLUE_DARK, 0.8),
    ...backArm(ink, CRIMSON, 36.4, fur).slice(1),
    ...head,
    // A shaggy pelt over the shoulders and a necklace of bone fangs.
    shape([
      M(24.2, 25), Q(23.8, 20, 31.2, 19.6), Q(38.8, 20, 38.4, 25), L(37.4, 27.6), L(36.6, 26.4), L(35.4, 28.6), L(34.2, 27),
      L(32.8, 29), L(31.6, 27.4), L(30, 29), L(29, 27.2), L(27.4, 28.6), L(26.6, 26.6), L(25.2, 27.8), Z,
    ], PELT, ink, 1.1),
    shape([M(25.6, 23.4), L(26.4, 24.6), M(28.2, 22), L(28.8, 23.6), M(34.6, 22), L(34, 23.6), M(36.8, 23.2), L(36, 24.6)], null, PELT_SHADE, 0.7),
    shape([M(27, 23.4), Q(31.4, 27, 35.8, 23.4)], null, LEATHER_DARK, 0.7),
    shape([
      M(28.2, 24.6), L(28.6, 27.2), L(29.4, 25.2), Z, M(30.4, 25.6), L(31.2, 28.4), L(31.8, 25.8), Z,
      M(33, 25.6), L(33.6, 28.2), L(34.2, 25.2), Z, M(35, 24.6), L(35.6, 26.8), L(35.8, 24.2), Z,
    ], BONE, ink, 0.5),
    // A tall staff crowned with bone horns, in the front paw.
    shape(rod(44, 56.6, 44, 10.4, 1.6), WOOD, ink, 0.9),
    shape([M(44, 10.8), Q(40.4, 9.8, 40.6, 5), Q(41.4, 8, 44, 8.4), Q(46.6, 8, 47.4, 5), Q(47.6, 9.8, 44, 10.8), Z], BONE, ink, 0.9),
    shape(ellipse(44, 10.6, 1.4, 1.1), GOLD, ink, 0.8),
    shape([M(43.2, 13), L(41.4, 17.6), M(44.8, 13), L(46.4, 17.2)], null, RED, 0.9),
    shape([M(35.6, 24), Q(38.6, 24, 39.4, 27.4), L(42.6, 30.8), L(40.6, 32.6), L(36.4, 28.6), Z], CRIMSON, ink, 1.1),
    ...beastPaw(ink, species, 44, 32),
  ];
};

const chieftess: Body = (ink, species, head) => {
  const fur = BEAST_LOOKS[species].fur;
  return [
    shape([M(25.6, 21.6), Q(21.4, 36, 19.6, 56.6), Q(31.4, 58, 43.4, 56.6), Q(41.4, 36, 37, 21.6), Z], CRIMSON, ink, 1.4),
    shape([M(22.6, 36), Q(21.4, 46, 21.2, 55.4)], null, CRIMSON_DARK, 1.1),
    ...beastTail(ink, species, 26, 42),
    // A gown with a fitted bodice and a full skirt trailing on the ground.
    shape([
      M(27.4, 21.2), Q(31.2, 20.4, 35.4, 21.2), Q(36.8, 25, 35.8, 31.2), Q(39.8, 42, 44.6, 55.6), Q(42, 57.6, 31.4, 57.4),
      Q(23.2, 57.4, 21.6, 56), Q(24.6, 42, 27, 31.2), Q(26, 25, 27.4, 21.2), Z,
    ], GREEN, ink, 1.3),
    shape([M(27, 31.2), Q(31.4, 32.4, 35.8, 31.2)], null, GOLD, 1.3),
    shape([M(31.4, 33), Q(32.6, 44, 34.6, 56.6), M(28.6, 33.4), Q(27, 44, 26.4, 56.6)], null, GREEN_DARK, 0.8),
    ...head,
    // A gold collar with a pendant.
    shape([M(27.4, 21.4), Q(31.4, 25.4, 35.4, 21.4), L(35, 22.8), Q(31.4, 26.6, 27.8, 22.8), Z], GOLD, ink, 0.7),
    shape(ellipse(31.4, 25.6, 0.9, 1.1), '#3f7fb0', ink, 0.6),
    // Bell sleeves meeting at the waist, paws clasped.
    shape([M(27.6, 21.8), Q(24.6, 23.6, 25.8, 30.2), L(30.8, 33.6), L(31.6, 31.4), L(28.6, 27.6), Z], GREEN, ink, 1.1),
    shape([M(34.6, 21.6), Q(37.8, 23.4, 36.6, 29.4), L(33.2, 33.8), L(31.2, 32), L(34, 28), Z], GREEN, ink, 1.1),
    shape(ellipse(31.8, 33.2, 1.7, 1.75), fur, ink, 0.9),
  ];
};

const BODIES: Readonly<Record<BeastfolkKind, Body>> = {
  'beast-farmer-man': farmerMan,
  'beast-farmer-woman': farmerWoman,
  'beast-farmer-child': farmerChild,
  'beast-warrior-man': warriorMan,
  'beast-warrior-woman': warriorWoman,
  'beast-shield-warrior-man': shieldWarriorMan,
  'beast-shield-warrior-woman': shieldWarriorWoman,
  'beast-archer-man': bowman,
  'beast-archer-woman': bowwoman,
  'beast-chief': chief,
  'beast-chieftess': chieftess,
};

/** The art of one kind in one species. */
export function beastfolkArt(ink: string, kind: BeastfolkKind, species: BeastSpecies): SymbolArt {
  return BODIES[kind](ink, species, beastHead(ink, species, BEASTFOLK_HEAD_ANCHORS[kind]));
}

/**
 * The catalogue (wolf) art of every kind; the other species are registered alongside it, so drawing a
 * placed beast picks its species' art (beast-species.ts speciesArt).
 */
export function createBeastfolkArt(ink: string): Readonly<Record<BeastfolkKind, SymbolArt>> {
  const result = {} as Record<BeastfolkKind, SymbolArt>;
  for (const kind of BEASTFOLK_KIND_IDS) {
    const variants = {} as Record<BeastSpecies, SymbolArt>;
    for (const species of BEAST_SPECIES) variants[species] = beastfolkArt(ink, kind, species);
    result[kind] = registerSpeciesArt(variants);
  }
  return result;
}

/** A head alone for the Species swatches: the head of the farmer, bare, in a 16-unit box. */
export function beastSwatchArt(ink: string, species: BeastSpecies): SymbolArt {
  return beastHead(ink, species, { x: 6.1, y: 9.4, s: 0.7, gear: 'none' });
}
