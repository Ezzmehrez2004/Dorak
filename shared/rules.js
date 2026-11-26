/*
 * Business rule numbers shared by the React app (to explain the rules)
 * and the Express server (to enforce them). Change them here only.
 */

// Anti no-show rules (business assumptions, tune after testing with shops).
export const RULES = {
  confirmWhenPeopleAhead: 1, // ask "on my way?" once 1 or fewer people are ahead (2nd in line)
  confirmWindowMinutes: 10, // time to confirm before being moved back
  maxMoveBacks: 2, // moved back this many times -> counted as a no-show
  strikeLimit: 2, // no-shows within the window that trigger a block
  strikeWindowDays: 30,
  blockDays: 7, // walk-in joining blocked for this long after the limit is hit
  maxPriorityWaiting: 2, // at most this many priority customers waiting per barber, so walk-ins aren't bumped endlessly
};

// Phone verification during sign-up.
export const VERIFY = {
  codeLength: 6,
  expiresMinutes: 10,
  maxAttempts: 5,
  resendSeconds: 30,
};
