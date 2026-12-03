"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ScanLine } from "lucide-react";
import { api, ApiError } from "@/lib/browser";
import { demoRecord, demoState, demoStudentQr, demoProfiles } from "@/lib/demo";
import {
  formatTime,
  type GateScanResult,
  type Profile,
  type Settings,
} from "@/lib/domain";
import Scanner from "./scanner";

type ScanRequest = { code: string; request_id: string };
type GateSettings = Pick<Settings, "school_name" | "timezone" | "configured">;
const labels = {
  in: "Time In recorded",
  out: "Time Out recorded",
  already_in: "Time In already recorded",
  complete: "Attendance complete for today",
};

export default function GateStation({ demo }: { demo: boolean }) {
  const [settings, setSettings] = useState<GateSettings | null>(null);
  const [startupError, setStartupError] = useState("");
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<GateScanResult | null>(null);
  const [error, setError] = useState("");
  const [camera, setCamera] = useState(!demo);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [retry, setRetry] = useState<ScanRequest | null>(null);
  const [sound, setSound] = useState(true);
  const audio = useRef<AudioContext | null>(null);
  const audioReady = useRef<Promise<void> | undefined>(undefined);
  const muted = useRef(false);
  const [demoStudents, setDemoStudents] = useState<Profile[]>([]);
  const [demoStudentId, setDemoStudentId] = useState(demoProfiles.student.id);

  useEffect(() => {
    return () => {
      if (audio.current) void audio.current.close().catch(() => {});
    };
  }, []);

  function prepareSound() {
    if (muted.current || typeof AudioContext === "undefined") return;
    try {
      audio.current ??= new AudioContext();
      audioReady.current = audio.current.resume().catch(() => {});
    } catch {
      // Audio is optional feedback. The visual confirmation is always available.
    }
  }

  function playConfirmation(status: GateScanResult["status"]) {
    const context = audio.current;
    if (muted.current || context?.state !== "running") return;
    try {
      const start = context.currentTime;
      const tone = context.createOscillator();
      const volume = context.createGain();
      tone.type = "sine";
      tone.frequency.setValueAtTime(status === "out" ? 720 : 880, start);
      volume.gain.setValueAtTime(0.001, start);
      volume.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.17);
      tone.connect(volume).connect(context.destination);
      tone.onended = () => {
        tone.disconnect();
        volume.disconnect();
      };
      tone.start(start);
      tone.stop(start + 0.18);
    } catch {
      // A browser audio failure must not turn a confirmed scan into a retry.
    }
  }

  useEffect(() => {
    if (!demo) return;
    function refreshDemoStudents() {
      const state = demoState();
      setDemoStudents(
        state.students.filter(
          (student) => student.active && state.credentials[student.id],
        ),
      );
    }
    refreshDemoStudents();
    window.addEventListener("storage", refreshDemoStudents);
    return () => window.removeEventListener("storage", refreshDemoStudents);
  }, [demo]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const value = demo
          ? demoState().settings
          : await api<GateSettings>(
              "gate",
              undefined,
              AbortSignal.timeout(10000),
            );
        if (!value.configured)
          throw new Error(
            "Ask an administrator to configure school hours first.",
          );
        if (!cancelled) setSettings(value);
      } catch (err) {
        if (!cancelled) setStartupError((err as Error).message);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [demo, reload]);

  useEffect(() => {
    if (!result) return;
    const expiry = setTimeout(() => setResult(null), 5000);
    return () => clearTimeout(expiry);
  }, [result]);

  async function submit(request: ScanRequest) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setResult(null);
    setError("");
    try {
      const response = demo
        ? demoRecord(request.code, request.request_id)
        : await api<GateScanResult>(
            "gate/scan",
            request,
            AbortSignal.timeout(10000),
          );
      setResult(response);
      setRetry(null);
      if (audio.current?.state === "running") playConfirmation(response.status);
      else
        void audioReady.current?.then(() => playConfirmation(response.status));
    } catch (err) {
      if (
        demo ||
        (err instanceof ApiError &&
          err.status < 500 &&
          err.status !== 408 &&
          err.status !== 429)
      ) {
        setError((err as Error).message);
        setRetry(null);
      } else {
        setError(
          "The server did not confirm this scan. Retry to check whether it was saved.",
        );
        setRetry(request);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function scan(code: string) {
    if (settings && !retry)
      void submit({ code, request_id: crypto.randomUUID() });
  }

  function simulate() {
    prepareSound();
    try {
      const { code } = demoStudentQr(demoStudentId);
      if (code) scan(code);
      else setError("Issue a QR for this student in the demo directory first.");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main className="gate-layout">
      <section className="gate-instructions">
        <span className="eyebrow">{settings?.school_name ?? "Main gate"}</span>
        <h1>Show your student QR</h1>
        <p>
          Hold the QR code on your phone up to the camera. Check the result on
          this screen.
        </p>
        <div className="gate-scan-rules">
          <div>
            <strong>First scan</strong>
            <span>Records Time In</span>
          </div>
          <div>
            <strong>Next scan</strong>
            <span>Records Time Out after at least 60 seconds</span>
          </div>
        </div>
        <p>Forgot your QR or need to leave sooner? Ask the school office.</p>
      </section>
      <section className="gate-qr-panel" aria-label="Gate scanner">
        <h2>
          <ScanLine size={22} /> Gate camera
        </h2>
        {!settings && !startupError && (
          <p role="status">Connecting to the school workspace…</p>
        )}
        {startupError && (
          <>
            <p className="error-text" role="alert">
              {startupError}
            </p>
            <button
              className="button secondary"
              onClick={() => {
                setStartupError("");
                setReload((n) => n + 1);
              }}
            >
              Reconnect
            </button>
          </>
        )}
        {settings && camera && (
          <Scanner
            onScan={scan}
            enabled={!busy && !retry}
            onStart={prepareSound}
          />
        )}
        {settings && (
          <button
            type="button"
            className="text-button gate-sound"
            aria-pressed={sound}
            onClick={() => {
              muted.current = sound;
              setSound(!sound);
              if (sound === false) prepareSound();
            }}
          >
            Scan sound: {sound ? "On" : "Off"}
          </button>
        )}
        {settings && demo && (
          <div className="gate-demo-actions">
            <label className="demo-scan-student">
              Sample student
              <select
                value={demoStudentId}
                onChange={(event) => setDemoStudentId(event.target.value)}
                disabled={busy || !!retry}
              >
                {demoStudents.map((student) => (
                  <option key={student.id} value={student.id}>
                    {student.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button primary"
              disabled={
                busy ||
                !!retry ||
                !demoStudents.some((student) => student.id === demoStudentId)
              }
              onClick={simulate}
            >
              Present sample student QR
            </button>
            {!camera && (
              <button
                className="button secondary"
                onClick={() => setCamera(true)}
              >
                Use a camera
              </button>
            )}
          </div>
        )}
        {busy && <p role="status">Checking attendance…</p>}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {retry && (
          <button
            className="button primary"
            disabled={busy}
            onClick={() => {
              prepareSound();
              void submit(retry);
            }}
          >
            Retry last scan
          </button>
        )}
        {result && settings && (
          <div
            className={`confirmation gate-result ${result.status === "in" || result.status === "out" ? "scan-success" : ""}`}
            role="status"
          >
            <CheckCircle2 size={32} />
            <strong>{labels[result.status]}</strong>
            <span>
              {result.masked_name} ·{" "}
              {formatTime(result.recorded_at, settings.timezone)}
            </span>
            <span className="gate-result-lrn">
              {result.lrn_display
                ? `LRN ${result.lrn_display}`
                : "No LRN on file"}
            </span>
          </div>
        )}
      </section>
    </main>
  );
}
