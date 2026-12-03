import test from "node:test";
import assert from "node:assert/strict";
import { cancelMotion, playMotion, playBackdrop } from "../src/lib/motion";

test("motion interruption, exits and reduced-motion behavior", async (t) => {
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const savedStyle = Object.getOwnPropertyDescriptor(
    globalThis,
    "getComputedStyle",
  );
  const listeners = new Set<() => void>();
  const preference = {
    matches: false,
    addEventListener: (_name: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_name: string, fn: () => void) =>
      listeners.delete(fn),
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { matchMedia: () => preference },
  });
  Object.defineProperty(globalThis, "getComputedStyle", {
    configurable: true,
    value: () => ({
      opacity: "0.55",
      transform: "matrix(1, 0, 0, 1, 0, 3)",
      getPropertyValue: (key: string) =>
        key === "--motion-panel"
          ? "280ms"
          : key === "--motion-ease"
            ? "cubic-bezier(0.2, 0.8, 0.2, 1)"
            : "0.2s",
    }),
  });
  function fixture() {
    const calls: {
      frames: Keyframe[];
      options: KeyframeAnimationOptions;
      cancelled: number;
      finish: () => void;
      animation: Animation;
    }[] = [];
    const element = {
      animate: (frames: Keyframe[], options: KeyframeAnimationOptions) => {
        let resolve!: () => void, reject!: (error: Error) => void;
        const finished = new Promise<void>((done, failed) => {
          resolve = done;
          reject = failed;
        });
        const call = {
          frames,
          options,
          cancelled: 0,
          finish: resolve,
          animation: undefined as unknown as Animation,
        };
        call.animation = {
          finished,
          finish: resolve,
          cancel: () => {
            call.cancelled++;
            reject(new Error("cancelled"));
          },
        } as unknown as Animation;
        calls.push(call);
        return call.animation;
      },
    } as unknown as HTMLElement;
    return { element, calls };
  }
  try {
    await t.test(
      "rapid updates start at the current visual frame and cancel only the previous animation",
      async () => {
        const { element, calls } = fixture();
        playMotion(element, "update");
        assert.equal(calls[0].frames[0].opacity, "0.96");
        assert.equal(calls[0].frames[0].transform, undefined);
        assert.equal(calls[0].options.duration, 200);
        playMotion(element, "update", "--motion-panel");
        assert.equal(calls[0].cancelled, 1);
        assert.equal(calls[1].frames[0].opacity, "0.55");
        assert.equal(calls[1].options.duration, 280);
        await Promise.resolve();
        assert.equal(calls[1].cancelled, 0);
        calls[1].finish();
        await Promise.resolve();
        assert.equal(calls[1].cancelled, 1);
        assert.equal(listeners.size, 0);
      },
    );
    await t.test(
      "page changes move gently while table updates never translate",
      async () => {
        const { element, calls } = fixture();
        playMotion(element, "page");
        assert.equal(calls[0].frames[0].transform, "translateY(6px)");
        calls[0].finish();
        await Promise.resolve();
        playMotion(element, "update", "--motion-feedback");
        assert.ok(
          calls[1].frames.every((frame) => frame.transform === undefined),
        );
        cancelMotion(element);
        await Promise.resolve();
      },
    );
    await t.test(
      "panel and backdrop have independent animations and are both cleaned up",
      async () => {
        const { element, calls } = fixture();
        playMotion(element, "enter", "--motion-panel");
        playBackdrop(element, "enter");
        assert.equal(calls[0].frames[0].opacity, "0");
        assert.equal(calls[0].cancelled, 0);
        assert.equal(calls[1].options.pseudoElement, "::backdrop");
        assert.ok(
          calls[1].frames.every((frame) => frame.transform === undefined),
        );
        playMotion(element, "exit", "--motion-exit");
        playBackdrop(element, "exit");
        assert.equal(calls[0].cancelled, 1);
        assert.equal(calls[1].cancelled, 1);
        await Promise.resolve();
        assert.equal(calls[2].cancelled, 0);
        assert.equal(calls[3].cancelled, 0);
        cancelMotion(element);
        await Promise.resolve();
        assert.equal(calls[2].cancelled, 1);
        assert.equal(calls[3].cancelled, 1);
        assert.equal(listeners.size, 0);
      },
    );
    await t.test(
      "a finished exit is cancelled before reopening so its hidden fill cannot reappear",
      async () => {
        const { element, calls } = fixture();
        playMotion(element, "exit");
        calls[0].finish();
        await Promise.resolve();
        assert.equal(calls[0].cancelled, 0);
        playMotion(element, "enter");
        assert.equal(calls[0].cancelled, 1);
        cancelMotion(element);
        await Promise.resolve();
        assert.equal(calls[1].cancelled, 1);
        assert.equal(listeners.size, 0);
      },
    );
    await t.test(
      "reduced motion skips playback and immediately finishes in-flight motion when the preference changes",
      async () => {
        const { element, calls } = fixture();
        preference.matches = true;
        assert.equal(playMotion(element), undefined);
        assert.equal(calls.length, 0);
        preference.matches = false;
        const animation = playMotion(element)!;
        preference.matches = true;
        for (const listener of listeners) listener();
        await animation.finished;
        await Promise.resolve();
        assert.equal(calls[0].cancelled, 1);
        assert.equal(listeners.size, 0);
        preference.matches = false;
      },
    );
    await t.test(
      "unsupported animation APIs and absent elements leave the interface usable",
      () => {
        assert.equal(playMotion(null), undefined);
        assert.equal(playMotion({} as HTMLElement), undefined);
        assert.equal(
          playBackdrop(
            {
              animate: () => {
                throw new Error("Unsupported pseudo-element animations");
              },
            } as unknown as HTMLElement,
            "enter",
          ),
          undefined,
        );
      },
    );
  } finally {
    if (savedWindow) Object.defineProperty(globalThis, "window", savedWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (savedStyle)
      Object.defineProperty(globalThis, "getComputedStyle", savedStyle);
    else Reflect.deleteProperty(globalThis, "getComputedStyle");
  }
});
