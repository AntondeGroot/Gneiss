import { Injectable, computed, effect, inject } from "@angular/core";
import { Capacitor } from "@capacitor/core";

import { UPDATE_APP_ICON } from "./app-icon.plugin";
import { ClockService } from "./clock.service";
import { DeckService } from "./deck.service";
import { NoteWriter } from "./note-writer";

/**
 * Mends the launcher icon once the day's goal is met; until then it is cracked.
 *
 * Only ever reports a day as done. Cracking the icon again is the native side's
 * job, because it has to happen at midnight whether or not the app is open.
 *
 * It also says when the vault is being written to. The icon changes as the app is
 * left, which can close it, and that must not cut off the last grade.
 */
@Injectable({ providedIn: "root" })
export class AppIconService {
  private readonly deck = inject(DeckService);
  private readonly clock = inject(ClockService);
  private readonly writer = inject(NoteWriter);
  private readonly updateIcon = inject(UPDATE_APP_ICON);

  /**
   * A finished session, the same bar the backup reminder uses — or a deck with
   * nothing due, where there is no session to finish. Only a vault that has been
   * read can say that, and one without any cards has met no goal.
   */
  private readonly goalMet = computed(
    () => this.deck.sessionDoneToday() || (this.hasReadCards() && this.deck.due().length === 0),
  );

  constructor() {
    if (Capacitor.getPlatform() !== "android") return;

    effect(() => {
      const saving = this.writer.busy();
      const state = this.goalMet() ? { doneOn: this.clock.today(), saving } : { saving };
      // An icon that could not be changed must not get in the way of a review.
      void this.updateIcon(state).catch(() => undefined);
    });
  }

  private hasReadCards(): boolean {
    return this.deck.loaded() && this.deck.all().length > 0;
  }
}
