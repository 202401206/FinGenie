import React from "react";

const PATHS = {
  sparkle:
    "m12 2 2.3 6.7L21 11l-6.7 2.3L12 20l-2.3-6.7L3 11l6.7-2.3L12 2ZM20 16v5m-2.5-2.5h5",
  document:
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8m-8 4h6",
  flow: "M3 17h18M4 13l5-5 4 3 6-6m-4 0h4v4",
  inflow: "M7 6v11h11M7 17 18 6",
  outflow: "M7 17 18 6M7 6h11v11",
  wallet:
    "M20 10V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-4m-5-4h6v4h-6a2 2 0 0 1 0-4Z",
  check: "m5 12 4 4L19 6",
  diagonal: "M7 17 17 7M8 7h9v9",
  send: "M12 19V5m-6 6 6-6 6 6",
  down: "M12 5v14m-6-6 6 6 6-6",
  chevron: "m6 9 6 6 6-6",
  copy: "M8 8h11v12H8zM5 16H4V4h11v1",
  chat: "M4 4h16v12H9l-5 4V4Z",
  history: "M3 4h18v16H3zm6 0v16M5.5 8h1m-1 4h1",
  plus: "M12 5v14M5 12h14",
  edit: "m16 4 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z",
  close: "m6 6 12 12M18 6 6 18",
  trash: "M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5",
  retry:
    "M20 7v5h-5M4 17v-5h5m10.5 0a7.5 7.5 0 0 0-13-5m-2 5a7.5 7.5 0 0 0 13 5",
  info: "M12 11v5m0-8v.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
  sources: "M4 3h7v16H4zM13 5l5-1 3 15-5 1zM4 15h7",
};

export function AssistantIcon({ name, size = 20 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
