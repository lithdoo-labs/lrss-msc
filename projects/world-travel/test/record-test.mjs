import test from 'node:test';

// The same assertion runs against frozen records and WZ output. Keep the
// selector tied to the required input, independent of the scenario title.
export function recordTest(key) {
  return (name, fn) => test(`${name} [record:${key}]`, {
    skip: !process.env[key] && `requires ${key}`,
  }, fn);
}
