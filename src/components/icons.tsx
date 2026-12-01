const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const IconToday = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M5 19c3-1 4.5-3 5.5-6.5L14 4l4 1.5-3 8.5c-1.3 3.4-4 5-10 5z" /><path d="M12.2 9.5l4 1.5" /></svg>
);
export const IconBook = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z" /><path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z" /></svg>
);
export const IconClock = () => (
  <svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
);
export const IconGear = () => (
  <svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2L5.5 5.5" /></svg>
);
export const IconBack = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M15 5l-7 7 7 7" /></svg>
);
export const IconClose = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const IconSpeaker = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></svg>
);
export const IconPlus = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M12 5v14M5 12h14" /></svg>
);
export const IconChevron = () => (
  <svg viewBox="0 0 24 24" {...P} width="18" height="18"><path d="M9 5l7 7-7 7" /></svg>
);
export const IconLock = () => (
  <svg viewBox="0 0 24 24" {...P}><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></svg>
);
export const IconNote = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M6 3.5h9l3.5 3.5v13.5H6z" /><path d="M15 3.5V7h3.5M9 11h6M9 14.5h6M9 18h3.5" /></svg>
);
