export type HairStyle = 'hood' | 'short' | 'long' | 'topknot' | 'bald';
export type HiltStyle = 'classic' | 'curved' | 'guard' | 'ornate';

export interface JediLook {
  name: string;
  robe: number;
  skin: number;
  hair: HairStyle;
  hairColor: number;
  saber: number;
  hilt: HiltStyle;
}

export const ROBE_COLORS: { name: string; hex: number }[] = [
  { name: 'Temple Ivory', hex: 0xd9cdb4 },
  { name: 'Sand Brown', hex: 0x8a6a4a },
  { name: 'Umber', hex: 0x5a4030 },
  { name: 'Council Gold', hex: 0xb8943f },
  { name: 'Slate Blue', hex: 0x4c5a72 },
  { name: 'Moss', hex: 0x5c6a48 },
];
export const SKIN_TONES: { name: string; hex: number }[] = [
  { name: 'Porcelain', hex: 0xf1d3bd },
  { name: 'Fair', hex: 0xe0b394 },
  { name: 'Olive', hex: 0xc39069 },
  { name: 'Tan', hex: 0xa06c48 },
  { name: 'Brown', hex: 0x7a4c31 },
  { name: 'Deep', hex: 0x4e3022 },
  { name: 'Pale Blue', hex: 0x8fb0c4 },
  { name: 'Verdant', hex: 0x7f9a62 },
];
export const HAIR_STYLES: { name: string; id: HairStyle }[] = [
  { name: 'Hood', id: 'hood' },
  { name: 'Short', id: 'short' },
  { name: 'Long', id: 'long' },
  { name: 'Topknot', id: 'topknot' },
  { name: 'Shaved', id: 'bald' },
];
export const HAIR_COLORS: { name: string; hex: number }[] = [
  { name: 'Black', hex: 0x1d1714 },
  { name: 'Brown', hex: 0x4a3020 },
  { name: 'Auburn', hex: 0x7a3a22 },
  { name: 'Blond', hex: 0xc9a45e },
  { name: 'Silver', hex: 0xb8b8bc },
];
export const SABER_COLORS: { name: string; hex: number }[] = [
  { name: 'Azure', hex: 0x2f7bff },
  { name: 'Emerald', hex: 0x22ff55 },
  { name: 'Amethyst', hex: 0xb040ff },
  { name: 'Sunfire', hex: 0xffc21a },
  { name: 'Cyan', hex: 0x18e8ff },
  { name: 'Ivory', hex: 0xe8eeff },
];
export const HILT_STYLES: { name: string; id: HiltStyle }[] = [
  { name: 'Classic', id: 'classic' },
  { name: 'Curved', id: 'curved' },
  { name: 'Crossguard', id: 'guard' },
  { name: 'Temple Gold', id: 'ornate' },
];

export const SITH_RED = 0xff1a1a;

export const defaultLook = (): JediLook => ({
  name: 'Kaelen Tor',
  robe: ROBE_COLORS[0].hex,
  skin: SKIN_TONES[2].hex,
  hair: 'short',
  hairColor: HAIR_COLORS[1].hex,
  saber: SABER_COLORS[0].hex,
  hilt: 'ornate',
});
