import { Injectable, computed, inject, signal } from "@angular/core";

import {
  DEFAULT_CONFIG,
  cramPlans,
  distinctTopicTags,
  folderOf,
  isCrammed,
  nextStreak,
  resolveTier,
  schedule,
  obsidianNoteUri,
  selectDue,
  standingStreak,
  withEditedCard,
  withTier,
  withoutCard,
  conflictHunks,
  mergeNotes,
  parseNote,
} from "../../vault";
import type {
  CardText,
  ConflictHunk,
  GneissConfig,
  Grade,
  ParsedNote,
  Resolution,
  ReviewState,
  Tier,
} from "../../vault";
import { ClockService } from "./clock.service";
import { AttachmentService } from "./attachment.service";
import { DeckCacheService } from "./deck-cache.service";
import { ReminderService } from "./reminder.service";
import type { VaultSource } from "./vault-source";
import { NoteWriter } from "./note-writer";
import {
  cardId,
  conflictsIn,
  deckNotes,
  isConflictedDuplicate,
  toCards,
  withNoteReplaced,
  withoutRepeats,
  withOverride,
} from "./deck-card";
import type { VaultConflict } from "./deck-card";
import type { DeckCard } from "./deck-card";

// Re-exported so the screens and the cache go on importing a card's type from
// the service that serves them, rather than following it to a second file.
export type { DeckCard } from "./deck-card";

/** What the finished day is queued under: the config is not a note, but is written like one. */
const CONFIG = ".gneiss/config.md";

/**
 * Holds the deck for the session: reads the vault once, flattens it into cards,
 * and applies grades.
 *
 * Grading updates the card in memory and then records it in the note it came
 * from, so progress survives a restart and syncs with the vault.
 */
@Injectable({ providedIn: "root" })
export class DeckService {
  private readonly cache = inject(DeckCacheService);
  private readonly images = inject(AttachmentService);
  private readonly reminders = inject(ReminderService);
  /**
   * Read as a signal, not as `today()`, everywhere below. That is what makes a
   * queue, a streak or a countdown notice the day rolling over instead of
   * staying frozen on the day it was first computed.
   */
  private readonly clock = inject(ClockService);
  private readonly writer = inject(NoteWriter);
  private source: VaultSource | null = null;
  private readonly cards = signal<readonly DeckCard[]>([]);
  /** Every note path seen in this read, so a copy is judged against the whole vault. */
  private readonly seen = new Set<string>();
  /**
   * Notes with a conflicted copy beside them.
   *
   * Their copies contribute no cards, so the deck is already correct — this is
   * what lets the app *say so*, rather than leaving a sync problem to be noticed
   * as material that quietly stopped coming up.
   */
  readonly conflicts = signal<readonly VaultConflict[]>([]);
  /**
   * The vault's topic tags, so Settings can offer a row per topic. Taken from the
   * notes rather than the cards: a note tagged but not yet filled in still names
   * a topic the user means to tier.
   */
  private readonly topics = signal<readonly string[]>([]);
  /** The open vault, so the UI can name it and know whether writes are possible. */
  readonly sourceLabel = signal("");
  readonly canWrite = signal(false);

  /** Read from `.gneiss/config.md` in the vault, so it syncs across devices. */
  readonly config = signal<GneissConfig>(DEFAULT_CONFIG);

  /** Set when a write to the vault failed, so the UI can say so rather than lie. */
  readonly writeError = this.writer.error;

  /** True while a vault is still being walked, so the screen can show progress. */
  readonly reading = signal(false);

  /**
   * Whether a full set of notes has been taken in.
   *
   * Not the same as "has cards": a vault whose notes all lost their tag is
   * legitimately empty, and anything comparing against the deck has to be able
   * to tell that from not having read yet.
   */
  readonly loaded = signal(false);

  /**
   * Grades given while a read was in flight, so the fresh copy of those notes
   * does not undo them on screen.
   */
  private readonly gradedWhileReading = new Map<string, ReviewState>();

  /** Images already fetched this session, keyed by what the note wrote. */

  /** The read in flight, so a second request for the same vault joins it. */
  private opening: { location: string; done: Promise<void> } | null = null;

  readonly all = this.cards.asReadonly();
  readonly topicTags = this.topics.asReadonly();
  /**
   * This session's queue: due reviews and new cards, each under its own portion,
   * ordered core-first and most-overdue-first. An imported vault's backlog is
   * served a portion at a time rather than all at once — and since grading a
   * card takes it out of the due set, finishing a session and starting another
   * walks straight on through it.
   */
  private readonly selection = computed(() =>
    selectDue(this.cards(), this.clock.today(), {
      newPerSession: this.config().newPerSession,
      reviewsPerSession: this.config().reviewsPerSession,
      crams: this.config().crams,
    }),
  );

