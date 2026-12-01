/**
 * Couleurs des dessins sur canvas (vu-mètres, spectre). Un canvas ne lit pas les
 * variables CSS : on les reprend ici, alignées sur le thème sombre de `styles.css`.
 */
export const METER_COLORS = {
  track: '#232831',
  safe: '#34d399',
  warn: '#fbbf24',
  danger: '#f43f5e',
  peak: '#e6e9ef',
  ledOff: '#2e3440',
} as const;

export const SPECTRUM_COLORS = {
  bar: '#10b981',
  top: '#6ee7b7',
  mark: '#7f8898',
  grid: '#232831',
} as const;
