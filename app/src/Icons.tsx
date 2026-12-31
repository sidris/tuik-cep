import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';

type P = { size?: number; color: string; stroke?: number };
const base = (size = 24) => ({ width: size, height: size, viewBox: '0 0 24 24' });

export const IconSpark = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinejoin="round">
    <Path d="M11 3.5l1.9 5.1 5.1 1.9-5.1 1.9L11 17.5l-1.9-5.1L4 10.5l5.1-1.9z" />
    <Path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
  </Svg>
);

export const IconDoc = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M6 3.5h8.5L19 8v12.5H6z" />
    <Polyline points="14,3.5 14,8.5 19,8.5" />
    <Line x1="9" y1="12.5" x2="16" y2="12.5" />
    <Line x1="9" y1="16" x2="14" y2="16" />
  </Svg>
);

export const IconCalendar = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <Line x1="3.5" y1="10" x2="20.5" y2="10" />
    <Line x1="8" y1="3" x2="8" y2="7" />
    <Line x1="16" y1="3" x2="16" y2="7" />
  </Svg>
);

export const IconSliders = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round">
    <Line x1="4" y1="7" x2="20" y2="7" />
    <Line x1="4" y1="17" x2="20" y2="17" />
    <Circle cx="9" cy="7" r="2.3" fill="none" />
    <Circle cx="15" cy="17" r="2.3" fill="none" />
  </Svg>
);

export const IconBars = ({ size, color, stroke = 2 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round">
    <Line x1="6" y1="20" x2="6" y2="13" />
    <Line x1="12" y1="20" x2="12" y2="6" />
    <Line x1="18" y1="20" x2="18" y2="10" />
    <Circle cx="12" cy="3" r="0.6" fill={color} />
  </Svg>
);

export const IconExchange = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Polyline points="16,3.5 19.5,7 16,10.5" />
    <Line x1="4.5" y1="7" x2="19.5" y2="7" />
    <Polyline points="8,13.5 4.5,17 8,20.5" />
    <Line x1="19.5" y1="17" x2="4.5" y2="17" />
  </Svg>
);

export const IconGauge = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round">
    <Path d="M4 17a8 8 0 1 1 16 0" />
    <Line x1="12" y1="17" x2="16" y2="11" />
    <Circle cx="12" cy="17" r="1.2" fill={color} />
  </Svg>
);

export const IconArrowUp = ({ size, color, stroke = 2 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Line x1="12" y1="19" x2="12" y2="5" />
    <Polyline points="6,11 12,5 18,11" />
  </Svg>
);

export const IconChevronLeft = ({ size, color, stroke = 2 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Polyline points="15,5 8,12 15,19" />
  </Svg>
);

export const IconSearch = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round">
    <Circle cx="11" cy="11" r="6.5" />
    <Line x1="16" y1="16" x2="20" y2="20" />
  </Svg>
);

const STAR = 'M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z';
export const IconStar = ({ size, color, stroke = 1.8, filled }: P & { filled?: boolean }) => (
  <Svg {...base(size)} fill={filled ? color : 'none'} stroke={color} strokeWidth={stroke} strokeLinejoin="round">
    <Path d={STAR} />
  </Svg>
);

export const IconKamera = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
    <Circle cx="12" cy="13" r="3.6" />
  </Svg>
);

export const IconPlus = ({ size, color, stroke = 2 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round">
    <Line x1="12" y1="5" x2="12" y2="19" />
    <Line x1="5" y1="12" x2="19" y2="12" />
  </Svg>
);

export const IconPulse = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Polyline points="3,12.5 7.5,12.5 10,6 14,18.5 16.5,12.5 21,12.5" />
  </Svg>
);

export const IconShare = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H16" />
    <Polyline points="8.5,6.5 12,3 15.5,6.5" />
    <Line x1="12" y1="3" x2="12" y2="14" />
  </Svg>
);

export const IconChevronRight = ({ size, color, stroke = 2 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Polyline points="9,5 16,12 9,19" />
  </Svg>
);

export const IconClock = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Circle cx="12" cy="12" r="8.5" />
    <Polyline points="12,7.5 12,12 15,14" />
  </Svg>
);

export const IconCalendarPlus = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <Line x1="3.5" y1="10" x2="20.5" y2="10" />
    <Line x1="8" y1="3" x2="8" y2="7" />
    <Line x1="16" y1="3" x2="16" y2="7" />
    <Line x1="12" y1="12.5" x2="12" y2="18" />
    <Line x1="9.25" y1="15.25" x2="14.75" y2="15.25" />
  </Svg>
);

export const IconBell = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z" />
    <Path d="M10 20.5a2 2 0 0 0 4 0" />
  </Svg>
);

export const IconClose = ({ size, color, stroke = 2 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round">
    <Line x1="6.5" y1="6.5" x2="17.5" y2="17.5" />
    <Line x1="17.5" y1="6.5" x2="6.5" y2="17.5" />
  </Svg>
);

export const IconCompare = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Polyline points="3.5,16 8.5,10.5 12.5,13.5 20.5,6" />
    <Polyline points="3.5,19.5 9,17 13,18.5 20.5,13" strokeDasharray="2.5,2.5" />
  </Svg>
);

export const IconGlobe = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Circle cx="12" cy="12" r="8.5" />
    <Path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5s1.1-5.9 3.6-8.5z" />
  </Svg>
);

export const IconMic = ({ size, color, stroke = 1.9 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Rect x="9" y="3.5" width="6" height="11" rx="3" />
    <Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
    <Line x1="12" y1="18" x2="12" y2="20.5" />
  </Svg>
);

export const IconGear = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Circle cx="12" cy="12" r="3" />
    <Path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.5-2-3.5-2.4.9a7.5 7.5 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.4A7.5 7.5 0 0 0 7 6.4l-2.4-.9-2 3.5 2 1.5a7.6 7.6 0 0 0 0 3l-2 1.5 2 3.5 2.4-.9a7.5 7.5 0 0 0 2.6 1.5l.4 2.4h4l.4-2.4a7.5 7.5 0 0 0 2.6-1.5l2.4.9 2-3.5z" />
  </Svg>
);

export const IconArrowDown = ({ size, color, stroke = 2 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Line x1="12" y1="5" x2="12" y2="19" />
    <Polyline points="6,13 12,19 18,13" />
  </Svg>
);

// Kurum binası (para politikası)
export const IconBank = ({ size, color, stroke = 1.8 }: P) => (
  <Svg {...base(size)} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M3.5 9.5L12 4.5l8.5 5" />
    <Line x1="4.5" y1="20" x2="19.5" y2="20" />
    <Line x1="6.5" y1="11.5" x2="6.5" y2="17" />
    <Line x1="10.2" y1="11.5" x2="10.2" y2="17" />
    <Line x1="13.8" y1="11.5" x2="13.8" y2="17" />
    <Line x1="17.5" y1="11.5" x2="17.5" y2="17" />
  </Svg>
);

export const IconSoru = ({ size, color, stroke = 1.8 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth={stroke} />
    <Path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2.9-1.2 1.8" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
    <Circle cx="12" cy="16.4" r="1.1" fill={color} />
  </Svg>
);

export const IconKontrol = ({ size, color, stroke = 1.8 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M12 3l7.5 3v5.5c0 4.6-3.1 8-7.5 9.5-4.4-1.5-7.5-4.9-7.5-9.5V6L12 3z" stroke={color} strokeWidth={stroke} strokeLinejoin="round" />
    <Path d="M8.8 12l2.3 2.3 4.3-4.5" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);
