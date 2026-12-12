/** Seen once in this browser: the first visit opens it, "Cómo funciona" (in the Ajustes menu) opens it again. */
export const ONBOARDING_KEY = "ulysses.onboarding.v1";

export function onboardingSeen(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === "1";
  } catch {
    return true; // No storage (private mode): never force it on every load.
  }
}

export function setOnboardingSeen(seen: boolean) {
  try {
    if (seen) localStorage.setItem(ONBOARDING_KEY, "1");
    else localStorage.removeItem(ONBOARDING_KEY);
  } catch {
    // Private mode: nothing to remember.
  }
}

/** Back to a first visit for the onboarding only: the agent key and Lace stay as they are. */
export function resetOnboarding() {
  setOnboardingSeen(false);
}
