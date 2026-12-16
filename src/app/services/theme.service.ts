import { DOCUMENT, Injectable, inject, signal } from "@angular/core";

export type Theme = "light" | "dark";

export const THEMES: readonly Theme[] = ["light", "dark"];

/**
 * Read by the inline script in index.html too, before Angular boots, so the
 * first paint is already the right theme. Change one, change both.
 */
const KEY = "gneiss.theme";

/**
 * The browser chrome's colour per theme — the status bar on a phone. Must match
 * `base` in `$themes` (_tokens.scss): a literal, because the meta tag is not
 * styled by CSS and cannot read a custom property.
 */
const CHROME: Record<Theme, string> = {
  light: "#fbf6ec",
  dark: "#07050c",
};

/**
 * Light or dark, kept on this device like the volume.
 *
 * Not in `.gneiss/config.md`: a theme is about the screen it is on, and the
 * vault is shared between screens. The palette itself lives in the stylesheets
 * — this only says which one, through `data-theme` on <html>.
 */
@Injectable({ providedIn: "root" })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);

  readonly theme = signal<Theme>(readTheme());

  constructor() {
    this.apply(this.theme());
  }

  setTheme(theme: Theme): void {
    this.theme.set(theme);
    this.apply(theme);
    try {
      globalThis.localStorage?.setItem(KEY, theme);
    } catch {
      // Not remembered across a restart; this run still shows it.
    }
  }

  private apply(theme: Theme): void {
    this.doc.documentElement.dataset["theme"] = theme;
    this.doc.querySelector('meta[name="theme-color"]')?.setAttribute("content", CHROME[theme]);
  }
}

/** Anything unreadable is light: the default, and the theme every token has. */
function readTheme(): Theme {
  try {
    return globalThis.localStorage?.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}
