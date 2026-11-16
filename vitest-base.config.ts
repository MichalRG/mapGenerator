import { defineConfig } from 'vitest/config';

// The full-map generation specs share the machine with every other spec; a 15 s default keeps
// unrelated specs from timing out under load without changing any assertion.
export default defineConfig({
  test: {
    testTimeout: 15_000,
  },
});
