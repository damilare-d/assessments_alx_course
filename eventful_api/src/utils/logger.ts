/* Tiny logger: silent during tests so test output stays readable. */
const silent = process.env.NODE_ENV === 'test';

export const logger = {
  info: (...args: unknown[]) => {
    if (!silent) console.log(...args);
  },
  error: (...args: unknown[]) => {
    if (!silent) console.error(...args);
  },
};
