"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CameraDevice, Html5Qrcode } from "html5-qrcode";

const quietPeriodMs = 2000;

export default function Scanner({
  onScan,
  enabled,
  onStart,
}: {
  onScan: (code: string) => void;
  enabled: boolean;
  onStart?: () => void;
}) {
  const id = useId().replaceAll(":", "");
  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [camera, setCamera] = useState("");
  const [error, setError] = useState("");
  const [opening, setOpening] = useState(false);
  const callback = useRef(onScan);
  const allowed = useRef(enabled);
  const lastRead = useRef<{ code: string; at: number } | null>(null);
  const cameraWork = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    callback.current = onScan;
    allowed.current = enabled;
  }, [onScan, enabled]);

  async function connect() {
    onStart?.();
    setOpening(true);
    setError("");
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const devices = await Html5Qrcode.getCameras();
      if (!devices.length) throw new Error("Connect a camera to this device.");
      setCameras(devices);
      if (devices.length === 1) setCamera(devices[0].id);
    } catch {
      setError(
        "Could not find a camera. Connect one and allow camera access in this browser.",
      );
    } finally {
      setOpening(false);
    }
  }

  useEffect(() => {
    if (!camera) return;
    let cancelled = false;
    let scanner: Html5Qrcode | undefined;
    let started = false;
    const ready = cameraWork.current
      .then(async () => {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        scanner = new Html5Qrcode(id, { verbose: false });
        await scanner.start(
          camera,
          {
            fps: 8,
            qrbox: (width, height) => {
              const size = Math.floor(Math.min(width, height) * 0.65);
              return { width: size, height: size };
            },
          },
          (code) => {
            if (cancelled) return;
            const at = performance.now();
            const prior = lastRead.current;
            if (prior?.code === code && at - prior.at < quietPeriodMs) {
              prior.at = at;
              return;
            }
            if (!allowed.current) return;
            lastRead.current = { code, at };
            callback.current(code);
          },
          () => {},
        );
        started = true;
      })
      .catch(() => {
        if (cancelled) return;
        setError(
          "Could not start this camera. Check the connection and try again.",
        );
        setCamera("");
      });
    return () => {
      cancelled = true;
      cameraWork.current = ready.then(async () => {
        if (!scanner) return;
        if (started) await scanner.stop().catch(() => {});
        try {
          scanner.clear();
        } catch {
          /* The preview may already be unmounted. */
        }
      });
    };
  }, [camera, id]);

  return (
    <div className="gate-scanner">
      {cameras.length > 1 && (
        <label>
          Gate camera
          <select
            value={camera}
            onChange={(e) => {
              setError("");
              setCamera(e.target.value);
            }}
            disabled={!enabled}
          >
            <option value="">Choose a camera</option>
            {cameras.map((device, index) => (
              <option key={device.id} value={device.id}>
                {device.label || `Camera ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
      )}
      <div id={id} className={camera ? "camera-preview" : undefined} />
      {!camera && (
        <button
          className="button primary"
          onClick={() => void connect()}
          disabled={opening || !enabled}
        >
          {opening
            ? "Looking for cameras…"
            : cameras.length
              ? "Find cameras again"
              : "Start camera"}
        </button>
      )}
      {camera && (
        <button className="text-button" onClick={() => setCamera("")}>
          Stop camera
        </button>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
