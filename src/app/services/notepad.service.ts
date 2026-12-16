import { Injectable, signal } from "@angular/core";

const KEY = "gneiss.notepad";

/**
 * Whether the review notepad stands open, kept on this device like the theme.
 *
 * A habit, not a per-card decision: someone who reasons every card out on paper
 * should not have to reopen the pad for each one, and someone who never does
 * should not have it in the way. So it stays as it was last left — across
 * cards, sessions and restarts. Not in the vault: whether a phone keyboard is
 * welcome is about the screen, not the material.
 */
@Injectable({ providedIn: "root" })
export class NotepadService {
  readonly open = signal(readOpen());

  setOpen(open: boolean): void {
    this.open.set(open);
    try {
      globalThis.localStorage?.setItem(KEY, String(open));
    } catch {
      // Not remembered across a restart; this run still keeps it.
    }
  }
}

/** Anything unreadable is closed: the pad stays opt-in until chosen. */
function readOpen(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) === "true";
  } catch {
    return false;
  }
}
