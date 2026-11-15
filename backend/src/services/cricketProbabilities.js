export const HAND_CRICKET_NUMBERS = [1, 2, 3, 4, 5, 6];

export const HAND_CRICKET_RESULTS = [
  "ONE",
  "TWO",
  "THREE",
  "FOUR",
  "FIVE",
  "SIX",
  "WICKET",
];

export function isValidHandNumber(value) {
  return Number.isInteger(value) && HAND_CRICKET_NUMBERS.includes(value);
}

export function mapRunsToResult(runs) {
  if (!Number.isInteger(runs) || runs < 0 || runs > 6) {
    throw new Error("Runs must be an integer from 0 to 6.");
  }

  const resultsByRuns = {
    0: "WICKET",
    1: "ONE",
    2: "TWO",
    3: "THREE",
    4: "FOUR",
    5: "FIVE",
    6: "SIX",
  };

  return resultsByRuns[runs] ?? "WICKET";
}

export default {
  HAND_CRICKET_NUMBERS,
  HAND_CRICKET_RESULTS,
  isValidHandNumber,
  mapRunsToResult,
};
