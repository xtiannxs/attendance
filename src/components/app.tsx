"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { playMotion } from "@/lib/motion";
import { lockPageScroll } from "@/lib/scroll-lock";
import { useMotionPresence } from "./use-motion-presence";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Download,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Monitor,
  Plus,
  MoreHorizontal,
  QrCode,
  ScanLine,
  Search,
  Settings as SettingsIcon,
  Upload,
  Users,
  X,
  Menu,
  RefreshCw,
  LoaderCircle,
} from "lucide-react";
import Papa from "papaparse";
import { api, ApiError, configured, supabase } from "@/lib/browser";
import {
  attendanceStatus,
  appName,
  csv,
  defaults,
  formatTime,
  isSchoolDay,
  schoolDate,
  sortStudents,
  sortAttendanceRows,
  type AttendanceOrder,
  type Attendance,
  type Profile,
  type Role,
  type Settings,
  type Snapshot,
} from "@/lib/domain";
import {
  demoProfiles,
  demoSnapshot,
  demoState,
  saveDemo,
  saveDemoStudent,
} from "@/lib/demo";
import GateStation from "./gate-station";
import StudentQrCard from "./student-qr-card";
import SignIn from "./sign-in";
import CorrectionHistory from "./correction-history";
import { SchoolLogo } from "./school-logo";
import StudentForm from "./student-form";
import {
  normalizeStudentInput,
  studentCsvColumns,
  studentTemporaryPassword,
} from "@/lib/student-input";
import GateAccessDialog from "./gate-access-dialog";
import Dialog from "./dialog";
import ResetPasswordDialog from "./reset-password-dialog";
import AdminNameDialog from "./admin-name-dialog";
type View =
  | "dashboard"
  | "students"
  | "reports"
  | "settings"
  | "student"
  | "gate"
  | "audit";
