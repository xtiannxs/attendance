"use client";

import { useLayoutEffect, type ReactNode } from "react";
import Link from "next/link";

let origin = { id: "header-sign-in", scroll: 0 };
let restore = false;

export function returnToAttendanceHome() {
  restore = true;
}

export function RestoreLandingFocus() {
  useLayoutEffect(() => {
    if (!restore) return;
    restore = false;
    window.scrollTo({ top: origin.scroll, behavior: "instant" });
    document.getElementById(origin.id)?.focus({ preventScroll: true });
  }, []);
  return null;
}

export default function PublicSignInLink({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <Link
      id={id}
      className="button primary public-button"
      href="/login"
      onClick={(event) => {
        if (
          !event.defaultPrevented &&
          event.button === 0 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey &&
          !event.altKey
        )
          origin = { id, scroll: window.scrollY };
      }}
    >
      {children}
    </Link>
  );
}
