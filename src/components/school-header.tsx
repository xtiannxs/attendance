import Link from "next/link";
import type { ReactNode } from "react";
import { SchoolLogo } from "./school-logo";

export function SchoolHeader({ children }: { children: ReactNode }) {
  return (
    <header className="school-header">
      <div className="public-wrap">
        <Link className="school-wordmark" href="/">
          <SchoolLogo />
        </Link>
        {children}
      </div>
    </header>
  );
}
