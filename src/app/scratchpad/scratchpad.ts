import {
  Component,
  Injector,
  afterNextRender,
  inject,
  input,
  model,
  viewChild,
} from "@angular/core";
import type { ElementRef } from "@angular/core";
import { FormsModule } from "@angular/forms";

/**
 * Somewhere to reason a hard card out before turning it over.
 *
 * Recall is the point of a review, and some answers — a command with three
 * flags, a chain of reasoning — are easier to recall honestly when written down
 * first. Writing them also makes the comparison fair: with the answer showing,
 * it is too easy to decide that was what you meant.
 *
 * Never saved. It is not part of the card and never reaches the vault: the
 * screen holding it clears it for each new card, and it is gone when the review
 * ends. Presentational, like the card editor — the text and whether it is open
 * belong to whoever shows it, so they survive the move from question to answer.
 */
@Component({
  selector: "gn-scratchpad",
  imports: [FormsModule],
  templateUrl: "./scratchpad.html",
  styleUrl: "./scratchpad.scss",
})
export class Scratchpad {
  readonly text = model("");
  readonly open = model(false);
  /**
   * The answer is showing: what was written is kept for comparison, no longer
   * edited. Changing it now would be answering with the answer in view.
   */
  readonly frozen = input(false);

  private readonly injector = inject(Injector);
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>("field");

  /**
   * Opening it is asking to write, so the cursor goes straight in. Only then:
   * a pad left open carries over to the next card, and focusing it on arrival
   * would raise a phone's keyboard over every card, easy ones included.
   */
  protected start(): void {
    this.open.set(true);
    afterNextRender(() => this.field()?.nativeElement.focus(), { injector: this.injector });
  }
}
