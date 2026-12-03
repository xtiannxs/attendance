import PublicSignInLink, { RestoreLandingFocus } from "./public-sign-in-link";
import { schoolName } from "@/lib/domain";
import { SchoolHeader } from "./school-header";

export default function AttendanceLanding({
  backdrop = false,
}: {
  backdrop?: boolean;
}) {
  const Content = backdrop ? "div" : "main";
  return (
    <div className="school-public school-home">
      {!backdrop && <RestoreLandingFocus />}
      <SchoolHeader>
        <PublicSignInLink id="header-sign-in">Sign in</PublicSignInLink>
      </SchoolHeader>
      <Content>
        <section className="attendance-hero" aria-labelledby="attendance-title">
          <div className="public-wrap attendance-hero-inner">
            <h1 id="attendance-title">Student Attendance</h1>
            <div className="attendance-intro">
              <p>
                Sign in to view your personal QR code and attendance records.
              </p>
              <div className="attendance-links">
                <PublicSignInLink id="hero-sign-in">Sign in</PublicSignInLink>
                <a className="public-link" href="#how-attendance-works">
                  How attendance works
                </a>
              </div>
            </div>
          </div>
        </section>
        <section
          className="attendance-guide public-wrap"
          id="how-attendance-works"
          tabIndex={-1}
          aria-labelledby="guide-title"
        >
          <h2 id="guide-title">How attendance works</h2>
          <ol className="attendance-steps">
            <li>
              <h3>Bring your QR code</h3>
              <p>
                Open <strong>My QR</strong> on your phone or use the QR image
                provided by the school.
              </p>
            </li>
            <li>
              <h3>Record Time In</h3>
              <p>
                When you arrive, show your QR to the camera at the gate. Wait
                for the Time In confirmation.
              </p>
            </li>
            <li>
              <h3>Record Time Out</h3>
              <p>
                Show the same QR when you leave, at least 60 seconds after Time
                In.
              </p>
            </li>
          </ol>
        </section>
      </Content>
      <footer className="attendance-help">
        <div className="public-wrap">
          <p>
            Need an account, a replacement QR, or help signing in? Contact the
            school office.
          </p>
          <span>{schoolName}</span>
        </div>
      </footer>
    </div>
  );
}
