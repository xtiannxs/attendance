"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cancelMotion, playMotion, playBackdrop } from "@/lib/motion";
import { lockPageScroll } from "@/lib/scroll-lock";

export default function Dialog({
  children,
  label,
  labelledBy,
  className = "",
  busy = false,
  onClose,
}: {
  children: ReactNode;
  label?: string;
  labelledBy?: string;
  className?: string;
  busy?: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const closeCallback = useRef(onClose);
  const [leaving, setLeaving] = useState(false);
  useLayoutEffect(() => {
    closeCallback.current = onClose;
  }, [onClose]);
  const dismiss = () => {
    const element = dialog.current;
    if (!element || busy || closing.current) return;
    closing.current = true;
    setLeaving(true);
    const exit = playMotion(element, "exit", "--motion-exit");
    playBackdrop(element, "exit");
    const finish = () => {
      if (element.isConnected && closing.current) closeCallback.current();
    };
    if (exit) void exit.finished.then(finish, () => {});
    else finish();
  };
  // User dismissals use the exit transition. Successful saves/navigation can
  // still replace this dialog immediately without delaying their data flow.
  useLayoutEffect(() => {
    const element = dialog.current!;
    const previousFocus = document.activeElement;
    const unlockScroll = lockPageScroll();
    element.showModal();
    playMotion(element, "enter", "--motion-panel");
    playBackdrop(element, "enter");
    return () => {
      cancelMotion(element);
      closing.current = false;
      element.close();
      unlockScroll();
      if (
        previousFocus instanceof HTMLElement &&
        previousFocus.isConnected &&
        previousFocus.getClientRects().length &&
        getComputedStyle(previousFocus).visibility !== "hidden"
      )
        previousFocus.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`modal app-dialog ${className}`}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-busy={busy}
      data-leaving={leaving || undefined}
      onClickCapture={(event) => {
        if (leaving) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if ((event.target as Element).closest("[data-dialog-close]")) {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        }
      }}
      onSubmitCapture={(event) => {
        if (leaving) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      {children}
    </dialog>
  );
}
