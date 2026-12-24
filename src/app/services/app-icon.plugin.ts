import { InjectionToken } from "@angular/core";
import { registerPlugin } from "@capacitor/core";

export interface AppIconState {
  /**
   * The local day (`YYYY-MM-DD`) the goal was met, once it has been. The icon is
   * whole for that day and cracks again on its own afterwards.
   */
  readonly doneOn?: string;
  /** Whether the vault is being written to, which holds the icon as it is. */
  readonly saving: boolean;
}

/**
 * The native half of the launcher icon, implemented in
 * `android/app/src/main/java/com/gneiss/app/AppIconPlugin.kt`.
 */
interface AppIconPlugin {
  update(state: AppIconState): Promise<void>;
}

const AppIcon = registerPlugin<AppIconPlugin>("AppIcon");

/**
 * Tells the native side what the icon depends on.
 *
 * A token rather than the plugin itself, so a test can stand in for the device
 * without mocking `@capacitor/core`, which the specs share.
 */
export const UPDATE_APP_ICON = new InjectionToken<(state: AppIconState) => Promise<void>>(
  "UPDATE_APP_ICON",
  { providedIn: "root", factory: () => (state) => AppIcon.update(state) },
);
