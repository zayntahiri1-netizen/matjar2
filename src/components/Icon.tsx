"use client";

import type { SVGProps } from "react";

export type IconName =
  | "dashboard" | "cart" | "box" | "truck" | "book" | "users" | "chart" | "settings" | "shield"
  | "plus" | "minus" | "search" | "scan" | "printer" | "share" | "cash" | "card" | "clock"
  | "alert" | "check" | "x" | "chevronDown" | "chevronLeft" | "chevronRight" | "sun" | "moon"
  | "globe" | "wifi" | "wifiOff" | "cloud" | "trash" | "edit" | "download" | "upload" | "filter"
  | "arrowUp" | "arrowDown" | "menu" | "pin" | "receipt" | "scale" | "tag" | "calendar" | "phone"
  | "tablet" | "desktop" | "user" | "wallet" | "bank" | "percent" | "layers" | "sparkle" | "lock"
  | "eye" | "eyeOff" | "refresh" | "send" | "grid" | "list" | "camera" | "more" | "flame" | "trend"
  | "logout" | "store" | "image" | "key" | "keyboard" | "crown" | "play" | "star" | "whatsapp";

const P: Record<IconName, string> = {
  dashboard: "M3 13h8V3H3v10Zm10 8h8V11h-8v10ZM3 21h8v-6H3v6Zm10-12h8V3h-8v6Z",
  cart: "M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 2-1.55L21 8H6.2M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm9 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  box: "M21 8.5 12 3 3 8.5v7L12 21l9-5.5v-7ZM3.3 8.6 12 13.8l8.7-5.2M12 13.8V21",
  truck: "M3 6h11v10H3V6Zm11 3h4l3 3v4h-7V9ZM7 19a1.8 1.8 0 1 0 0-3.6A1.8 1.8 0 0 0 7 19Zm11 0a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z",
  book: "M4 4.5A2.5 2.5 0 0 1 6.5 2H20v16H6.5A2.5 2.5 0 0 0 4 20.5V4.5ZM4 20.5A2.5 2.5 0 0 1 6.5 18H20v4H6.5A2.5 2.5 0 0 1 4 20.5ZM9 7h7M9 11h5",
  users: "M16 20v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20M9 10.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM22 20v-1.5a4 4 0 0 0-3-3.87M16 3.6a4 4 0 0 1 0 7.75",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  settings: "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Zm8.4-3.2 1.7-1.3-2-3.5-2 .6a7 7 0 0 0-1.5-.9l-.4-2.1h-4l-.4 2.1c-.5.25-1 .55-1.5.9l-2-.6-2 3.5 1.7 1.3-1.7 1.3 2 3.5 2-.6c.45.35.95.65 1.5.9l.4 2.1h4l.4-2.1c.55-.25 1.05-.55 1.5-.9l2 .6 2-3.5-1.7-1.3Z",
  shield: "M12 22s8-4 8-10V5.5L12 2 4 5.5V12c0 6 8 10 8 10Zm-3-11 2.2 2.2L15.5 9",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35",
  scan: "M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M3 12h18",
  printer: "M7 8V3h10v5M7 18H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7v-7Z",
  share: "M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M12 15V3m0 0L8 7m4-4 4 4",
  cash: "M2 6h20v12H2V6Zm10 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM5.5 9.5h.01M18.5 14.5h.01",
  card: "M2 6.5A1.5 1.5 0 0 1 3.5 5h17A1.5 1.5 0 0 1 22 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 17.5v-11ZM2 10h20M6 14.5h4",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5l3.2 1.9",
  alert: "M12 3 1.8 20.2h20.4L12 3Zm0 6v5m0 3.2h.01",
  check: "M4 12.5 9.2 18 20 6.5",
  x: "M6 6l12 12M18 6 6 18",
  chevronDown: "m6 9 6 6 6-6",
  chevronLeft: "m15 6-6 6 6 6",
  chevronRight: "m9 6 6 6-6 6",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-14v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4",
  moon: "M20.5 14.8A8.5 8.5 0 0 1 9.2 3.5a8.5 8.5 0 1 0 11.3 11.3Z",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm9-9H3m13.5-4.5c1.6 3.2 1.6 5.8 0 9m-9-9c-1.6 3.2-1.6 5.8 0 9",
  wifi: "M2 8.5a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16.2a5 5 0 0 1 6 0M12 20h.01",
  wifiOff: "M2 4l20 16M8.5 16.5a5 5 0 0 1 6 0M5 12.8a10 10 0 0 1 4-2.4m6.5.4a10 10 0 0 1 5 2.7M2.5 8.9a15 15 0 0 1 5.3-3.2m9.4.7a15 15 0 0 1 5.3 3.2M12 20h.01",
  cloud: "M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 10.5 3.75 3.75 0 0 0 7 18Z",
  trash: "M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v6M14 11v6",
  edit: "M4 20h4L20 8l-4-4L4 16v4Zm10.5-14.5 4 4",
  download: "M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17",
  upload: "M12 21V9m0 0L7.5 13.5M12 9l4.5 4.5M4 7V4.5A1.5 1.5 0 0 1 5.5 3h13A1.5 1.5 0 0 1 20 4.5V7",
  filter: "M3 5h18l-7 8v6l-4 2v-8L3 5Z",
  arrowUp: "M12 20V4m0 0-6 6m6-6 6 6",
  arrowDown: "M12 4v16m0 0 6-6m-6 6-6-6",
  menu: "M3 6h18M3 12h18M3 18h18",
  pin: "M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  receipt: "M5 21V3h14v18l-2.3-1.6-2.3 1.6-2.4-1.6L9.6 21 7.3 19.4 5 21Zm4-12h6M9 13h6",
  scale: "M12 3v18M6 8h12M4 21h16M7 8 4 15h6L7 8Zm10 0-3 7h6l-3-7Z",
  tag: "M3 12.5V4h8.5L21 13.5 12.5 22 3 12.5Zm4-4.5h.01",
  calendar: "M4 6h16v15H4V6Zm4-3v4m8-4v4M4 11h16",
  phone: "M7 2h10v20H7V2Zm5 17.5h.01",
  tablet: "M5 3h14v18H5V3Zm7 15h.01",
  desktop: "M3 4h18v12H3V4Zm5 16h8m-4-4v4",
  user: "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm8 9a8 8 0 0 0-16 0",
  wallet: "M3 7.5A2.5 2.5 0 0 1 5.5 5H19v14H5.5A2.5 2.5 0 0 1 3 16.5v-9ZM16 12h5v-3h-5a1.5 1.5 0 0 0 0 3Z",
  bank: "M3 10 12 4l9 6M5 10v9m4.5-9v9m5-9v9M19 10v9M3 21h18",
  percent: "M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm11 11a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM5 19 19 5",
  layers: "m12 3 9 5-9 5-9-5 9-5Zm9 9-9 5-9-5m18 4.5-9 5-9-5",
  sparkle: "m12 3 1.9 5.4L19.5 10l-5.6 1.6L12 17l-1.9-5.4L4.5 10l5.6-1.6L12 3Zm7 10 .9 2.4 2.6.9-2.6.9-.9 2.4-.9-2.4-2.6-.9 2.6-.9.9-2.4Z",
  lock: "M6 11h12v10H6V11Zm3 0V7.5a3 3 0 0 1 6 0V11M12 15v3",
  keyboard: "M3 6h18v12H3V6Zm4 3h.01M10 9h.01M13 9h.01M16 9h.01M7 12h.01M10 12h.01M13 12h.01M16 12h.01M8 15h8",
  crown: "M3 18h18M4 16 3 7l5 4 4-6 4 6 5-4-1 9H4Z",
  play: "M7 4.5v15l12-7.5-12-7.5Z",
  star: "m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z",
  whatsapp: "M4 20l1.2-3.6A8 8 0 1 1 8 19.2L4 20Zm5-11.5c0 3.5 3 6.5 6.5 6.5l1.2-1.6-2-1-1 .9c-1-.4-2.6-2-3-3l.9-1-1-2L9 8.5Z",
  eye: "M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Zm10 2.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z",
  eyeOff: "M4 4l16 16M9.9 5.9A9.8 9.8 0 0 1 12 5.5c6.2 0 10 6.5 10 6.5a17 17 0 0 1-3.2 4M6.3 8.2A17 17 0 0 0 2 12s3.8 6.5 10 6.5c1.3 0 2.5-.3 3.5-.7M10 10a2.8 2.8 0 0 0 4 4",
  refresh: "M21 12a9 9 0 1 1-3-6.7M21 4v5h-5",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z",
  grid: "M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  camera: "M4 8h3l1.5-2.5h7L17 8h3v12H4V8Zm8 9.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  flame: "M12 22c4 0 6.5-2.6 6.5-6 0-4.5-4.5-6-4.5-11-3 1.5-4.5 4-4.5 6.5 0 1.5-.7 2-1.5 1.3A5 5 0 0 1 6.4 10C5.8 11.2 5.5 12.6 5.5 14c0 4.4 2.5 8 6.5 8Z",
  trend: "m3 17 6-6 4 4 8-8m0 0h-6m6 0v6",
  logout: "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11",
  store: "M3 9.5 4.5 4h15L21 9.5M3 9.5a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M5 11.5V20h14v-8.5M10 20v-5h4v5",
  image: "M4 5h16v14H4V5Zm0 11 4.5-4.5 4 4 2.5-2.5L20 18M15.5 9.5h.01",
  key: "M14.5 9.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM13.2 12.7 21 20.5M17.5 17l2-2M19 18.5l1.5-1.5",
};

export function Icon({
  name, size = 20, className, strokeWidth = 1.8, ...rest
}: { name: IconName; size?: number; strokeWidth?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...rest}
    >
      <path d={P[name]} />
    </svg>
  );
}
