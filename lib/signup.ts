/**
 * Open sign-up (supabase/open-signup.sql). The admin can let new sign-ups in without waiting for
 * approval, and give them a free membership up to a date. Off by default, so the approval flow
 * stays exactly as it was until an admin turns this on.
 */
export type SignupSettings = {
  /** New accounts are approved the moment they sign up. */
  autoApprove: boolean;
  /** New accounts get a free membership up to this moment, while it is in the future. */
  freeMembershipUntil: string | null;
};

export const CLOSED_SIGNUP: SignupSettings = { autoApprove: false, freeMembershipUntil: null };

/** What a new sign-up gets right now. */
export function signupOffer(s: SignupSettings, now: Date): { instant: boolean; freeUntil: Date | null } {
  const until = s.freeMembershipUntil ? new Date(s.freeMembershipUntil) : null;
  return { instant: s.autoApprove, freeUntil: until && until > now ? until : null };
}

/** Checks the admin's form. `freeUntil` is the end of the chosen day in club time, or null when the box is empty. */
export function parseSignup(input: { autoApprove: boolean; freeUntil: Date | null; rawDate: string }, now: Date): SignupSettings | string {
  if (input.rawDate.trim() && !input.freeUntil) return "Pick a real date for the free membership, or leave it empty.";
  if (input.freeUntil && input.freeUntil <= now) return "The free membership date has to be in the future. Leave it empty for no free time.";
  return { autoApprove: input.autoApprove, freeMembershipUntil: input.freeUntil?.toISOString() ?? null };
}