  readonly due = computed(() => this.selection().queue);
  /** Cards beyond this session's portion, so the UI can say so rather than hide it. */
  readonly heldBackNew = computed(() => this.selection().heldBackNew);
  readonly heldBackReviews = computed(() => this.selection().heldBackReviews);
  /** Crammed cards beyond the chosen pace — next in line, not withheld. */
  readonly heldCrammed = computed(() => this.selection().heldCrammed);

  /**
   * How each exam is going and what pace its deadline demands, soonest first.
   * An exam that has been sat drops out, so the date is the off-switch here too
   * and no manual reset is needed.
   */
  readonly crams = computed(() =>
    cramPlans(this.cards(), this.config().crams, this.config().cramMinPasses, this.clock.today()),
  );

  /** Due cards with an exam attached — what the countdowns are actually about. */
  readonly cramDue = computed(() =>
    this.due().filter((card) => isCrammed(card.topicTags, this.config().crams, this.clock.today())),
  );

  /**
   * Whether a review session has been *finished* today — what settles the
   * evening nudge.
   *
   * Not "has any card been graded": grading one card and putting the phone down
   * is exactly the day the backup reminder exists for.
   */
  sessionDoneToday(): boolean {
    return this.config().lastSessionOn === this.clock.today();
  }

  /** Zero once a day has been missed — never claims a streak that is already broken. */
  readonly streak = computed(() =>
    standingStreak(this.config().streak, this.config().lastReviewedOn, this.clock.today()),
  );

  /**
   * Whether today is already counted in that number.
   *
   * The same date `nextStreak` keys off, deliberately: until it matches, the
   * streak on screen is yesterday's total carried forward, and saying so is the
   * difference between a figure that is earned and one that is still standing.
   */
  readonly streakEarnedToday = computed(() => this.config().lastReviewedOn === this.clock.today());

  /**
   * Opens a vault from any source, then reads its config and notes.
   *
   * Notes are added as they arrive rather than after the last file is read, so
   * cards become reviewable while a large vault is still loading. `reading` says
   * whether the walk is still going, which is what lets the screen show progress
   * instead of an empty list that looks like a hang.
   */
  async open(source: VaultSource, location: string): Promise<void> {
    // Two screens asking for the same vault at once used to start two reads,
    // and both appended their notes — the same question, twice in a row. The
    // second caller now waits on the first instead. A *different* location is a
    // genuine second request and goes ahead.
    if (this.opening?.location === location) return this.opening.done;

    const done = this.readVault(source, location);
    this.opening = { location, done };
    try {
      await done;
    } finally {
      if (this.opening?.done === done) this.opening = null;
    }
  }

  private async readVault(source: VaultSource, location: string): Promise<void> {
    await source.open(location);
    this.source = source;
    this.sourceLabel.set(source.label);
    this.canWrite.set(source.canWrite());
    this.config.set(await source.readConfig());
    this.images.use(source);
    this.syncReminders();

    // With cards already on screen from the cache, streaming a second set in
    // beneath the user would be worse than a brief wait: the queue would grow
    // and reorder while they review it. Fresh notes are staged and swapped in
    // once. With nothing to show, streaming is the whole point.
    const showing = this.cards().length > 0;
    if (!showing) {
      this.cards.set([]);
      this.topics.set([]);
    }

    const staged: ParsedNote[] = [];
    this.seen.clear();
    this.reading.set(true);
    this.gradedWhileReading.clear();
    try {
      await source.readNotes((batch) => {
        staged.push(...batch);
        if (!showing) this.addNotes(batch);
      });
      this.setNotes(staged);
      this.restoreGradesMadeWhileReading();
      this.cache.save(source.vaultName(), this.config(), this.cards(), this.topics());
    } finally {
      this.reading.set(false);
    }
  }

  /**
   * Loads the cached slice of a vault, so a session can start before the vault
   * has been read. Returns whether anything was there.
   *
   * The cards are a head start, not the truth: `open` replaces them wholesale
   * once the real read finishes.
   */
  restore(vault: string): boolean {
    const cached = this.cache.load(vault);
    if (!cached) return false;

    this.config.set(cached.config);
    this.topics.set(cached.topics);
    this.cards.set(cached.cards);
    return true;
  }

