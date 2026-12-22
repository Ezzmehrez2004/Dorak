/*
 * Business rule numbers shared by the React app (to explain the rules)
 * and the Express server (to enforce them). Change them here only.
 */

/*
 * ARCHIVED, not deleted. Set one to true to bring it back everywhere. Their
 * tests still run with them on, so they keep working while hidden.
 */
export const FEATURES = {
  priority: false, // pay to go ahead of the line
  push: false, // browser notifications; the barber sends a WhatsApp message instead
  autoMoveBack: false, // no answer in time moves you back; now the barber decides
};

// Anti no-show rules (business assumptions, tune after testing with shops).
export const RULES = {
  confirmWhenPeopleAhead: 1, // ask "on my way?" once 1 or fewer people are ahead (2nd in line)
  confirmWindowMinutes: 10, // time to confirm before being moved back
  maxMoveBacks: 2, // moved back this many times -> counted as a no-show
  strikeLimit: 2, // no-shows within the window that trigger a block
  strikeWindowDays: 30,
  blockDays: 7, // walk-in joining blocked for this long after the limit is hit
  chairOverdueMinutes: 20, // this long past a service's usual time: the shown wait can't be trusted
  chairLeftoverHours: 5, // still "in the chair" after this long: the barber forgot, close it
  waitingLeftoverHours: 12, // still waiting after this long: left over from yesterday
  maxPriorityWaiting: 2, // at most this many priority customers waiting per barber, so walk-ins aren't bumped endlessly
};

// Phone verification during sign-up.
export const VERIFY = {
  codeLength: 6,
  expiresMinutes: 10,
  maxAttempts: 5,
  resendSeconds: 30,
};
