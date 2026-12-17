const paths = {
  logo: 'M3 7l9-4 9 4-9 4-9-4zm0 5 9 4 9-4M3 17l9 4 9-4',
  spark: 'M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4L12 2z',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M16 9h.01',
  landscape: 'M3 6h18v12H3z',
  square: 'M5 5h14v14H5z',
  portrait: 'M7 3h10v18H7z',
  video: 'M3 5h18v14H3zM7 5v14m10-14v14M3 10h4m-4 4h4m10-4h4m-4 4h4',
  play: 'M9 5l11 7-11 7V5z',
  pause: 'M9 5v14m6-14v14',
  search: 'M15.5 15.5L21 21M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z',
  refresh: 'M20 6v5h-5m5 0a8 8 0 1 0-1.6 6.5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  close: 'M6 6l12 12M18 6 6 18',
  chevron: 'M6 9l6 6 6-6',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zm0 9l8-4.5M12 12L4 7.5M12 12v9',
  notebook: 'M6 3h13v18H6zM9 3v18M12 8h4m-4 4h4m-4 4h3',
  check: 'M4 12l5 5L20 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  drive: 'M4 5h16l2 11v3H2v-3L4 5zM2 15h20m-5 2h2',
  warning: 'M12 3l10 17H2L12 3zm0 6v5m0 3h.01',
  tune: 'M4 7h6m4 0h6M10 5v4m4 6h6M4 15h6m4-2v4',
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
