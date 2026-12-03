"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cancelMotion, playMotion } from "@/lib/motion";

/** Retain a small feedback panel through its exit, without delaying its data. */
export function useMotionPresence(visible: boolean, replayKey?: string) {
  const [retained, setRetained] = useState(visible);
  const element = useRef<HTMLDivElement>(null);
  const lastElement = useRef<HTMLDivElement | null>(null);
  const sequence = useRef(0);
  const mounted = visible || retained;
  useLayoutEffect(() => {
    const current = ++sequence.current;
    const node = element.current;
    if (!mounted) {
      if (lastElement.current) cancelMotion(lastElement.current);
      lastElement.current = null;
      return;
    }
    if (!node) return;
    lastElement.current = node;
    if (visible) {
      setRetained(true);
      playMotion(node, "enter", "--motion-feedback");
    } else {
      const exit = playMotion(node, "exit", "--motion-exit");
      if (exit)
        void exit.finished.then(
          () => {
            if (sequence.current === current) setRetained(false);
          },
          () => {},
        );
      else setRetained(false);
    }
    // Retaining an entering panel must not restart its own entrance animation.
  }, [visible, replayKey]);
  useLayoutEffect(() => {
    if (!mounted && lastElement.current) {
      cancelMotion(lastElement.current);
      lastElement.current = null;
    }
  }, [mounted]);
  useLayoutEffect(
    () => () => {
      sequence.current++;
      if (lastElement.current) cancelMotion(lastElement.current);
    },
    [],
  );
  return { mounted, ref: element };
}
