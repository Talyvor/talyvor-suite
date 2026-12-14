import { cn } from '../lib/cn'

// B57.6 — Pocket's line icons, path for path from the reference (design/pocket/index.html, its .ico drawings):
// a 24px grid, 1.9 stroke, round caps and joins, in currentColor. `spending` and `scan` are the sidebar's two
// besides the item's list; `work` is the sidebar's Track and Docs checklist.
const ICONS = {
  home: (
    <>
      <path d="M4 11.5 12 5l8 6.5" />
      <path d="M6.5 10v9h11v-9" />
      <path d="M10 19v-5h4v5" />
    </>
  ),
  approvals: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="m8.5 12.3 2.4 2.4 4.6-5" />
    </>
  ),
  agents: (
    <>
      <rect x="5" y="7" width="14" height="11" rx="5" />
      <circle cx="9.7" cy="12" r="1" fill="currentColor" />
      <circle cx="14.3" cy="12" r="1" fill="currentColor" />
      <path d="M12 4v3" />
    </>
  ),
  payments: (
    <>
      <path d="M5 9h12l-3-3" />
      <path d="M19 15H7l3 3" />
    </>
  ),
  statements: (
    <>
      <path d="M7 3.5h7l4 4V20.5H7z" />
      <path d="M14 3.5V8h4" />
      <path d="M9.5 12h6M9.5 15.5h6" />
    </>
  ),
  spending: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4v8l5.7 5.7" />
      <path d="M12 12h8" />
    </>
  ),
  marketplace: (
    <>
      <path d="M4.5 9.5 6 5h12l1.5 4.5" />
      <path d="M4.5 9.5c0 1.6 1.2 2.6 2.6 2.6S9.8 11 9.8 9.5c0 1.6 1.1 2.6 2.2 2.6s2.2-1 2.2-2.6c0 1.6 1.2 2.6 2.6 2.6s2.6-1 2.6-2.6" />
      <path d="M6 12v7.5h12V12" />
    </>
  ),
  rooms: (
    <>
      <circle cx="9" cy="9" r="3" />
      <circle cx="16.5" cy="10" r="2.4" />
      <path d="M3.8 19c.5-3 2.6-4.6 5.2-4.6s4.7 1.6 5.2 4.6" />
      <path d="M14.6 15.3c2.6-.4 4.9.9 5.6 3.7" />
    </>
  ),
  chat: <path d="M5 6.5h14v9.5H11l-4 3.5v-3.5H5z" />,
  // B68.7 — Money on the rail of four (talyvor-chat src/chat.js wallet).
  wallet: (
    <>
      <path d="M4 8.5v-1A2.5 2.5 0 0 1 6.5 5H16a2 2 0 0 1 2 2v1.5" />
      <rect x="4" y="8.5" width="16.5" height="11" rx="2.5" />
      <path d="M16 14h.6" />
    </>
  ),
  scan: (
    <>
      <path d="M5 19V5" />
      <path d="M5 19h14" />
      <path d="m8 15 3.5-4 3 2.5L19 8" />
    </>
  ),
  work: (
    <>
      <path d="M10 7h9M10 12h9M10 17h9" />
      <path d="m4.5 7 1 1 2-2M4.5 12l1 1 2-2M4.5 17l1 1 2-2" />
    </>
  ),
  code: <path d="m9 8-4 4 4 4M15 8l4 4-4 4" />,
  billing: (
    <>
      <rect x="3" y="6.5" width="18" height="11" rx="2" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M6.5 10v4M17.5 10v4" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.3M12 18.2v2.3M3.5 12h2.3M18.2 12h2.3M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6" />
    </>
  ),
  pause: <path d="M9 6.5v11M15 6.5v11" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.5-4.5" />
    </>
  ),
  bell: (
    <>
      <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z" />
      <path d="M10 20.5h4" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  chev: <path d="M10 7l5 5-5 5" />,
  // B57.184 — the door's Back, the country picker's globe and the Sandbox note's bubble (Pocket Live's back, globe, help).
  back: <path d="M15 5 8 12l7 7" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.5 2.3 3.5 5.3 3.5 8.5s-1 6.2-3.5 8.5c-2.5-2.3-3.5-5.3-3.5-8.5s1-6.2 3.5-8.5z" />
    </>
  ),
  // B57.257 — the link on a service to connect and on the line once it is (talyvor-chat's link).
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  message: (
    <>
      <path d="M4.5 6.5A2.5 2.5 0 0 1 7 4h10a2.5 2.5 0 0 1 2.5 2.5v8A2.5 2.5 0 0 1 17 17h-5l-4.5 3.5V17H7a2.5 2.5 0 0 1-2.5-2.5z" />
      <path d="M9 9.5h6M9 12.5h3.5" />
    </>
  ),
  faceid: (
    <>
      <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
      <path d="M9 9.5v1.2M15 9.5v1.2M12 9.5v3.5h-1" />
      <path d="M9.3 15.3c1.6 1.3 3.8 1.3 5.4 0" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2.5" />
      <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="3.5" />
      <path d="m10.5 12.5 7.5-7.5M15.5 7.5l2.5 2.5M13.5 9.5l2 2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20c1-3.6 4-5.5 7.5-5.5s6.5 1.9 7.5 5.5" />
    </>
  ),
  check: <path d="M6 12.5l4 4 8-9" />,
  // B68.9 — the first line of an agent's chat: who reads what you write there (CHAT-DESIGN.md section 3).
  eye: (
    <>
      <path d="M3 12s3.3-6 9-6 9 6 9 6-3.3 6-9 6-9-6-9-6z" />
      <circle cx="12" cy="12" r="2.75" />
    </>
  ),
  x: <path d="m7 7 10 10M17 7 7 17" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  card: (
    <>
      <rect x="3.5" y="6" width="17" height="12" rx="3" />
      <path d="M3.5 10h17" />
    </>
  ),
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  copy: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="2.5" />
      <path d="M16 8V6.5A1.5 1.5 0 0 0 14.5 5h-8A1.5 1.5 0 0 0 5 6.5v8A1.5 1.5 0 0 0 6.5 16H8" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.5 19 6v5.5c0 4.3-3 7.4-7 9-4-1.6-7-4.7-7-9V6z" />
      <path d="m9 12 2.2 2.2 4-4.4" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="3" />
      <path d="M11 18h2" />
    </>
  ),
  send: (
    <>
      <path d="M5 12 19 5l-4 14-3.5-5.5z" />
      <path d="m11.5 13.5 3.5-3.5" />
    </>
  ),
  download: (
    <>
      <path d="M12 4.5v10M7.5 10.5 12 15l4.5-4.5" />
      <path d="M5 19.5h14" />
    </>
  ),
  invoices: (
    <>
      <path d="M7 3.5h10v17l-2.5-1.6-2.5 1.6-2.5-1.6L7 20.5z" />
      <path d="M9.5 8h5M9.5 11.5h5M9.5 15h3" />
    </>
  ),
  coin: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3.5" />
    </>
  ),
  model: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="3" />
      <path d="M10 3.5v2.5M14 3.5v2.5M10 18v2.5M14 18v2.5M3.5 10h2.5M3.5 14h2.5M18 10h2.5M18 14h2.5" />
    </>
  ),
  keyboard: (
    <>
      <rect x="3.5" y="6.5" width="17" height="11" rx="2.5" />
      <path d="M7.5 10h1M11.5 10h1M15.5 10h1M8 14h8" />
    </>
  ),
  // B57.228 — Settings' Look and sound, as Pocket Live draws its row.
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  // B61.134 — Statements' three files (Pocket Live DESIGN.md 16.2): the PDF, the Excel sheet and the CSV's rows.
  doc: (
    <>
      <path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5a1.5 1.5 0 0 1 1-1.5z" />
      <path d="M14 3.5v4h4M9 12.5h6M9 16h6" />
    </>
  ),
  sheet: (
    <>
      <rect x="4" y="4.5" width="16" height="15" rx="2.5" />
      <path d="M4 9.5h16M4 14.5h16M10 9.5v10" />
    </>
  ),
  rows: <path d="M5 7h14M5 12h14M5 17h14" />,
  // B57.262 — a voice note's line and your own message's two ticks on Chats (talyvor-chat's mic and ticks).
  mic: (
    <>
      <rect x="9" y="3.5" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
    </>
  ),
  ticks: <path d="m2.5 12.8 3.5 3.5 7-8.3M11 15.3l1 1 7-8.3" />,
  // B68.57 — a call's Call button and its controls on Chats, drawn as the phone draws them (B68.52).
  call: <path d="M6.5 4h3L11 8 9 9.5a11 11 0 0 0 5.5 5.5l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4z" />,
  video: (
    <>
      <rect x="3" y="6.5" width="12.5" height="11" rx="2.5" />
      <path d="m15.5 10.5 5-3v9l-5-3z" />
    </>
  ),
  speaker: <path d="M4 10v4h3.5l4.5 4V6l-4.5 4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />,
  repeat: <path d="M4.5 11V9.5a3 3 0 0 1 3-3h10L15 4M19.5 13v1.5a3 3 0 0 1-3 3h-10L9 20" />,
  // End in a call: the call mark turned 135° to hang up, as the phone turns it.
  hangup: <path transform="rotate(135 12 12)" d="M6.5 4h3L11 8 9 9.5a11 11 0 0 0 5.5 5.5l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4z" />,
  // B57.291 — a code to scan: talyvor-chat's scan mark (src/chat.js), on Settings' My code row. `scan` stays the sidebar's.
  qr: (
    <>
      <path d="M4 8.5v-2A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2" />
      <rect x="8.5" y="8.5" width="3" height="3" rx=".6" />
      <rect x="12.8" y="12.8" width="2.7" height="2.7" rx=".6" />
      <path d="M14 8.8h1.5M8.8 13.5v1.7" />
    </>
  ),
} as const

export type IconName = keyof typeof ICONS
export const iconNames = Object.keys(ICONS) as IconName[]

export interface IconProps extends Omit<React.SVGProps<SVGSVGElement>, 'name' | 'ref'> {
  name: IconName
  /** 20 in a row or a button, 16 beside small text. */
  size?: number
  className?: string
}

/** One of Pocket's line icons. Decorative: the label beside it names the thing. */
export function Icon({ name, size = 20, className, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-icon={name}
      className={cn('shrink-0', className)}
      {...props}
    >
      {ICONS[name]}
    </svg>
  )
}
