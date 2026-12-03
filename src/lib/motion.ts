type MotionKind = "enter" | "exit" | "update" | "page";
const running = new WeakMap<HTMLElement, Animation>();
const backdrops = new WeakMap<HTMLElement, Animation>();

export function cancelMotion(element: HTMLElement) {
  running.get(element)?.cancel();
  running.delete(element);
  backdrops.get(element)?.cancel();
  backdrops.delete(element);
}

export function playMotion(
  element: HTMLElement | null,
  kind: MotionKind = "enter",
  token = "--motion-default",
) {
  return animateMotion(element, kind, token);
}

export function playBackdrop(element: HTMLElement, kind: "enter" | "exit") {
  return animateMotion(
    element,
    kind,
    kind === "enter" ? "--motion-panel" : "--motion-exit",
    true,
  );
}

function animateMotion(
  element: HTMLElement | null,
  kind: MotionKind,
  token: string,
  backdrop = false,
) {
  if (!element) return;
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const style = getComputedStyle(element, backdrop ? "::backdrop" : null);
  const channel = backdrop ? backdrops : running;
  const previous = channel.get(element);
  const stationary = backdrop || kind === "update";
  const start =
    previous || kind === "exit"
      ? {
          opacity: style.opacity,
          ...(!stationary && { transform: style.transform }),
        }
      : {
          opacity: kind === "update" || kind === "page" ? "0.96" : "0",
          ...(!stationary && {
            transform: `translateY(${kind === "page" ? 6 : 8}px)`,
          }),
        };
  previous?.cancel();
  channel.delete(element);
  if (preference.matches || typeof element.animate !== "function") return;
  const value = style.getPropertyValue(token).trim();
  const parsed = parseFloat(value) * (value.endsWith("ms") ? 1 : 1000);
  const duration = Number.isFinite(parsed) ? Math.max(0, parsed) : 220;
  if (!duration) return;
  let animation: Animation;
  try {
    animation = element.animate(
      [
        start,
        kind === "exit"
          ? {
              opacity: "0",
              ...(!stationary && { transform: "translateY(8px)" }),
            }
          : {
              opacity: "1",
              ...(!stationary && { transform: "translateY(0)" }),
            },
      ],
      {
        duration,
        easing:
          style.getPropertyValue("--motion-ease").trim() ||
          "cubic-bezier(0.2, 0.8, 0.2, 1)",
        fill: "both",
        ...(backdrop && { pseudoElement: "::backdrop" }),
      },
    );
  } catch {
    return;
  }
  channel.set(element, animation);
  const reduce = () => {
    if (preference.matches) animation.finish();
  };
  preference.addEventListener("change", reduce);
  const settled = () => {
    preference.removeEventListener("change", reduce);
    if (channel.get(element) === animation) {
      if (kind !== "exit") {
        animation.cancel();
        channel.delete(element);
      }
    }
  };
  void animation.finished.then(settled, settled);
  return animation;
}