type Notice = { text: string; error?: boolean };
function download(name: string, content: string) {
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function initials(name: string) {
  return name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();
}
function Badge({ children }: { children: React.ReactNode }) {
  const str = String(children);
  return (
    <span
      className={`badge ${str === "Late" ? "amber" : str === "Completed" ? "slate" : str === "On campus" ? "green" : "neutral"}`}
    >
      <i />
      {children}
    </span>
  );
}
export default function App({
  initialView = "dashboard",
}: {
  initialView?: View;
}) {
  const [view, setView] = useState<View>(initialView),
    [profile, setProfile] = useState<Profile | null>(null),
    [data, setData] = useState<(Snapshot & { loadedDate: string }) | null>(
      null,
    ),
    [demo, setDemo] = useState(false),
    [ready, setReady] = useState(!configured),
    [sessionError, setSessionError] = useState<string>(),
    [busy, setBusy] = useState(false),
    [exporting, setExporting] = useState(false),
    [signingOut, setSigningOut] = useState(false),
    [editingName, setEditingName] = useState(false),
    [notice, setNotice] = useState<Notice | null>(null),
    [date, setDate] = useState(""),
    [search, setSearch] = useState(""),
    [grade, setGrade] = useState(""),
    [section, setSection] = useState(""),
    [status, setStatus] = useState(""),
    [studentPage, setStudentPage] = useState(1),
    [studentOrder, setStudentOrder] = useState<"newest" | "az">("newest"),
    [attendanceOrder, setAttendanceOrder] =
      useState<AttendanceOrder>("first-arrival"),
    [menu, setMenu] = useState(false),
    [mobileNavigation, setMobileNavigation] = useState(false),
    [gatePrompt, setGatePrompt] = useState<"start" | "exit" | null>(null),
    [correction, setCorrection] = useState<Profile | null>(null),
    [showImport, setShowImport] = useState(false),
    [studentForm, setStudentForm] = useState<Profile | "new" | null>(null),
    [qrStudent, setQrStudent] = useState<Profile | null>(null),
    [resetStudent, setResetStudent] = useState<Profile | null>(null);
  const [newCredentials, setNewCredentials] = useState<{
    username: string;
    student_id: string;
    temporary_password: string;
  }>();
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logoutInFlight = useRef(false);
  const sidebar = useRef<HTMLElement>(null);
  const mainShell = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const contentMotion = useRef<HTMLElement>(null);
  const tableMotion = useRef<HTMLDivElement | HTMLElement>(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 900px)");
    const changed = () => setMobileNavigation(media.matches);
    changed();
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, []);
  useEffect(() => {
    if (!menu) return;
    const panel = sidebar.current,
      main = mainShell.current;
    const mobile = window.matchMedia("(max-width: 900px)");
    if (!panel || !main || !mobile.matches) {
      setMenu(false);
      return;
    }
    const unlockScroll = lockPageScroll();
    main.inert = true;
    const controls = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], [tabindex="0"]',
        ),
      );
    controls()[0]?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenu(false);
      }
      if (event.key !== "Tab") return;
      const items = controls(),
        first = items[0],
        last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    const resized = () => {
      if (!mobile.matches) setMenu(false);
    };
    panel.addEventListener("keydown", handleKey);
    mobile.addEventListener("change", resized);
    return () => {
      main.inert = false;
      unlockScroll();
      panel.removeEventListener("keydown", handleKey);
      mobile.removeEventListener("change", resized);
      menuButton.current?.focus({ preventScroll: true });
    };
  }, [menu]);
  const notify = useCallback((text: string, error = false) => {
    setNotice({ text, error });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 8000);
  }, []);
  useEffect(() => {
    if (!configured) return;
    async function restoreSession() {
      try {
        const { data, error } = await supabase!.auth.getSession();
        if (error) throw error;
        if (data.session) {
          const p = await api<Profile>("me");
          setProfile(p);
          setView(
            p.gate_locked
              ? "gate"
              : p.role === "student"
                ? "student"
                : p.role === "gate"
                  ? "gate"
                  : initialView,
          );
        }
      } catch {
        setSessionError(
          "We couldn’t reopen your session. Sign in again or contact the school office for help.",
        );
      } finally {
        setReady(true);
      }
    }
    void restoreSession();
  }, [initialView]);
  const loadScope = `${demo}:${profile?.id ?? ""}:${date}:${!!profile?.gate_locked}`;
  const currentScope = useRef(loadScope);
  currentScope.current = loadScope;
  const loadSequence = useRef(0);
  const load = useCallback(async () => {
    if (
      !profile ||
      logoutInFlight.current ||
      profile.role === "gate" ||
      profile.gate_locked ||
      profile.must_change_password
    )
      return;
    if (currentScope.current !== loadScope) return;
    const sequence = ++loadSequence.current;
    try {
      const snapshot = demo
        ? demoSnapshot(profile.role)
        : await api<Snapshot>(`snapshot${date ? "?date=" + date : ""}`);
      if (
        logoutInFlight.current ||
        currentScope.current !== loadScope ||
        sequence !== loadSequence.current
      )
        return;
      setData({
        ...snapshot,
        loadedDate: date || schoolDate(new Date(), snapshot.settings.timezone),
      });
      setProfile(snapshot.profile);
    } catch (e) {
      if (
        currentScope.current === loadScope &&
        sequence === loadSequence.current
      )
        notify((e as Error).message, true);
    }
  }, [
    demo,
    profile?.id,
    profile?.role,
    profile?.must_change_password,
    profile?.gate_locked,
    date,
    loadScope,
    notify,
  ]);
  useEffect(() => {
    if (profile && !profile.must_change_password) void load();
  }, [profile?.id, profile?.must_change_password, load]);
  useEffect(() => {
    if (!profile || view === "gate") return;
    const timer = setInterval(() => void load(), 15000);
    const refresh = () => void load();
    window.addEventListener("storage", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", refresh);
    };
  }, [profile?.id, view, load]);
  const navigate = (next: View) => {
    if (next === "gate" && profile?.role === "admin" && !profile.gate_locked) {
      setGatePrompt("start");
      setMenu(false);
      return;
    }
    window.scrollTo(0, 0);
    setView(next);
    setSearch("");
    setGrade("");
    setSection("");
    setStatus("");
    setMenu(false);
  };
  const startDemo = (role: Role) => {
    window.scrollTo(0, 0);
    setData(null);
    setMenu(false);
    setDemo(true);
    setProfile(demoProfiles[role]);
    setView(
      role === "student" ? "student" : role === "gate" ? "gate" : "dashboard",
    );
    setDate("");
    setSearch("");
    setGrade("");
    setSection("");
    setStatus("");
  };
  const logout = async () => {
    if (logoutInFlight.current) return;
    logoutInFlight.current = true;
    setSigningOut(true);
    loadSequence.current++;
    try {
      if (!demo) {
        const result = await supabase?.auth.signOut();
        if (result?.error) throw result.error;
      }
      setMenu(false);
      setProfile(null);
      setData(null);
      setDemo(false);
      setEditingName(false);
      setNotice(null);
      setSessionError(undefined);
    } catch {
      notify("Could not sign out. Check your connection and try again.", true);
    } finally {
      logoutInFlight.current = false;
      setSigningOut(false);
    }
  };
  const s = data?.settings ?? defaults,
    today = schoolDate(new Date(), s.timezone),
    selected = date || today,
    currentSchoolDay = new Date(`${today}T12:00:00Z`);
  const reportReady = !!data && (demo || data.loadedDate === selected);
  const daily = (data?.attendance ?? []).filter(
    (a) => a.school_date === selected,
  );
  const students = (data?.students ?? []).filter(
    (p) =>
      view === "students" ||
      p.active ||
      daily.some((a) => a.student_id === p.id),
  );
  const filteredRows = (
    view === "students" ? sortStudents(students, studentOrder) : students
  )
    .map((p) => ({ p, a: daily.find((a) => a.student_id === p.id) }))
    .filter(
      ({ p, a }) =>
        (!search ||
          `${p.name} ${p.student_id ?? ""} ${p.lrn ?? ""}`
            .toLowerCase()
            .includes(search.toLowerCase())) &&
        (!grade || p.grade === grade) &&
        (!section || p.section === section) &&
        (!status ||
          (status === "Missing Time Out"
            ? !!a && !a.time_out && selected < today
            : attendanceStatus(a, selected, s) === status)),
    );
  const rows =
    view === "students"
      ? filteredRows
      : sortAttendanceRows(filteredRows, attendanceOrder);
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(studentPage, pageCount);
  const pageStart = (currentPage - 1) * pageSize;
  const visibleRows = rows.slice(pageStart, pageStart + pageSize);
  const tableInteraction = JSON.stringify([
    grade,
    section,
    status,
    date,
    studentOrder,
    attendanceOrder,
    currentPage,
  ]);
  const previousMotion = useRef({ view, tableInteraction, search });
  useLayoutEffect(() => {
    const previous = previousMotion.current;
    if (previous.view !== view) playMotion(contentMotion.current, "page");
    else if (
      previous.tableInteraction !== tableInteraction &&
      previous.search === search
    )
      playMotion(tableMotion.current, "update", "--motion-feedback");
    previousMotion.current = { view, tableInteraction, search };
  }, [view, tableInteraction, search]);
  useEffect(() => {
    setStudentPage(1);
  }, [
    view,
    search,
    grade,
    section,
    status,
    date,
    profile?.id,
    studentOrder,
    attendanceOrder,
  ]);
  useEffect(() => {
    setStudentPage((page) => Math.min(page, pageCount));
  }, [pageCount]);
  const exportReport = async () => {
    if (exporting || !reportReady) return;
    setExporting(true);
    try {
      const { attendanceReportBytes } = await import("@/lib/attendance-report");
      const bytes = await attendanceReportBytes(rows, selected, today, s);
      const url = URL.createObjectURL(
        new Blob([bytes], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `attendance-${selected}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify("Excel attendance report downloaded.");
    } catch {
      notify("The report could not be exported. Please try again.", true);
    } finally {
      setExporting(false);
    }
  };
  const gateDialog = gatePrompt && profile && (
    <GateAccessDialog
      exiting={gatePrompt === "exit"}
      onClose={() => setGatePrompt(null)}
      onConfirm={async (password) => {
        if (gatePrompt === "start") {
          await api("gate/lock", {});
          loadSequence.current++;
          setData(null);
          setProfile({ ...profile, gate_locked: true });
          setView("gate");
        } else {
          await api("gate/unlock", { password });
          const unlocked = await api<Profile>("me");
          setProfile(unlocked);
          setView("dashboard");
        }
        setGatePrompt(null);
      }}
    />
  );
  if (!ready || !profile)
    return (
      <SignIn
        configured={configured}
        checkingSession={!ready}
        sessionError={sessionError}
        onLogin={async (identifier, password) => {
          const auth = supabase!.auth;
          const r = identifier.includes("@")
            ? await auth.signInWithPassword({
                email: identifier.toLowerCase(),
                password,
              })
            : await auth.setSession(
                await api<{ access_token: string; refresh_token: string }>(
                  "student-sign-in",
                  { name: identifier, password },
                  AbortSignal.timeout(15000),
                ),
              );
          if (r.error) throw r.error;
          let p: Profile;
          try {
            p = await api<Profile>("me", undefined, AbortSignal.timeout(15000));
          } catch (error) {
            await auth.signOut({ scope: "local" });
            throw error;
          }
          setSessionError(undefined);
          setProfile(p);
          setView(
            p.gate_locked
              ? "gate"
              : p.role === "student"
                ? "student"
                : p.role === "gate"
                  ? "gate"
                  : "dashboard",
          );
        }}
      />
    );
  if (profile.must_change_password)
    return (
      <>
        <PasswordChange
          signingOut={signingOut}
          onSubmit={async (password) => {
            try {
              await api("password", { password });
              const p = await api<Profile>("me");
              setProfile(p);
              notify(`Password updated. Welcome to ${appName}.`);
            } catch (error) {
              if (error instanceof ApiError && error.status === 401) {
                await logout();
                setSessionError(
                  "Your session ended. Sign in again. If you already saved a new password, use it.",
                );
                return;
              }
              throw error;
            }
          }}
          onLogout={logout}
        />
        <Toast notice={notice} onClose={() => setNotice(null)} />
      </>
    );
  if (view === "gate") {
    const canScan =
      profile.role === "gate" ||
      (profile.role === "admin" && profile.gate_locked);
    return (
      <div className="gate-page">
        <header className="gate-header">
          <Brand />
          <button
            className="icon-button"
            disabled={signingOut}
            aria-label={
              profile.role === "admin" ? "Exit scanning mode" : "Sign out"
            }
            onClick={() =>
              profile.role === "admin"
                ? profile.gate_locked
                  ? setGatePrompt("exit")
                  : navigate("dashboard")
                : void logout()
            }
          >
            <LogOut size={16} />
          </button>
        </header>
        {demo && (
          <div className="demo-banner">
            Demo attendance uses sample records in this browser.
          </div>
        )}
        {profile.role === "admin" && !profile.gate_locked ? (
          <main className="gate-setup attendance-card">
            <h1>Start scanning?</h1>
            <button
              className="button primary"
              onClick={() => setGatePrompt("start")}
            >
              Start scanning
            </button>
          </main>
        ) : canScan ? (
          <GateStation demo={demo} />
        ) : (
          <main className="gate-setup attendance-card">
            <h1>Set up the gate camera</h1>
            <p>
              On the gate device, open this page and sign in with the school’s
              dedicated gate account.
            </p>
            <p>
              Use the school’s HTTPS address and connect a camera to the device.
            </p>
            <button className="button secondary" onClick={() => void logout()}>
              Sign out to switch accounts
            </button>
          </main>
        )}
        {gateDialog}
        <Toast notice={notice} onClose={() => setNotice(null)} />
      </div>
    );
  }
  const admin = profile.role === "admin",
    staff = profile.role === "staff" || admin;
  return (
    <div className="app-shell">
      <aside
        ref={sidebar}
        id="school-navigation"
        className={`sidebar ${menu ? "open" : ""}`}
        aria-label="School navigation"
        inert={mobileNavigation && !menu}
        aria-hidden={mobileNavigation && !menu ? true : undefined}
      >
        <button
          className="icon-button drawer-close"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        >
          <X size={20} />
        </button>
        <Brand />
        <div className="school-switch">
          <div>
            <strong>{s.school_name}</strong>
            <span>Attendance workspace</span>
          </div>
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav>
          {staff ? (
            <>
              <Nav
                icon={LayoutDashboard}
                label="Overview"
                active={view === "dashboard"}
                onClick={() => navigate("dashboard")}
              />
              <Nav
                icon={Users}
                label="Students"
                active={view === "students"}
                onClick={() => navigate("students")}
              />
              <Nav
                icon={FileText}
                label="Attendance reports"
                active={view === "reports"}
                onClick={() => navigate("reports")}
              />
              <Nav
                icon={Clock3}
                label="Correction history"
                active={view === "audit"}
                onClick={() => navigate("audit")}
              />
              {admin && (
                <>
                  <span className="nav-label separated">MANAGEMENT</span>
                  <Nav
                    icon={Monitor}
                    label="Gate station"
                    active={false}
                    onClick={() => navigate("gate")}
                  />
                  <Nav
                    icon={SettingsIcon}
                    label="School settings"
                    active={view === "settings"}
                    onClick={() => navigate("settings")}
                  />
                </>
              )}
            </>
          ) : (
            <Nav
              icon={ScanLine}
              label="My QR & attendance"
              active
              onClick={() => navigate("student")}
            />
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="account">
            {admin && !demo ? (
              <button
                type="button"
                className="account-name"
                onClick={() => setEditingName(true)}
                disabled={signingOut}
                title={profile.name}
                aria-label={`Edit administrator name: ${profile.name}`}
              >
                <span className="avatar" aria-hidden="true">
                  {initials(profile.name)}
                </span>
                <span className="account-copy">
                  <strong>{profile.name}</strong>
                  <small>Administrator</small>
                </span>
              </button>
            ) : (
              <div className="account-name" title={profile.name}>
                <span className="avatar" aria-hidden="true">
                  {initials(profile.name)}
                </span>
                <span className="account-copy">
                  <strong>{profile.name}</strong>
                  <small>
                    {profile.role === "admin"
                      ? "Administrator"
                      : profile.role === "student"
                        ? "Student"
                        : "Staff member"}
                  </small>
                </span>
              </div>
            )}
            <button
              type="button"
              className="icon-button account-sign-out"
              onClick={() => void logout()}
              disabled={signingOut}
              aria-label={signingOut ? "Signing out" : "Sign out"}
              title={signingOut ? "Signing out…" : "Sign out"}
              aria-busy={signingOut}
            >
              {signingOut ? (
                <LoaderCircle
                  size={18}
                  className="account-sign-out-spinner"
                  aria-hidden="true"
                />
              ) : (
                <LogOut size={18} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </aside>
      <div
        className="menu-scrim"
        data-open={menu}
        aria-hidden="true"
        onClick={() => setMenu(false)}
      />
      <div className="main-shell" ref={mainShell}>
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            ref={menuButton}
            onClick={() => setMenu(!menu)}
            aria-label="Toggle menu"
            aria-controls="school-navigation"
            aria-expanded={menu}
          >
            <Menu />
          </button>
          <div className="breadcrumb">
            Workspace <ChevronRight size={14} />
            <strong>
              {
                (
                  {
                    dashboard: "Overview",
                    students: "Students",
                    reports: "Attendance reports",
                    settings: "School settings",
                    student: "My QR & attendance",
                    gate: "Gate station",
                    audit: "Correction history",
                  } as const
                )[view]
              }
            </strong>
          </div>
        </header>
        {demo && (
          <div className="demo-banner">
            You’re exploring a demo. Sample records stay in this browser.{" "}
            <button onClick={() => startDemo(staff ? "student" : "admin")}>
              Switch to {staff ? "student" : "admin"} view{" "}
              <ArrowRight size={13} />
            </button>
          </div>
        )}
        <main className="content" ref={contentMotion}>
          {staff && view !== "settings" && view !== "audit" && (
            <>
              <div className="page-heading">
                <div>
                  <span className="eyebrow">A CLEARER SCHOOL DAY</span>
                  <h1>
                    {view === "dashboard"
                      ? "Attendance overview"
                      : view === "students"
                        ? "Your students"
                        : "Attendance reports"}
                  </h1>
                  <p>
                    {view === "dashboard"
                      ? "A little clarity for every arrival and goodbye."
                      : view === "students"
                        ? "Manage student records and attendance QR codes."
                        : "Find the details behind each school day."}
                  </p>
                </div>
                <div className="heading-actions">
                  {view === "students" && admin ? (
                    <div className="student-directory-actions">
                      <button
                        className="button secondary"
                        onClick={() => setShowImport(true)}
                      >
                        <Upload size={16} /> Import CSV
                      </button>
                      <button
                        className="button primary"
                        onClick={() => setStudentForm("new")}
                      >
                        <Plus size={16} /> Add student
                      </button>
                    </div>
                  ) : (
                    <button
                      className="button secondary"
                      onClick={exportReport}
                      disabled={exporting || !reportReady}
                      aria-busy={exporting}
                    >
                      <Download size={16} />
                      {exporting ? "Preparing report…" : "Export report"}
                    </button>
                  )}
                </div>
              </div>
              {!s.configured && (
                <div className="warning">
                  School hours and calendar must be configured before recording
                  attendance.{" "}
                  {admin && (
                    <button onClick={() => navigate("settings")}>
                      Open settings →
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {staff && view === "dashboard" && (
            <>
              <div className="overview-meta">
                <div className="date-picker">
                  <CalendarDays size={16} />
                  <input
                    aria-label="Attendance date"
                    type="date"
                    value={selected}
                    max={today}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </div>
                <span className="muted">
                  {isSchoolDay(selected, s)
                    ? "Scheduled school day"
                    : "No school scheduled"}
                  <span className="meta-dot">·</span>
                  {s.timezone}
                </span>
                <RefreshButton onRefresh={load} />
              </div>
              <div className="stat-grid">
                <Stat
                  title="Total students"
                  value={students.filter((p) => p.active).length}
                  detail="Active in your school"
                  icon={Users}
                  color="violet"
                />
                <Stat
                  title="On campus"
                  value={daily.filter((a) => !a.time_out).length}
                  detail="Time in · no time out recorded"
                  icon={ArrowDownLeft}
                  color="green"
                />
                <Stat
                  title="Late arrivals"
                  value={daily.filter((a) => a.late).length}
                  detail={`After ${s.start_time} + ${s.late_minutes} min`}
                  icon={Clock3}
                  color="amber"
                />
                <Stat
                  title="Checked out"
                  value={daily.filter((a) => a.time_out).length}
                  detail="Their school day is complete"
                  icon={ArrowUpRight}
                  color="blue"
                />
              </div>
              <div className="overview-panels">
                <section className="attendance-card">
                  <div className="section-head">
                    <div>
                      <h2>The day at a glance</h2>
                      <p className="muted">Every student, accounted for.</p>
                    </div>
                    <span className="chip">{daily.length} arrivals</span>
                  </div>
                  <div className="progress-track">
                    <span
                      className="progress-green"
                      style={{
                        width: `${(daily.filter((a) => !a.time_out && !a.late).length / Math.max(students.length, 1)) * 100}%`,
                      }}
                    />
                    <span
                      className="progress-amber"
                      style={{
                        width: `${(daily.filter((a) => !a.time_out && a.late).length / Math.max(students.length, 1)) * 100}%`,
                      }}
                    />
                    <span
                      className="progress-blue"
                      style={{
                        width: `${(daily.filter((a) => a.time_out).length / Math.max(students.length, 1)) * 100}%`,
                      }}
                    />
                  </div>
                  <div className="legend">
                    <span>
                      <i className="green-dot" />
                      On campus
                    </span>
                    <span>
                      <i className="amber-dot" />
                      Late, on campus
                    </span>
                    <span>
                      <i className="blue-dot" />
                      Checked out
                    </span>
                    <span>
                      <i />
                      No arrival
                    </span>
                  </div>
                </section>
                <section className="gate-callout">
                  <div className="gate-callout-icon">
                    <QrCode size={28} />
                  </div>
                  <div>
                    <h3>Welcome them in.</h3>
                    <p>
                      {admin
                        ? "Use the gate station to scan personal student QR codes."
                        : "Gate scanning is managed by your administrator."}
                    </p>
                    {admin && (
                      <button onClick={() => navigate("gate")}>
                        Open gate station <ArrowRight size={15} />
                      </button>
                    )}
                  </div>
                </section>
              </div>
            </>
          )}
          {staff && ["dashboard", "reports", "students"].includes(view) && (
            <section className="table-card">
              <div className="section-head">
                <div>
                  <h2>
                    {view === "students"
                      ? "Student directory"
                      : view === "reports"
                        ? "Daily attendance report"
                        : "Student attendance"}{" "}
                    <span className="count-pill">{rows.length}</span>
                  </h2>
                  <p className="muted">
                    {view === "students"
                      ? "School-issued accounts and student information."
                      : `Attendance for ${new Date(selected + "T12:00:00").toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" })}`}
                  </p>
                </div>
                {view === "dashboard" && (
                  <button
                    className="text-button"
                    onClick={() => navigate("reports")}
                  >
                    View reports <ArrowRight size={15} />
                  </button>
                )}
              </div>
              <div className="table-toolbar">
                <label className="search">
                  <Search size={17} />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, LRN, or student ID…"
                    aria-label="Search students"
                  />
                </label>
                <div className="table-filters">
                  {view === "students" && (
                    <div
                      className="student-sort"
                      role="group"
                      aria-label="Sort students"
                    >
                      <button
                        type="button"
                        aria-pressed={studentOrder === "newest"}
                        onClick={() => setStudentOrder("newest")}
                      >
                        Newest
                      </button>
                      <button
                        type="button"
                        aria-pressed={studentOrder === "az"}
                        onClick={() => setStudentOrder("az")}
                      >
                        A–Z
                      </button>
                    </div>
                  )}
                  {view !== "students" && (
                    <div
                      className="student-sort"
                      role="group"
                      aria-label="Sort attendance"
                    >
                      <button
                        type="button"
                        aria-pressed={attendanceOrder === "first-arrival"}
                        onClick={() => setAttendanceOrder("first-arrival")}
                      >
                        First arrival
                      </button>
                      <button
                        type="button"
                        aria-pressed={attendanceOrder === "az"}
                        onClick={() => setAttendanceOrder("az")}
                      >
                        A–Z
                      </button>
                    </div>
                  )}
                  {view !== "dashboard" && view !== "students" && (
                    <input
                      className="filter"
                      type="date"
                      value={selected}
                      max={today}
                      onChange={(e) => setDate(e.target.value)}
                      aria-label="Report date"
                    />
                  )}
                  <select
                    className="filter"
                    aria-label="Grade filter"
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                  >
                    <option value="">All grades</option>
                    {[...new Set(students.map((p) => p.grade).filter(Boolean))]
                      .sort()
                      .map((g) => (
                        <option key={g} value={g}>
                          Grade {g}
                        </option>
                      ))}
                  </select>
                  <select
                    className="filter"
                    aria-label="Section filter"
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                  >
                    <option value="">All sections</option>
                    {[
                      ...new Set(
                        students
                          .filter((p) => !grade || p.grade === grade)
                          .map((p) => p.section)
                          .filter(Boolean),
                      ),
                    ]
                      .sort()
                      .map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                  </select>
                  {view !== "students" && (
                    <select
                      className="filter"
                      aria-label="Status filter"
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                    >
                      <option value="">All statuses</option>
                      {[
                        "On campus",
                        "Late",
                        "Completed",
                        "Not yet arrived",
                        "No attendance recorded",
                        "Missing Time Out",
                        "No school",
                      ].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
              <div
                className="table-scroll"
                tabIndex={0}
                role="region"
                aria-label="Student list, scroll horizontally to view all columns"
              >
                <table
                  id="student-table"
                  aria-label={
                    view === "students"
                      ? "Student directory"
                      : "Student attendance"
                  }
                >
                  <thead>
                    <tr>
                      <th>STUDENT</th>
                      <th>GRADE & SECTION</th>
                      {view === "students" ? (
                        <>
                          <th scope="col">LRN</th>
                          <th>ACCOUNT</th>
                          <th>STATUS</th>
                        </>
                      ) : (
                        <>
                          <th>TIME IN</th>
                          <th>TIME OUT</th>
                          <th>STATUS</th>
                        </>
                      )}
                      <th>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody
                    ref={
                      tableMotion as React.RefObject<HTMLTableSectionElement>
                    }
                  >
                    {(view === "students" || reportReady
                      ? visibleRows
                      : []
                    ).map(({ p, a }) => (
                      <tr key={p.id}>
                        <td>
                          <div className="student-cell">
                            <span>
                              <strong>{p.name}</strong>
                              {!p.qr_only && <small>{p.student_id}</small>}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="grade-label">
                            {p.grade ? `Grade ${p.grade}` : "—"}
                          </span>
                          <small className="cell-small">{p.section}</small>
                        </td>
                        {view === "students" ? (
                          <>
                            <td className="student-lrn">{p.lrn ?? "—"}</td>
                            <td>
                              {p.qr_only
                                ? "QR only"
                                : p.must_change_password
                                  ? "Password change required"
                                  : "Ready to sign in"}
                            </td>
                            <td>
                              <Badge>{p.active ? "Active" : "Inactive"}</Badge>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="time-cell">
                              {formatTime(a?.time_in, s.timezone)}
                              {a?.late && (
                                <span
                                  className="late-dot"
                                  title="Late arrival"
                                />
                              )}
                            </td>
                            <td className="time-cell">
                              {formatTime(a?.time_out, s.timezone)}
                              {a && !a.time_out && selected < today && (
                                <small className="missing-label">
                                  Missing Time Out
                                </small>
                              )}
                            </td>
                            <td>
                              <Badge>{attendanceStatus(a, selected, s)}</Badge>
                            </td>
                          </>
                        )}
                        <td>
                          {view === "students" && admin && (
                            <button
                              className="text-button directory-qr"
                              aria-label={`Edit student ${p.name}`}
                              onClick={() => setStudentForm(p)}
                            >
                              Edit
                            </button>
                          )}
                          {view === "students" && admin && p.active && (
                            <button
                              className="text-button directory-qr"
                              onClick={() => {
                                setNewCredentials(undefined);
                                setQrStudent(p);
                              }}
                              aria-label={`Manage QR for ${p.name}`}
                            >
                              <QrCode size={15} /> Manage QR
                            </button>
                          )}
                          {view === "students" &&
                            admin &&
                            !demo &&
                            p.active &&
                            !p.qr_only && (
                              <button
                                className="text-button directory-qr"
                                aria-label={`Reset password for ${p.name}`}
                                onClick={() => setResetStudent(p)}
                              >
                                Reset password
                              </button>
                            )}
                          {view === "students" && admin ? (
                            <button
                              className="text-button"
                              onClick={async () => {
                                try {
                                  if (demo) {
                                    const state = demoState();
                                    state.students = state.students.map((x) =>
                                      x.id === p.id
                                        ? { ...x, active: !x.active }
                                        : x,
                                    );
                                    saveDemo(state);
                                  } else
                                    await api("student-state", {
                                      id: p.id,
                                      active: !p.active,
                                    });
                                  await load();
                                  notify(
                                    `Student ${p.active ? "deactivated" : "activated"}.`,
                                  );
                                } catch (e) {
                                  notify((e as Error).message, true);
                                }
                              }}
                            >
                              {p.active ? "Deactivate" : "Activate"}
                            </button>
                          ) : (
                            view !== "students" && (
                              <button
                                className="table-action"
                                title="Correct or record assisted attendance"
                                onClick={() => setCorrection(p)}
                              >
                                Edit <MoreHorizontal size={16} />
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {view !== "students" && !reportReady ? (
                  <div className="empty-state" role="status">
                    Waiting for attendance for this date…
                  </div>
                ) : (
                  !rows.length && (
                    <div className="empty-state">
                      <Users size={32} />
                      <h3>
                        {data
                          ? "No students match this view"
                          : "Loading attendance…"}
                      </h3>
                      <p>
                        {data
                          ? "Try another search or import your student list."
                          : "Connecting to your school workspace."}
                      </p>
                    </div>
                  )
                )}
              </div>
              <div className="table-footer">
                <span role="status" aria-live="polite">
                  Showing {rows.length ? pageStart + 1 : 0}–
                  {Math.min(pageStart + pageSize, rows.length)} of {rows.length}{" "}
                  students
                </span>
                <nav
                  className="student-pagination"
                  aria-label="Student list pagination"
                >
                  <button
                    type="button"
                    aria-controls="student-table"
                    disabled={currentPage === 1}
                    onClick={() => setStudentPage(currentPage - 1)}
                  >
                    Previous
                  </button>
                  <span>
                    Page {currentPage} of {pageCount}
                  </span>
                  <button
                    type="button"
                    aria-controls="student-table"
                    disabled={currentPage === pageCount}
                    onClick={() => setStudentPage(currentPage + 1)}
                  >
                    Next
                  </button>
                </nav>
              </div>
            </section>
          )}
          {view === "student" && (
            <>
              <div className="page-heading">
                <div>
                  <span className="eyebrow">YOUR SCHOOL DAY</span>
                  <h1>
                    Hello,{" "}
                    {
                      (profile.name.includes(",")
                        ? profile.name.split(",")[1]
                        : profile.name
                      )
                        .trim()
                        .split(/\s+/)[0]
                    }
                    <span className="heading-dot">.</span>
                  </h1>
                  <p>
                    Show your personal QR at the gate and check your attendance
                    here.
                  </p>
                </div>
                <span className="chip">
                  <CalendarDays size={15} />
                  <time dateTime={today}>
                    {currentSchoolDay.toLocaleDateString("en", {
                      timeZone: "UTC",
                      month: "short",
                      day: "numeric",
                    })}
                    {" · "}
                    {currentSchoolDay.toLocaleDateString("en", {
                      timeZone: "UTC",
                      weekday: "long",
                    })}
                  </time>
                </span>
              </div>
              <div className="student-layout">
                <StudentQrCard key={profile.id} student={profile} demo={demo} />
                <section className="attendance-card today-card">
                  <div className="section-head">
                    <h2>Today’s attendance</h2>
                    <span className="chip">{today}</span>
                  </div>
                  {(() => {
                    const a = (data?.attendance ?? []).find(
                      (a) => a.school_date === today,
                    );
                    return (
                      <>
                        <Badge>{attendanceStatus(a, today, s)}</Badge>
                        <div className="timeline">
                          <div>
                            <span className="timeline-icon">
                              <ArrowDownLeft size={20} />
                            </span>
                            <div>
                              <small>TIME IN</small>
                              <strong>
                                {formatTime(a?.time_in, s.timezone)}
                              </strong>
                            </div>
                            {a && (
                              <CheckCircle2 size={19} className="green-text" />
                            )}
                          </div>
                          <div>
                            <span className="timeline-icon out">
                              <ArrowUpRight size={20} />
                            </span>
                            <div>
                              <small>TIME OUT</small>
                              <strong>
                                {formatTime(a?.time_out, s.timezone)}
                              </strong>
                            </div>
                            {a?.time_out && (
                              <CheckCircle2 size={19} className="green-text" />
                            )}
                          </div>
                        </div>
                      </>
                    );
                  })()}
                  <div className="student-id-block">
                    <GraduationCap size={21} />
                    <div>
                      <strong>{profile.name}</strong>
                      <dl className="student-details">
                        <div>
                          <dt>Student ID:</dt>
                          <dd>{profile.student_id || "—"}</dd>
                        </div>
                        <div>
                          <dt>Grade:</dt>
                          <dd>{profile.grade || "—"}</dd>
                        </div>
                        <div>
                          <dt>Section:</dt>
                          <dd>{profile.section || "—"}</dd>
                        </div>
                        <div>
                          <dt>LRN:</dt>
                          <dd>{profile.lrn || "—"}</dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                  <p className="muted tiny">
                    All times in {s.timezone}. Need a correction? Contact the
                    school office.
                  </p>
                </section>
              </div>
              <section className="attendance-card student-history">
                <div className="section-head">
                  <h2>Check a previous day</h2>
                  <input
                    className="filter"
                    type="date"
                    aria-label="My attendance history date"
                    value={selected}
                    max={today}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </div>
                <div ref={tableMotion as React.RefObject<HTMLDivElement>}>
                  {!reportReady ? (
                    <p className="muted" role="status">
                      Waiting for attendance for this date…
                    </p>
                  ) : daily.length ? (
                    daily.map((a) => (
                      <div className="history-row" key={a.id}>
                        <strong>{a.school_date}</strong>
                        <span>In: {formatTime(a.time_in, s.timezone)}</span>
                        <span>Out: {formatTime(a.time_out, s.timezone)}</span>
                        <Badge>{attendanceStatus(a, selected, s)}</Badge>
                      </div>
                    ))
                  ) : (
                    <p className="muted">No record for this date.</p>
                  )}
                </div>
              </section>
            </>
          )}
          {view === "settings" && admin && (
            <SettingsForm
              settings={s}
              busy={busy}
              onSave={async (settings) => {
                setBusy(true);
                try {
                  if (demo) {
                    const state = demoState();
                    state.settings = settings;
                    saveDemo(state);
                  } else await api("settings", settings);
                  await load();
                  notify("School settings saved.");
                } catch (e) {
                  notify((e as Error).message, true);
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
          {view === "audit" && staff && (
            <>
              <div className="page-heading">
                <div>
                  <span className="eyebrow">ACCOUNTABILITY BUILT IN</span>
                  <h1>Correction history</h1>
                  <p>
                    The most recent 50 changes, with the original records
                    preserved.
                  </p>
                </div>
              </div>
              <CorrectionHistory
                entries={data?.audit ?? []}
                students={data?.students ?? []}
                timezone={s.timezone}
              />
            </>
          )}
          <footer className="content-footer">
            <span>{appName}</span>
          </footer>
        </main>
      </div>
      {gateDialog}
      <Toast notice={notice} onClose={() => setNotice(null)} />{" "}
      {correction && (
        <CorrectionModal
          student={correction}
          date={selected}
          record={daily.find((a) => a.student_id === correction.id)}
          settings={s}
          onClose={() => setCorrection(null)}
          onSave={async (input) => {
            if (demo) {
              const state = demoState();
              const old = state.attendance.find(
                (a) =>
                  a.student_id === input.student_id &&
                  a.school_date === input.school_date,
              );
              const before = old ? { ...old } : null;
              const offsetTime = (time: string) => {
                const target = new Date(`${input.school_date}T${time}:00Z`);
                const local = new Date(
                  target.toLocaleString("en-US", { timeZone: s.timezone }),
                );
                return new Date(
                  target.getTime() -
                    (local.getTime() -
                      new Date(
                        target.toLocaleString("en-US", { timeZone: "UTC" }),
                      ).getTime()),
                ).toISOString();
              };
              const updated: Attendance = {
                id: old?.id ?? crypto.randomUUID(),
                student_id: input.student_id,
                school_date: input.school_date,
                time_in: offsetTime(input.time_in),
                time_out: input.time_out ? offsetTime(input.time_out) : null,
                late:
                  input.time_in > s.start_time &&
                  Number(input.time_in.slice(0, 2)) * 60 +
                    Number(input.time_in.slice(3)) >
                    Number(s.start_time.slice(0, 2)) * 60 +
                      Number(s.start_time.slice(3)) +
                      s.late_minutes,
                in_code: old?.in_code ?? "STAFF",
                out_code: input.time_out ? "STAFF" : null,
              };
              if (
                Date.parse(updated.time_in) > Date.now() ||
                (updated.time_out && Date.parse(updated.time_out) > Date.now())
              )
                throw new Error("Attendance cannot be in the future.");
              state.attendance = state.attendance.filter(
                (a) => a.id !== updated.id,
              );
              state.attendance.push(updated);
              state.audit.unshift({
                id: crypto.randomUUID(),
                actor_id: profile.id,
                actor_name: profile.name,
                student_id: input.student_id,
                reason: input.reason,
                before_record: before,
                after_record: updated,
                created_at: new Date().toISOString(),
              });
              saveDemo(state);
            } else await api("correct", input);
            await load();
            setCorrection(null);
            notify("Attendance saved with correction history.");
          }}
        />
      )}
      {editingName && admin && !demo && (
        <AdminNameDialog
          name={profile.name}
          onClose={() => setEditingName(false)}
          onSave={async (name) => {
            const actor = profile.id;
            const updated = await api<{ name: string }>("account/name", {
              name,
            });
            // A snapshot started before the save must not undo the new display name.
            loadSequence.current++;
            setProfile((current) =>
              current?.id === actor
                ? { ...current, name: updated.name }
                : current,
            );
            setData((current) =>
              current?.profile.id === actor
                ? {
                    ...current,
                    profile: { ...current.profile, name: updated.name },
                  }
                : current,
            );
            notify("Administrator name updated.");
            void load();
          }}
        />
      )}
      {resetStudent && admin && !demo && (
        <ResetPasswordDialog
          student={resetStudent}
          onClose={() => setResetStudent(null)}
          onReset={() => {
            void load();
          }}
        />
      )}
      {studentForm && admin && (
        <StudentForm
          student={studentForm === "new" ? undefined : studentForm}
          onClose={() => setStudentForm(null)}
          onSave={async (input) => {
            if (studentForm === "new") {
              const created = demo
                ? { student: saveDemoStudent(input), credentials: undefined }
                : await api<{
                    student: Profile;
                    credentials?: {
                      username: string;
                      student_id: string;
                      temporary_password: string;
                    };
                  }>("students", input);
              const student = created.student;
              setNewCredentials(created.credentials);
              setStudentForm(null);
              setQrStudent(student);
              setStudentOrder("newest");
              setStudentPage(1);
              setSearch("");
              setGrade("");
              setSection("");
              setStatus("");
              notify("Student login and QR created.");
            } else {
              if (demo) saveDemoStudent(input, studentForm.id);
              else
                await api("students/update", {
                  id: studentForm.id,
                  name: input.name,
                  lrn: input.lrn || null,
                  grade: input.grade,
                  section: input.section,
                });
              setStudentForm(null);
              notify("Student updated.");
            }
            await load();
          }}
        />
      )}
      {showImport && (
        <ImportModal
          demo={demo}
          onClose={() => setShowImport(false)}
          onComplete={async () => {
            setStudentOrder("newest");
            setStudentPage(1);
            setSearch("");
            setGrade("");
            setSection("");
            setStatus("");
            await load();
          }}
        />
      )}
      {qrStudent && (
        <StudentQrCard
          key={qrStudent.id}
          student={qrStudent}
          demo={demo}
          credentials={newCredentials}
          onClose={() => {
            setQrStudent(null);
            setNewCredentials(undefined);
          }}
        />
      )}
    </div>
  );
}
function Brand() {
  return (
    <div className="brand">
      <SchoolLogo />
    </div>
  );
}
function Nav({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: typeof Users;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`nav-item ${active ? "active" : ""}`}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
    >
      <Icon size={19} />
      {label}
      {active && <span className="nav-active-dot" />}
    </button>
  );
}
function Stat({
  title,
  value,
  detail,
  icon: Icon,
  color,
}: {
  title: string;
  value: number;
  detail: string;
  icon: typeof Users;
  color: string;
}) {
  return (
    <section className="stat-card">
      <div>
        <span>{title}</span>
        <span className={`stat-icon ${color}`}>
          <Icon size={20} />
        </span>
      </div>
      <strong>
        {value}
        <span className="stat-unit">students</span>
      </strong>
      <p>
        <span className={`stat-detail-dot ${color}`} />
        {detail}
      </p>
    </section>
  );
}
function RefreshButton({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const pending = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  return (
    <button
      type="button"
      className="text-button refresh-button"
      disabled={refreshing}
      aria-busy={refreshing}
      aria-label={refreshing ? "Refreshing attendance" : "Refresh attendance"}
      onClick={async () => {
        if (pending.current) return;
        pending.current = true;
        setRefreshing(true);
        try {
          await onRefresh();
        } finally {
          pending.current = false;
          setRefreshing(false);
        }
      }}
    >
      <RefreshCw size={16} aria-hidden="true" />
      {refreshing ? "Refreshing…" : "Refresh"}
    </button>
  );
}

function Toast({
  notice,
  onClose,
}: {
  notice: Notice | null;
  onClose: () => void;
}) {
  const presence = useMotionPresence(!!notice, notice?.text);
  const lastNotice = useRef<Notice | null>(notice);
  useLayoutEffect(() => {
    if (notice) lastNotice.current = notice;
  }, [notice]);
  const current = notice ?? lastNotice.current;
  if (!presence.mounted || !current) return null;
  return (
    <div
      ref={presence.ref}
      className={`toast ${current.error ? "error" : ""}`}
      role={current.error ? "alert" : "status"}
      aria-hidden={!notice || undefined}
      inert={!notice}
    >
      {current.error ? <X size={20} /> : <CheckCircle2 size={20} />}
      <span>{current.text}</span>
      <button onClick={onClose} aria-label="Dismiss message">
        <X size={16} />
      </button>
    </div>
  );
}
function PasswordChange({
  onSubmit,
  onLogout,
  signingOut,
}: {
  onSubmit: (password: string) => Promise<void>;
  onLogout: () => void;
  signingOut: boolean;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  return (
    <div className="loading">
      <section className="modal">
        <Brand />
        <h2 className="password-change-title">
          Change your temporary password
        </h2>
        <p className="muted">
          Replace your temporary password before recording attendance.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (submitting.current) return;
            const f = new FormData(e.currentTarget);
            if (f.get("password") !== f.get("confirm")) {
              setError("Passwords do not match.");
              return;
            }
            submitting.current = true;
            setBusy(true);
            setError("");
            try {
              await onSubmit(String(f.get("password")));
            } catch (err) {
              setError((err as Error).message);
            } finally {
              submitting.current = false;
              setBusy(false);
            }
          }}
        >
          <label>
            New password
            <input
              type="password"
              name="password"
              required
              minLength={8}
              maxLength={100}
              autoComplete="new-password"
              disabled={busy}
            />
          </label>
          <label>
            Confirm password
            <input
              type="password"
              name="confirm"
              required
              minLength={8}
              maxLength={100}
              autoComplete="new-password"
              disabled={busy}
            />
          </label>
          <p className="tiny muted">Use at least 8 characters.</p>
          {error && <p className="error-text">{error}</p>}
          <button className="button primary full" disabled={busy}>
            Save password
          </button>
          <button
            type="button"
            className="button ghost full"
            onClick={onLogout}
            disabled={busy || signingOut}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </form>
      </section>
    </div>
  );
}
function SettingsForm({
  settings,
  busy,
  onSave,
}: {
  settings: Settings;
  busy: boolean;
  onSave: (s: Settings) => Promise<void>;
}) {
  const [value, setValue] = useState(settings),
    [error, setError] = useState("");
  useEffect(() => setValue(settings), [JSON.stringify(settings)]);
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">MAKE IT YOUR SCHOOL</span>
          <h1>School settings</h1>
          <p>Set the rhythm for your school’s attendance.</p>
        </div>
      </div>
      <form
        className="settings-form attendance-card"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          try {
            new Intl.DateTimeFormat("en", { timeZone: value.timezone });
            if (value.arrival_cutoff < value.start_time)
              throw new Error("Arrival cutoff must be at or after start time.");
            if (!value.school_days.length)
              throw new Error("Choose at least one school day.");
            const holidays = value.holidays
              .map((x) => x.trim())
              .filter(Boolean);
            if (
              holidays.some(
                (x) =>
                  !/^\d{4}-\d{2}-\d{2}$/.test(x) ||
                  isNaN(Date.parse(x)) ||
                  new Date(x).toISOString().slice(0, 10) !== x,
              )
            )
              throw new Error("Holiday dates must use YYYY-MM-DD.");
            void onSave({ ...value, holidays, configured: true });
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <h2>School details</h2>
        <label>
          School name
          <input
            required
            minLength={2}
            maxLength={100}
            value={value.school_name}
            onChange={(e) =>
              setValue({ ...value, school_name: e.target.value })
            }
          />
        </label>
        <label>
          School timezone
          <input
            required
            value={value.timezone}
            placeholder="Asia/Manila"
            onChange={(e) => setValue({ ...value, timezone: e.target.value })}
          />
          <small>
            Use an IANA timezone, such as Asia/Manila or Asia/Singapore.
          </small>
        </label>
        <hr />
        <h2>Daily schedule</h2>
        <div className="form-grid">
          <label>
            School starts
            <input
              required
              type="time"
              value={value.start_time}
              onChange={(e) =>
                setValue({ ...value, start_time: e.target.value })
              }
            />
          </label>
          <label>
            Late allowance (minutes)
            <input
              required
              type="number"
              min={0}
              max={180}
              value={value.late_minutes}
              onChange={(e) =>
                setValue({ ...value, late_minutes: Number(e.target.value) })
              }
            />
          </label>
          <label>
            Arrival review cutoff
            <input
              required
              type="time"
              value={value.arrival_cutoff}
              onChange={(e) =>
                setValue({ ...value, arrival_cutoff: e.target.value })
              }
            />
          </label>
        </div>
        <p className="muted tiny">
          After the cutoff, students without a scan appear as “No attendance
          recorded” for staff review. Students can still record a late arrival.
        </p>
        <label>School days</label>
        <div className="day-options">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, i) => (
            <label key={day}>
              <input
                type="checkbox"
                checked={value.school_days.includes(i)}
                onChange={(e) =>
                  setValue({
                    ...value,
                    school_days: e.target.checked
                      ? [...value.school_days, i]
                      : value.school_days.filter((d) => d !== i),
                  })
                }
              />
              {day}
            </label>
          ))}
        </div>
        <label>
          Holidays (one date per line, YYYY-MM-DD)
          <textarea
            rows={4}
            value={value.holidays.join("\n")}
            onChange={(e) =>
              setValue({ ...value, holidays: e.target.value.split("\n") })
            }
          />
        </label>
        <p className="tiny muted">
          No attendance is required or accepted on non-school days. Staff can
          record exceptions with a reason.
        </p>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button className="button primary" disabled={busy}>
          <Check size={17} />
          {busy ? "Saving…" : "Save school settings"}
        </button>
      </form>
    </>
  );
}
type CorrectionInput = {
  student_id: string;
  school_date: string;
  time_in: string;
  time_out: string | null;
  reason: string;
};
function CorrectionModal({
  student,
  date,
  record,
  settings,
  onClose,
  onSave,
}: {
  student: Profile;
  date: string;
  record?: Attendance;
  settings: Settings;
  onClose: () => void;
  onSave: (input: CorrectionInput) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submitting = useRef(false);
  const local = (v: string | null | undefined) =>
    v
      ? new Intl.DateTimeFormat("en-GB", {
          timeZone: settings.timezone,
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).format(new Date(v))
      : "";
  return (
    <Dialog
      label={record ? "Correct attendance" : "Assisted attendance"}
      busy={busy}
      onClose={onClose}
    >
      <div className="section-head">
        <h2>{record ? "Correct attendance" : "Assisted attendance"}</h2>
        <button
          className="icon-button"
          data-dialog-close
          onClick={onClose}
          aria-label="Close correction"
          disabled={busy}
        >
          <X size={20} />
        </button>
      </div>
      <p className="muted">
        {student.name} · {date}
        <br />
        Enter times in {settings.timezone}.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (submitting.current) return;
          submitting.current = true;
          setError("");
          setBusy(true);
          const f = new FormData(e.currentTarget);
          try {
            const input = {
              student_id: student.id,
              school_date: date,
              time_in: String(f.get("time_in")),
              time_out: String(f.get("time_out")) || null,
              reason: String(f.get("reason")).trim(),
            };
            if (input.reason.length < 5)
              throw new Error("Enter a reason of at least five characters.");
            if (input.time_out && input.time_out < input.time_in)
              throw new Error("Time Out must follow Time In.");
            await onSave(input);
          } catch (err) {
            setError((err as Error).message);
          } finally {
            submitting.current = false;
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          <label>
            Time In
            <input
              type="time"
              name="time_in"
              required
              defaultValue={local(record?.time_in)}
            />
          </label>
          <label>
            Time Out (optional)
            <input
              type="time"
              name="time_out"
              defaultValue={local(record?.time_out)}
            />
          </label>
        </div>
        <label>
          Reason for this entry
          <textarea
            required
            name="reason"
            minLength={5}
            maxLength={500}
            rows={3}
            placeholder="For example: student’s phone was unavailable."
          />
        </label>
        <p className="tiny muted">
          This change is saved with your account and the original record.
        </p>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button className="button primary full" disabled={busy}>
          {busy ? "Saving…" : "Save attendance"}
        </button>
      </form>
    </Dialog>
  );
}
const importColumns = studentCsvColumns.filter(
  (column) => column !== "Middle_Initial",
);

function ImportModal({
  demo,
  onClose,
  onComplete,
}: {
  demo: boolean;
  onClose: () => void;
  onComplete: () => Promise<void>;
}) {
  const [rows, setRows] = useState<Record<string, string>[]>([]),
    [error, setError] = useState(""),
    [checking, setChecking] = useState(false),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<Record<string, string>[] | null>(null);
  const [completedResults, setCompletedResults] = useState<
    Record<string, string>[]
  >([]);
  const submitting = useRef(false);
  const credentials = result?.filter((row) => row.temporary_password) ?? [];
  const failures = result?.filter((row) => row.error) ?? [];
  const duplicateMessage = (ids: string[]) =>
    `${ids.length === 1 ? "Student ID already in the directory" : "Student IDs already in the directory"}:\n${ids.join("\n")}\n\nRemove the listed ${ids.length === 1 ? "student ID" : "student IDs"} from your CSV, then upload the updated file.`;
  return (
    <Dialog
      className="wide"
      label="Import students"
      busy={busy}
      onClose={onClose}
    >
      <div className="section-head">
        <h2>Import students</h2>
        <button
          className="icon-button"
          data-dialog-close
          onClick={onClose}
          aria-label="Close import"
          disabled={busy}
        >
          <X size={20} />
        </button>
      </div>
      {!result && (
        <>
          <p className="muted">Upload a CSV with up to 1,000 students.</p>
          <p className="muted tiny">
            Middle_Initial is optional. Student IDs are generated automatically.
            Older files can use Name in LAST NAME, FIRST NAME M. format and
            Student_ID. Email and Temporary_Password columns are ignored.
          </p>
          <div className="import-columns">
            <strong>Required columns</strong>
            <ul>
              {importColumns.map((column) => (
                <li key={column}>
                  <code>
                    {column === "student_id"
                      ? "Student_ID"
                      : column[0].toUpperCase() + column.slice(1)}
                  </code>
                </li>
              ))}
            </ul>
          </div>
          <button
            className="text-button"
            onClick={() =>
              download(
                "student-import-template.csv",
                csv([
                  studentCsvColumns,
                  ["SANTOS", "ANA MARIA", "", "000000000001", "12", "OCI 2"],
                ]),
              )
            }
          >
            <Download size={15} />
            Download CSV template
          </button>
        </>
      )}
      {!result ? (
        <>
          <label className="upload-area">
            <Upload size={28} />
            <strong>Choose a student CSV</strong>
            <span>One student per row. Duplicate IDs will be flagged.</span>
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy || checking}
              onClick={(event) => {
                event.currentTarget.value = "";
                setRows([]);
                setError("");
              }}
              onChange={(e) => {
                setRows([]);
                setError("");
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 500000) {
                  setError("File must be smaller than 500 KB.");
                  return;
                }
                setChecking(true);
                Papa.parse<Record<string, string>>(file, {
                  header: true,
                  skipEmptyLines: "greedy",
                  transformHeader: (h) => h.trim().toLowerCase(),
                  complete: async (r) => {
                    try {
                      if (r.errors.length) {
                        setError(r.errors[0].message);
                        return;
                      }
                      if (!r.data.length || r.data.length > 1000)
                        throw new Error("Upload between 1 and 1,000 students.");
                      const normalized = r.data.map((row, index) => {
                        try {
                          const student = normalizeStudentInput(row);
                          return {
                            ...student,
                            student_id: student.student_id ?? "",
                            request_id: crypto.randomUUID(),
                          };
                        } catch (error) {
                          throw new Error(
                            `Row ${index + 2}: ${(error as Error).message}`,
                          );
                        }
                      });
                      const ids = new Set<string>(),
                        lrns = new Set<string>();
                      for (const row of normalized) {
                        if (
                          (row.student_id && ids.has(row.student_id)) ||
                          lrns.has(row.lrn)
                        )
                          throw new Error(
                            `Student ID or LRN repeated in this file: ${row.student_id || row.lrn}`,
                          );
                        if (row.student_id) ids.add(row.student_id);
                        lrns.add(row.lrn);
                      }
                      const existing = demo
                        ? {
                            existing_ids: demoState().students.flatMap(
                              (student) =>
                                student.student_id &&
                                ids.has(student.student_id)
                                  ? [student.student_id]
                                  : [],
                            ),
                            existing_lrns: demoState().students.flatMap(
                              (student) =>
                                student.lrn && lrns.has(student.lrn)
                                  ? [student.lrn]
                                  : [],
                            ),
                          }
                        : await api<{
                            existing_ids: string[];
                            existing_lrns: string[];
                          }>("import/check", {
                            ids: [...ids],
                            lrns: [...lrns],
                          });
                      if (existing.existing_ids.length)
                        throw new Error(
                          duplicateMessage(existing.existing_ids),
                        );
                      if (existing.existing_lrns.length)
                        throw new Error(
                          `LRNs already in the directory:\n${existing.existing_lrns.join("\n")}`,
                        );
                      setCompletedResults([]);
                      setRows(normalized);
                    } catch (err) {
                      setError(
                        `Could not check the student directory. ${(err as Error).message}`,
                      );
                    } finally {
                      setChecking(false);
                    }
                  },
                  error: (e) => {
                    setError(e.message);
                    setChecking(false);
                  },
                });
              }}
            />
          </label>
          {checking && (
            <p role="status" className="muted">
              Checking student IDs and LRNs…
            </p>
          )}
          {!checking && !error && rows.length > 0 && (
            <div className="import-preview" role="status">
              <strong>
                {rows.length} {rows.length === 1 ? "student" : "students"} ready
                to import
              </strong>
            </div>
          )}
          {error && (
            <p
              className="import-error error-text"
              role="alert"
              tabIndex={0}
              aria-label="Import errors. Scroll to view all student IDs."
            >
              {error}
            </p>
          )}
          <button
            className="button primary full"
            disabled={!rows.length || busy || checking}
            onClick={async () => {
              if (submitting.current) return;
              submitting.current = true;
              setBusy(true);
              setError("");
              try {
                if (demo) {
                  const collected = [...completedResults];
                  for (const row of rows) {
                    try {
                      const student = saveDemoStudent(
                        normalizeStudentInput(row),
                      );
                      collected.push({
                        student_id: student.student_id!,
                        username: student.name.replace(",", ""),
                        temporary_password: studentTemporaryPassword(
                          student.name,
                        ),
                        status: "Local test student created",
                      });
                    } catch (error) {
                      collected.push({
                        student_id: row.student_id || row.lrn,
                        error: (error as Error).message,
                      });
                    }
                  }
                  setResult(collected);
                } else {
                  const collected: Record<string, string>[] = [
                    ...completedResults,
                  ];
                  for (let i = 0; i < rows.length; i += 20) {
                    try {
                      const r = await api<{
                        results: Record<string, string>[];
                      }>("import", { rows: rows.slice(i, i + 20) });
                      collected.push(...r.results);
                    } catch (err) {
                      if (err instanceof ApiError && err.status === 409) {
                        setError(err.message);
                        setRows([]);
                        if (collected.length) {
                          collected.push(
                            ...rows.slice(i).map((row) => ({
                              student_id: row.student_id,
                              error:
                                "Skipped because the import stopped on an existing student ID.",
                            })),
                          );
                          setResult([...collected]);
                        }
                        break;
                      }
                      collected.push(
                        ...rows.slice(i).map((row, index) => ({
                          student_id: row.student_id || row.lrn,
                          error:
                            index < 20
                              ? `Batch interrupted: ${(err as Error).message}. Use Retry failed students to resume setup safely.`
                              : "Not attempted after interrupted batch.",
                        })),
                      );
                      setError(
                        "Import stopped. Retry failed students to resume any pending setup.",
                      );
                      setResult([...collected]);
                      break;
                    }
                    setResult([...collected]);
                  }
                }
                await onComplete();
              } catch (err) {
                setError((err as Error).message);
              } finally {
                submitting.current = false;
                setBusy(false);
              }
            }}
          >
            {busy
              ? "Creating student accounts…"
              : rows.length
                ? `Import ${rows.length} ${rows.length === 1 ? "student" : "students"}`
                : "Import students"}
          </button>
        </>
      ) : (
        <div className="import-results">
          {!busy && !failures.length && (
            <CheckCircle2 size={34} aria-hidden="true" />
          )}
          <h3>{busy ? "Import in progress…" : "Import finished"}</h3>
          <p>
            {result.filter((r) => !r.error).length} successful ·{" "}
            {result.filter((r) => r.error).length} failed
          </p>
          {error && (
            <p
              className="import-error error-text"
              role="alert"
              tabIndex={0}
              aria-label="Import errors. Scroll to view all student IDs."
            >
              {error}
            </p>
          )}
          {failures.length > 0 && (
            <details className="import-result-details" open>
              <summary>Students that couldn’t be imported</summary>
              <ul>
                {failures.map((row) => (
                  <li key={row.student_id}>
                    <strong>{row.student_id}</strong> · {row.error}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!busy && credentials.length > 0 && (
            <details className="import-result-details">
              <summary>View temporary passwords</summary>
              <p className="muted">
                Copy each password before closing. Share it privately with the
                student.
              </p>
              <ul>
                {credentials.map((row) => (
                  <li key={row.student_id}>
                    <strong>{row.student_id}</strong>
                    <br />
                    {row.username}
                    <br />
                    <code>{row.temporary_password}</code>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!busy && failures.length > 0 && (
            <button
              className="button secondary full"
              onClick={() => {
                const failedIds = new Set(
                  failures.map((row) => row.student_id),
                );
                setRows(
                  rows.filter((row) =>
                    failedIds.has(row.student_id || row.lrn),
                  ),
                );
                setCompletedResults(result.filter((row) => !row.error));
                setResult(null);
                setError("");
              }}
            >
              Retry failed students
            </button>
          )}
          {!busy && (
            <button
              className="button primary full"
              data-dialog-close
              onClick={onClose}
            >
              Done
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}
