import { TestBed } from "@angular/core/testing";
import { Capacitor } from "@capacitor/core";

import { parseNote } from "../../vault";

import type { AppIconState } from "./app-icon.plugin";
import { UPDATE_APP_ICON } from "./app-icon.plugin";
import { AppIconService } from "./app-icon.service";
import { today } from "./clock.service";
import { DeckService } from "./deck.service";
import { NoteWriter } from "./note-writer";

const TWO_DUE = "Q1? :: A1\n\nQ2? :: A2\n\n#flashcards/git\n";
const NONE_DUE = "Q1? :: A1\n<!--SR:!2999-01-01,10,250-->\n\n#flashcards/git\n";
const NO_CARDS = "Notes to turn into cards later.\n\n#flashcards/git\n";

/** The service on a platform, before any vault has been read. */
function on(platform: "android" | "web") {
  const updateIcon = vi.fn<(state: AppIconState) => Promise<void>>(() => Promise.resolve());
  vi.spyOn(Capacitor, "getPlatform").mockReturnValue(platform);
  TestBed.configureTestingModule({
    providers: [{ provide: UPDATE_APP_ICON, useValue: updateIcon }],
  });
  const deck = TestBed.inject(DeckService);
  TestBed.inject(AppIconService);
  return { deck, updateIcon };
}

/** The service on an Android phone, once a vault holding one note has been read. */
function started(note = TWO_DUE) {
  const { deck, updateIcon } = on("android");
  deck.setNotes([parseNote(note, "git.md")]);
  TestBed.tick();
  return { deck, updateIcon };
}

describe("AppIconService", () => {
  afterEach(() => vi.restoreAllMocks());

  it("leaves the icon cracked while cards are due, and mends it once the session is finished", async () => {
    const { deck, updateIcon } = started();
    expect(updateIcon).toHaveBeenLastCalledWith({ saving: false });

    await deck.completeSession();
    TestBed.tick();

    expect(updateIcon).toHaveBeenLastCalledWith({ doneOn: today(), saving: false });
  });

  it("mends the icon on a day with nothing due, where there is no session to finish", () => {
    const { deck, updateIcon } = started(NONE_DUE);

    expect(deck.all()).toHaveLength(1);
    expect(deck.sessionDoneToday()).toBe(false);
    expect(updateIcon).toHaveBeenLastCalledWith({ doneOn: today(), saving: false });
  });

  it("leaves the icon cracked while the vault is still being read, even with nothing due so far", () => {
    const { deck, updateIcon } = on("android");

    deck.addNotes([parseNote(NONE_DUE, "git.md")]);
    TestBed.tick();

    expect(deck.all()).toHaveLength(1);
    expect(deck.due()).toHaveLength(0);
    expect(updateIcon).toHaveBeenLastCalledWith({ saving: false });
  });

  it("leaves the icon cracked for a vault without any cards, which has met no goal", () => {
    const { deck, updateIcon } = started(NO_CARDS);

    expect(deck.loaded()).toBe(true);
    expect(deck.all()).toHaveLength(0);
    expect(updateIcon).toHaveBeenLastCalledWith({ saving: false });
  });

  it("sends nothing in the browser, which has no launcher icon to change", async () => {
    const { deck, updateIcon } = on("web");

    await deck.completeSession();
    TestBed.tick();

    expect(deck.sessionDoneToday()).toBe(true);
    expect(updateIcon).not.toHaveBeenCalled();
  });

  it("holds the icon until the last grade has reached its note", async () => {
    const { updateIcon } = started();
    let finishWriting = (): void => undefined;
    const written = TestBed.inject(NoteWriter).write(
      "git.md",
      () => new Promise<void>((resolve) => (finishWriting = resolve)),
    );
    TestBed.tick();
    expect(updateIcon).toHaveBeenLastCalledWith({ saving: true });

    await Promise.resolve();
    finishWriting();
    await written;
    TestBed.tick();

    expect(updateIcon).toHaveBeenLastCalledWith({ saving: false });
  });
});
