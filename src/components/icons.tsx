const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const IconToday = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-brush">
    <path d="M5 19c3-1 4.5-3 5.5-6.5L14 4l4 1.5-3 8.5c-1.3 3.4-4 5-10 5z" />
    <path d="M12.2 9.5l4 1.5" />
  </svg>
);
export const IconBook = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico">
    <path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z" />
    <path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z" />
  </svg>
);
export const IconClock = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-clock">
    <circle cx="12" cy="12" r="8.5" />
    <path className="ico-hand" d="M12 7.5V12l3 2" />
  </svg>
);
export const IconGear = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-gear">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2L5.5 5.5" />
  </svg>
);
export const IconBack = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico"><path d="M15 5l-7 7 7 7" /></svg>
);
export const IconClose = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico"><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const IconSpeaker = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-speaker">
    <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
    <path className="ico-wave" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </svg>
);
export const IconPlus = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-plus"><path d="M12 5v14M5 12h14" /></svg>
);
export const IconChevron = () => (
  <svg viewBox="0 0 24 24" {...P} width="18" height="18" className="ico ico-chev"><path d="M9 5l7 7-7 7" /></svg>
);
export const IconArrowRight = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-arrow"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
export const IconLock = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-lock">
    <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
    <path className="ico-shackle" d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
  </svg>
);
export const IconUnlock = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-unlock">
    <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
    <path className="ico-shackle" d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7" />
  </svg>
);
export const IconNote = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico">
    <path d="M6 3.5h9l3.5 3.5v13.5H6z" />
    <path d="M15 3.5V7h3.5M9 11h6M9 14.5h6M9 18h3.5" />
  </svg>
);

/** Twin kanji cards for Look-alikes mode; fans apart on hover/tap. */
export const IconCompare = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-compare">
    <rect className="ico-card-l" x="2.8" y="5" width="7.8" height="14" rx="2" />
    <rect className="ico-card-r" x="13.4" y="5" width="7.8" height="14" rx="2" />
  </svg>
);

/** Circular loop arrow for Drill / Repeat. */
export const IconRepeat = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-repeat">
    <path d="M17 3.5l3 3-3 3" />
    <path d="M4 11V9.5A3 3 0 0 1 7 6.5h13" />
    <path d="M7 20.5l-3-3 3-3" />
    <path d="M20 13v1.5a3 3 0 0 1-3 3H4" />
  </svg>
);

/** Layered deck for More due words. */
export const IconStack = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-stack">
    <path className="ico-layer-top" d="M12 4L3.5 8.5 12 13l8.5-4.5z" />
    <path className="ico-layer-mid" d="M3.5 12.5L12 17l8.5-4.5" />
    <path className="ico-layer-bot" d="M3.5 16.5L12 21l8.5-4.5" />
  </svg>
);

/** Double chevron for Review ahead. */
export const IconAhead = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-ahead">
    <path className="ico-ahead-1" d="M6 6l6 6-6 6" />
    <path className="ico-ahead-2" d="M13 6l6 6-6 6" />
  </svg>
);

/** 2x2 kanji grid for Jōyō browser. */
export const IconGrid = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-grid">
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
  </svg>
);

/** Guided stroke trace icon. */
export const IconTrace = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-trace">
    <path d="M5 17c3.5-8 6.5-11 10-11 2 0 3.5 1.3 3.5 3.2 0 2.7-3 5.3-7.5 6.8" strokeDasharray="2.5 2.5" />
    <circle cx="18.5" cy="18.5" r="2" />
  </svg>
);

/** Freehand drawing squiggle. */
export const IconPenFree = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-free">
    <path d="M4 17c2.5-6 4.5-9 6.5-9s2 6.5 4.5 6.5c2 0 3.5-4.5 5-8" />
  </svg>
);

/** Curved undo arrow. */
export const IconUndo = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-undo">
    <path d="M9 7L4 11.5 9 16" />
    <path d="M4.5 11.5h9.5a5 5 0 0 1 0 10H12" />
  </svg>
);

/** Sparkle hint icon. */
export const IconHint = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-hint">
    <path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6-5.6-1.9 5.6-1.9z" />
  </svg>
);

/** Eye icon for Reveal / Show answer. */
export const IconEye = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-eye">
    <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
    <circle className="ico-pupil" cx="12" cy="12" r="2.6" />
  </svg>
);

/** Eraser / clear icon. */
export const IconClear = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-clear">
    <path d="M6.5 19.5h13" />
    <path d="M4.8 14.2l7.9-7.9a2 2 0 0 1 2.8 0l3.7 3.7a2 2 0 0 1 0 2.8l-6.2 6.2H8.5l-3.7-3.7a.8.8 0 0 1 0-1.1z" />
  </svg>
);

/** Checkmark icon. */
export const IconCheck = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-check">
    <path d="M5 12.5l4.8 4.8L19 7.5" />
  </svg>
);

/** Calendar / due today icon. */
export const IconCalendar = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico">
    <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
    <path d="M8 3.5v3.5M16 3.5v3.5M4 10h16" />
  </svg>
);

/** Pause / Play / Trash / Refresh / Import icons. */
export const IconPause = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico">
    <path d="M9 6v12M15 6v12" />
  </svg>
);
export const IconPlay = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico">
    <path d="M7.5 5.5l11 6.5-11 6.5z" />
  </svg>
);
export const IconTrash = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico">
    <path d="M4.5 7h15M9.5 4h5M7 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h5a1.5 1.5 0 0 0 1.5-1.5L17 7" />
  </svg>
);
export const IconRefresh = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico ico-repeat">
    <path d="M20 12a8 8 0 1 1-2.3-5.6" />
    <path d="M20 4.5v4.5h-4.5" />
  </svg>
);
export const IconDownload = () => (
  <svg viewBox="0 0 24 24" {...P} className="ico">
    <path d="M12 4.5v11M7.5 11.5L12 16l4.5-4.5M5 19.5h14" />
  </svg>
);
