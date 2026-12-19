/**
 * Flexible reminder durations.
 *
 * Accepts a number of minutes (e.g. 90) or a human string such as
 * "30m", "2h", "1d", "1w", "3 days", "1 week", "45 minutes".
 * Returns the duration in minutes.
 */
const UNIT_MINUTES: Record<string, number> = {
  m: 1, min: 1, mins: 1, minute: 1, minutes: 1,
  h: 60, hr: 60, hrs: 60, hour: 60, hours: 60,
  d: 1440, day: 1440, days: 1440,
  w: 10080, wk: 10080, wks: 10080, week: 10080, weeks: 10080,
};

export const MAX_REMINDER_MINUTES = 60 * 24 * 90; // 90 days

export function parseDuration(input: string | number): number {
  let minutes: number;
  if (typeof input === 'number') {
    minutes = input;
  } else {
    const match = input.trim().toLowerCase().match(/^(\d+)\s*([a-z]+)$/);
    if (!match) throw new Error(`Invalid duration "${input}". Use e.g. 30m, 2h, 1d, 1w`);
    const unit = UNIT_MINUTES[match[2]];
    if (!unit) throw new Error(`Unknown duration unit "${match[2]}"`);
    minutes = Number(match[1]) * unit;
  }
  if (!Number.isInteger(minutes) || minutes <= 0) {
    throw new Error('Duration must be a positive whole number of minutes');
  }
  if (minutes > MAX_REMINDER_MINUTES) throw new Error('Duration cannot be more than 90 days');
  return minutes;
}

/** 1440 -> "1 day", 10080 -> "1 week", 90 -> "90 minutes". */
export function formatDuration(minutes: number): string {
  const units: [number, string][] = [
    [10080, 'week'],
    [1440, 'day'],
    [60, 'hour'],
    [1, 'minute'],
  ];
  for (const [size, name] of units) {
    if (minutes % size === 0) {
      const n = minutes / size;
      return `${n} ${name}${n === 1 ? '' : 's'}`;
    }
  }
  return `${minutes} minutes`;
}
