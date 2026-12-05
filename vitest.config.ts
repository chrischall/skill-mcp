import { defineFleetConfig } from '@chrischall/mcp-utils/test/vitest';

// The fleet preset excludes `.claude/**` (each agent worktree is a full copy
// of the repo) on top of vitest's defaults. Coverage keeps the repo's old
// reporters and sets no thresholds, as before.
export default defineFleetConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
    },
  },
});
