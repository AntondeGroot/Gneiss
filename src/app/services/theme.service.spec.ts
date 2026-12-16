import { TestBed } from "@angular/core/testing";

import { ThemeService } from "./theme.service";

/** Stubbed rather than assumed: the test runner has no DOM storage of its own. */
const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  });
});

afterEach(() => {
  delete document.documentElement.dataset["theme"];
  // Left instantiated, the next spec file could not configure its own module.
  TestBed.resetTestingModule();
});

describe("ThemeService across a restart", () => {
  it("opens in the theme chosen last time, not the default", () => {
    TestBed.inject(ThemeService).setTheme("dark");
    delete document.documentElement.dataset["theme"];

    // A fresh injector, so a fresh service reading what the last one stored.
    TestBed.resetTestingModule();
    const reopened = TestBed.inject(ThemeService);

    expect(reopened.theme()).toBe("dark");
    expect(document.documentElement.dataset["theme"]).toBe("dark");
  });
});
