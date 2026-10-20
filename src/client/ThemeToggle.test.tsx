// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ThemeToggle } from "./ThemeToggle.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let element: HTMLDivElement, root: Root;
let systemDark = false;
const listeners = new Set<() => void>();
beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  systemDark = false;
  listeners.clear();
  vi.stubGlobal("matchMedia", () => ({
    get matches() { return systemDark; },
    addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
  }));
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});
const button = () => element.querySelector("button")!;
it("follows the system until the owner chooses a theme", async () => {
  systemDark = true;
  await act(async () => root.render(<ThemeToggle />));
  expect(button().getAttribute("aria-pressed")).toBe("true");
  expect(document.documentElement.dataset.theme).toBe("dark");
  await act(async () => {
    systemDark = false;
    listeners.forEach(listener => listener());
  });
  expect(document.documentElement.dataset.theme).toBe("light");
  await act(async () => button().click());
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem("mappy-job.theme")).toBe("dark");
  await act(async () => listeners.forEach(listener => listener()));
  expect(document.documentElement.dataset.theme).toBe("dark");
});
it("restores the saved choice despite a different system setting", async () => {
  localStorage.setItem("mappy-job.theme", "dark");
  await act(async () => root.render(<ThemeToggle />));
  expect(button().getAttribute("aria-label")).toBe("Dark theme");
  expect(button().getAttribute("aria-pressed")).toBe("true");
  await act(async () => button().click());
  expect(localStorage.getItem("mappy-job.theme")).toBe("light");
  await act(async () => root.render(null));
  systemDark = true;
  await act(async () => root.render(<ThemeToggle />));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(button().getAttribute("aria-pressed")).toBe("false");
});
it("ignores invalid saved values and uses system preference", async () => {
  localStorage.setItem("mappy-job.theme", "invalid");
  systemDark = true;
  await act(async () => root.render(<ThemeToggle />));
  expect(document.documentElement.dataset.theme).toBe("dark");
});
it("keeps theme switching usable when browser storage is blocked", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage blocked"); });
  await act(async () => root.render(<ThemeToggle />));
  await act(async () => button().click());
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(button().getAttribute("aria-pressed")).toBe("true");
  await act(async () => button().click());
  expect(document.documentElement.dataset.theme).toBe("light");
});
