"use client";

// A button that scrolls to a section on the page. Used where the page scrolls inside its own panel, so a plain #link doesn't move it.
export default function ScrollLink({ to, className, children }: { to: string; className?: string; children: React.ReactNode }) {
  return (
    <a href={`#${to}`} className={className} onClick={(e) => {
      const el = document.getElementById(to);
      if (!el) return;
      e.preventDefault();
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById("chat-input")?.focus({ preventScroll: true });
    }}>{children}</a>
  );
}
