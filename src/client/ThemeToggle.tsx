import React, { useEffect, useState } from "react";

type Theme = "light" | "dark";
const savedTheme = (): Theme | null => {
  try {
    const saved = localStorage.getItem("mappy-job.theme");
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    return null;
  }
};

export const ThemeToggle: React.FC = () => {
  const [preference, setPreference] = useState(savedTheme);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false,
  );
  const dark = preference === null ? systemDark : preference === "dark";
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const change = () => setSystemDark(media.matches);
    media.addEventListener?.("change", change);
    return () => media.removeEventListener?.("change", change);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      "content", dark ? "#111113" : "#ede9df",
    );
  }, [dark]);
  const toggle = () => {
    const next = dark ? "light" : "dark";
    setPreference(next);
    try {
      localStorage.setItem("mappy-job.theme", next);
    } catch {
      // Theme switching remains available when browser storage is blocked.
    }
  };
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label="Dark theme"
      aria-pressed={dark}
      title={dark ? "Switch to light theme" : "Switch to dark theme"}
      onClick={toggle}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M20.5 13.2A8.5 8.5 0 0 1 10.8 3.5 8.5 8.5 0 1 0 20.5 13.2Z" />
      </svg>
    </button>
  );
};
