import { defineConfig } from 'vitest/config';

// Agent worktrees live under .claude/ – never collect their tests. The Companion
// module (companion/) runs its own: npm run companion:test. vendor/ holds checked-out sources
// (camera bridge, DeckLink SDK) with their own tests.
// LZS_PTP_MONITOR=0: a bridge started in a test does not keep a PTP monitor on the test machine's network (#239)
export default defineConfig({ test: { env: { LZS_PTP_MONITOR: '0' }, exclude: ['node_modules/**', 'dist/**', '.claude/**', 'release/**', 'companion/**', 'e2e/**', 'vendor/**'] } });
