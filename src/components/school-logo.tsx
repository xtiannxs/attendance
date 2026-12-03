import { schoolName } from "@/lib/domain";

export function SchoolLogo({ decorative = false }: { decorative?: boolean }) {
  return (
    <span className="school-logo">
      {/* The source is square. Frame its centered wordmark without altering it. */}
      <img
        src="/olinsterg-college.jpg"
        alt={decorative ? "" : schoolName}
        width={1000}
        height={1000}
      />
    </span>
  );
}
