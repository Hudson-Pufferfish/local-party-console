/** Returns true when releasing the STATUS button in the lobby should open the pre-flight modal. */
export function shouldOpenStatusModalOnRelease(pressed: boolean, activeView: unknown): boolean {
  return !pressed && activeView === null;
}
