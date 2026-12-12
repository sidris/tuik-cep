// TÜİK Cep — tema (kurumsal renk: rgb(213, 0, 50))
export const ACCENT = '#D50032';

export const lightColors = {
  bg: '#FFFFFF',
  surface: '#F4F5F2',
  card: '#F4F5F2',
  raised: '#FFFFFF',
  text: '#121417',
  muted: '#6E737B',
  faint: '#A5AAB1',
  line: '#E8E9E5',
  accent: ACCENT,
  accentSoft: '#FCE6EC',
  onAccent: '#FFFFFF',
  warn: '#9A5B00',
};

export const darkColors: typeof lightColors = {
  bg: '#0E0F11',
  surface: '#1A1C1F',
  card: '#1A1C1F',
  raised: '#24272B',
  text: '#F1F2F3',
  muted: '#A0A5AD',
  faint: '#6B7078',
  line: '#272A2E',
  accent: '#FF3B66',
  accentSoft: '#3A1420',
  onAccent: '#FFFFFF',
  warn: '#F0B35A',
};

export type Colors = typeof lightColors;

export const F = {
  r: 'Manrope_400Regular',
  m: 'Manrope_500Medium',
  sb: 'Manrope_600SemiBold',
  b: 'Manrope_700Bold',
  xb: 'Manrope_800ExtraBold',
};