  /**
   * Re-applies grades given while the vault was being read.
   *
   * The read may have started before those cards were written, so the fresh copy
   * can carry the old schedule and the card would come straight back. The vault
   * already has the grade; this stops the screen disagreeing with it.
   */
  private restoreGradesMadeWhileReading(): void {
    if (this.gradedWhileReading.size === 0) return;

    this.cards.update((cards) =>
      cards.map((card) => {
        const review = this.gradedWhileReading.get(card.id);
        return review ? { ...card, review } : card;
      }),
    );
    this.gradedWhileReading.clear();
  }

  /**
   * Adds a batch of notes to the deck already loaded.
   *
   * Keyed by card id, so a note that arrives twice replaces itself rather than
   * showing up as a second copy of the same question.
   */
  addNotes(notes: readonly ParsedNote[]): void {
    const tiers = this.config().tiers;
    for (const note of notes) this.seen.add(note.note);

    const tagged = deckNotes(notes, this.seen);
    this.topics.update((topics) => [...new Set([...topics, ...distinctTopicTags(tagged)])]);
    this.cards.update((cards) =>
      // Filtered again after appending, because a batch can carry the note a
      // copy from an earlier batch duplicates — and by then its cards are in.
      withoutRepeats([...cards, ...tagged.flatMap((note) => toCards(note, tiers))]).filter(
        (card) => !isConflictedDuplicate(card.note, this.seen),
      ),
    );
    this.conflicts.set(conflictsIn(this.seen));
  }

  /**
   * Loads already-parsed notes, for sources other than the device filesystem.
   * The vault path stays empty, which is what keeps write-back from firing
   * against a folder Gneiss did not read through VaultService.
   */
  setNotes(notes: readonly ParsedNote[]): void {
    this.seen.clear();
    for (const note of notes) this.seen.add(note.note);
    this.conflicts.set(conflictsIn(this.seen));

    const tagged = deckNotes(notes, this.seen);
    this.loaded.set(true);
    this.topics.set(distinctTopicTags(tagged));
    this.cards.set(withoutRepeats(tagged.flatMap((note) => toCards(note, this.config().tiers))));
  }

  /**
   * Persists settings back into the vault, and re-tiers the deck so an edit to
   * the tag mapping takes effect on this session's cards rather than only on the
   * next load.
   */
  async saveConfig(config: GneissConfig): Promise<void> {
    this.config.set(config);
    this.cards.update((cards) =>
      cards.map((card) => ({ ...card, tier: resolveTier(card, config.tiers) })),
    );
    await this.source?.writeConfig(config);
  }

  /**
   * Rewrites a card's question and answer in its note.
   *
   * The card keeps its review state: `withEditedCard` carries the `<!--SR:-->`
   * comment across, so fixing a typo does not cost the card its schedule. Its
   * identity does change, since that is the question text — so the in-memory
   * card is re-keyed too, or the next grade would look for a question the note
   * no longer contains.
   */
  async editCard(card: DeckCard, next: CardText): Promise<void> {
    const edited: DeckCard = {
      ...card,
      id: cardId(card.note, next.front, card.occurrence),
      front: next.front,
      back: next.back,
    };
    this.replace(card, edited);

    await this.writer.write(card.note, () =>
      this.source?.editNote(card.note, (md) =>
        withEditedCard(md, card.front, card.occurrence, next),
      ),
    );
  }

  /** Removes a card from its note, and from the session in progress. */
  async deleteCard(card: DeckCard): Promise<void> {
    this.cards.update((cards) => cards.filter((existing) => existing.id !== card.id));

    await this.writer.write(card.note, () =>
      this.source?.editNote(card.note, (md) => withoutCard(md, card.front, card.occurrence)),
    );
  }

  /**
   * Both versions of a conflicted note, and what they disagree about.
   *
   * Read from disk rather than from the deck, because the copy's cards were
   * deliberately never loaded — and because a merge has to be built from what
   * the files say now, not from a snapshot taken when the vault was read.
   */
  async openConflict(conflict: VaultConflict): Promise<ConflictHunk[]> {
    const source = this.source;
    if (!source) return [];

    const mine = await source.readNote(conflict.note);
    return conflictHunks(mine, await source.readNote(conflict.copy));
  }

  /**
   * Settles a conflict: the merge is written into the note, and the copy goes.
   *
   * The copy is removed rather than left behind, because it *is* the duplicate —
   * kept, it would go on being reported as a conflict for ever, and anyone
   * opening the vault in Obsidian would still see two notes. This is the one
   * file Gneiss deletes, and only once its contents are in the note it came from.
   *
   * The note is re-parsed rather than read back: the merge is exactly what was
   * just written, so the deck catches up without waiting for a full read.
   */
  async resolveConflict(
    conflict: VaultConflict,
    resolutions: readonly Resolution[],
  ): Promise<void> {
    const source = this.source;
    if (!source) return;

    const mine = await source.readNote(conflict.note);
    const merged = mergeNotes(mine, await source.readNote(conflict.copy), resolutions);

    await this.writer.write(conflict.note, () => source.editNote(conflict.note, () => merged));
    await this.writer.write(conflict.copy, () => source.deleteNote(conflict.copy));

    this.seen.delete(conflict.copy);
    this.conflicts.set(conflictsIn(this.seen));

    const rewritten = parseNote(merged, conflict.note);
    this.cards.update((cards) =>
      withNoteReplaced(cards, rewritten, conflict.copy, this.config().tiers, this.seen),
    );
  }

