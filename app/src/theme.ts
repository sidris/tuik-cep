// TÜİK Cep — tema (kurumsal renk: rgb(213, 0, 50))
export const ACCENT = '#D50032';

// Lacivert (rgb 28,49,68) yazı ve seçili öğeler; kırmızı marka, vurgu ve dolu kartlar.
export const lightColors = {
  bg: '#EEF2F6',
  // Sayfa zemininin geçişi (Zemin bileşeni)
  zemin: ['#E6ECF2', '#F5F5F8', '#FDEEF1'],
  surface: '#FFFFFF',
  card: '#FFFFFF',
  raised: '#F0F3F6',
  text: '#1C3144',
  muted: '#5E6E7D',
  faint: '#8795A2',
  line: '#E1E7EC',
  accent: ACCENT,
  accentSoft: '#FCE3E9',
  // navy: yazı ve ikon, navyFill: dolgu, navySoft: yumuşak zemin
  navy: '#1C3144',
  navyFill: '#1C3144',
  navySoft: '#DCE6EE',
  // Dolu kartların geçişi (politika faizi, geri sayım)
  gecis1: '#D50032',
  gecis2: '#930023',
  tab: '#FFFFFF',
  golge: '0px 6px 18px rgba(28,49,68,0.09)',
  onAccent: '#FFFFFF',
  warn: '#9A5B00',
  olumlu: '#1B7F57',
};

export const darkColors: typeof lightColors = {
  bg: '#0F151B',
  zemin: ['#15202B', '#0F151B', '#1A1217'],
  surface: '#1A232C',
  card: '#1A232C',
  raised: '#25313C',
  text: '#F1F4F6',
  muted: '#A3B0BC',
  faint: '#74828F',
  line: '#2A3641',
  accent: '#FF4A70',
  accentSoft: '#3E1824',
  navy: '#A9C8DF',
  navyFill: '#34566F',
  navySoft: '#243746',
  gecis1: '#C4002E',
  gecis2: '#7A001D',
  tab: '#161E26',
  golge: '0px 4px 14px rgba(0,0,0,0.25)',
  onAccent: '#FFFFFF',
  warn: '#F0B35A',
  olumlu: '#4CC38A',
};

export type Colors = typeof lightColors;

export const F = {
  r: 'Manrope_400Regular',
  m: 'Manrope_500Medium',
  sb: 'Manrope_600SemiBold',
  b: 'Manrope_700Bold',
  xb: 'Manrope_800ExtraBold',
};
