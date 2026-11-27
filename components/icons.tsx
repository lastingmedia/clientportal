// A small inline icon set (24px grid, stroke-based) so the UI needs no icon library or network fetch.
const paths: Record<string, React.ReactNode> = {
  home: <path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  bell: <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15l1.5-2ZM10 20.5a2 2 0 0 0 4 0" />,
  download: <path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" />,
  hand: <path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V11m0-5.5v-1a1.5 1.5 0 0 1 3 0V11m0-4a1.5 1.5 0 0 1 3 0v7.5a6 6 0 0 1-6 6h-.5a5 5 0 0 1-4.2-2.3L4.3 15.600a1.500 1.500 0 0 1 2.400-1.800L8 15" />,
  zoomin: <><circle cx="11" cy="11" r="6.500" /><path d="m16 16 4.500 4.500M11 8.500v5M8.500 11h5" /></>,
  upload: <path d="M12 16V5m0 0-4 4m4-4 4 4M5 15v4h14v-4" />,
  folder: <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5Z" />,
  "folder-plus": <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5ZM12 11v5m-2.5-2.5h5" />,
  assets: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="m3.5 16 4.5-4.5 4 4 3-3 5.5 5" /><circle cx="9" cy="9" r="1.2" /></>,
  trash: <path d="M5 7h14M10 4h4M7 7l1 12.5h8L17 7M10 11v5m4-5v5" />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  "chevron-right": <path d="m9 6 6 6-6 6" />,
  "chevron-left": <path d="m15 6-6 6 6 6" />,
  "chevron-updown": <path d="m8 9 4-4 4 4M8 15l4 4 4-4" />,
  grid: <><rect x="4" y="4" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" /></>,
  list: <path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />,
  mic: <><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6" /></>,
  filter: <><circle cx="12" cy="12" r="8.5" /><path d="M8 10h8M9.5 13h5M11 16h2" /></>,
  sort: <path d="M4 7h16M4 12h11M4 17h6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  dots: <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth="2.6" />,
  comment: <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5Z" />,
  share: <><path d="M12 4v10m0-10-3.5 3.5M12 4l3.5 3.5" /><path d="M6 11v7.5h12V11" /></>,
  user: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></>,
  users: <><circle cx="9" cy="9" r="3" /><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6M16 6.5a3 3 0 0 1 0 5.8M17.5 14.6c1.8.5 3 1.9 3.5 4.4" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  pin: <path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 1 0-13 0c0 5.4 6.5 11 6.5 11Zm0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />,
  rect: <rect x="4.5" y="6.5" width="15" height="11" rx="1.5" strokeDasharray="3 2.5" />,
  page: <path d="M7 3.5h7l4 4V20.5H7ZM14 3.5v4h4" />,
  send: <path d="M4 12 20 4l-4.5 16-3.5-6.5Zm8 1.5L20 4" />,
  arrow: <path d="M5 12h14m0 0-5-5m5 5-5 5" />,
  panel: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M14.5 4.5v15" /></>,
  sidebar: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9.5 4.5v15" /></>,
  help: <><circle cx="12" cy="12" r="8.5" /><path d="M9.7 9.5a2.5 2.5 0 1 1 3.4 2.3c-.7.4-1.1.9-1.1 1.7M12 16.5h.01" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2m0 13v2M3.5 12h2m13 0h2M6 6l1.4 1.4m9.2 9.2L18 18M6 18l1.4-1.4m9.2-9.2L18 6" /></>,
  signout: <path d="M10 5H6a1.5 1.5 0 0 0-1.5 1.5v11A1.5 1.5 0 0 0 6 19h4m4-3.5 3.5-3.5L14 8.5M8.5 12h9" />,
  edit: <path d="m5 19 .8-3.6L16.5 4.7a1.8 1.8 0 0 1 2.6 0l.2.2a1.8 1.8 0 0 1 0 2.6L8.6 18.2Z" />,
  move: <path d="M5 12h14m0 0-4-4m4 4-4 4M3.5 5v14" />,
  archive: <path d="M4 7.5h16V10H4ZM5.5 10v8.5h13V10M10 13.5h4" />,
  restore: <path d="M5 12a7 7 0 1 0 2.2-5.1M5 5v3.5h3.5" />,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="m3.5 16 4.5-4.5 4 4 3-3 5.5 5" /></>,
  file: <path d="M7 3.5h7l4 4V20.5H7ZM14 3.5v4h4M9.5 13h5M9.5 16.5h5" />,
  paperclip: <path d="m19 11-7.2 7.2a4.5 4.5 0 0 1-6.4-6.4l8-8a3 3 0 0 1 4.2 4.2l-8 8a1.5 1.5 0 0 1-2.1-2.1L14.5 8" />,
  star: <path d="m12 4 2.4 5 5.4.7-4 3.8 1 5.4L12 16.2 7.2 18.9l1-5.4-4-3.8 5.4-.7Z" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  external: <path d="M14 4.5h5.5V10M19.5 4.5 11 13M17.5 14v4.5h-12v-12H10" />,
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 20, className, title }: { name: IconName; size?: number; className?: string; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
      className={className} aria-hidden={title ? undefined : true} role={title ? "img" : undefined} aria-label={title}>
      {paths[name]}
    </svg>
  );
}