  /** The open vault's own name, which is how state kept on the device is keyed. */
  vaultName(): string {
    return this.source?.vaultName() ?? "";
  }

  /**
   * Sets a note's tier, by rewriting the tag in the note itself.
   *
   * `standard` is the *absence* of a tag, so choosing it removes the override
   * rather than writing one — after which the tag→tier mapping decides again,
   * and the note may well come back as something other than standard. The
   * resolved tier is recomputed here for exactly that reason.
   */
  async setTier(note: string, tier: Tier): Promise<void> {
    const override = tier === "standard" ? undefined : tier;
    this.cards.update((cards) =>
      cards.map((card) =>
        card.note === note ? withOverride(card, override, this.config()) : card,
      ),
    );

    await this.writer.write(note, () => this.source?.editNote(note, (md) => withTier(md, tier)));
    this.cache.save(this.vaultName(), this.config(), this.cards(), this.topics());
  }

  /**
   * Whether a note is being written right now. Asked before handing it to
   * Obsidian: opening a file Gneiss is part-way through rewriting is how the two
   * come to hold different versions, which is a conflict for the vault's sync.
   */
  writing(note: string): boolean {
    return this.writer.writing(note);
  }

  /** Where a note lives in the vault, and the link that opens it in Obsidian. */
  noteLink(card: DeckCard): { folder: string; uri: string } {
    return {
      folder: folderOf(card.note),
      uri: obsidianNoteUri(this.source?.vaultName() ?? "", card.note),
    };
  }

  /** What the interval would become, without committing the grade. */
  preview(card: DeckCard, grade: Grade): ReviewState {
    return schedule(card.review, grade, this.optionsFor(card));
  }

  /**
   * Applies the grade in memory immediately, then persists it. The in-memory
   * update is not rolled back on a write failure: the grade genuinely happened,
   * and losing it would be worse than a note that is briefly out of date.
   */
  async grade(card: DeckCard, grade: Grade): Promise<void> {
    const review = this.preview(card, grade);
    this.replace(card, { ...card, review });
    if (this.reading()) this.gradedWhileReading.set(card.id, review);
    this.cache.save(this.source?.vaultName() ?? "", this.config(), this.cards(), this.topics());

    await this.writer.write(card.note, async () => {
      await this.source?.writeReviewState(card.note, card.front, card.occurrence, review);
      await this.recordReviewDay();
    });
  }

  private replace(card: DeckCard, next: DeckCard): void {
    this.cards.update((cards) =>
      cards.map((existing) => (existing.id === card.id ? next : existing)),
    );
  }

  /** Advances the streak on the first review of a new day, and persists it. */
  private async recordReviewDay(): Promise<void> {
    const config = this.config();
    if (config.lastReviewedOn === this.clock.today()) return;

    await this.saveConfig({
      ...config,
      streak: nextStreak(config.streak, config.lastReviewedOn, this.clock.today()),
      lastReviewedOn: this.clock.today(),
    });
  }

  /**
   * Records that a session was worked through to the end, which is what moves
   * tonight's backup nudge to tomorrow.
   */
  async completeSession(): Promise<void> {
    if (this.sessionDoneToday()) return;

    // Started before it is queued, so the day counts as done at once; queued so
    // the write is known to be in flight until it has landed.
    const saved = this.saveConfig({ ...this.config(), lastSessionOn: this.clock.today() });
    await this.writer.write(CONFIG, () => saved);
    this.syncReminders();
  }

  /**
   * Puts the reminders where the current config and today's progress say they
   * belong.
   *
   * Fire-and-forget: a reminder that could not be scheduled — permission
   * declined, notifications off at the system level — must not stop a review.
   */
  private syncReminders(): void {
    void this.reminders.apply(this.config(), this.sessionDoneToday()).catch(() => undefined);
  }

  private optionsFor(card: DeckCard) {
    return {
      tier: card.tier,
      spread: this.config().spread,
      today: this.clock.today(),
      topicTags: card.topicTags,
      crams: this.config().crams,
    };
  }
}
