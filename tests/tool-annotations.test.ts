/**
 * Every tool's annotations, read off the SERVED surface (the built bundle's
 * tools/list) rather than a hand-kept list — a new tool that forgets to
 * classify itself fails here instead of publishing silence. The fleet rules
 * (explicit boolean readOnlyHint / openWorldHint, a destructiveHint on every
 * write, no destructive or non-idempotent reads) are the shared kit's.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { annotationProblems, listBundleTools, type ListedTool } from '@chrischall/mcp-utils/test';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let tools: ListedTool[] = [];

beforeAll(async () => {
  tools = await listBundleTools({ root: ROOT });
}, 120_000);

describe('every tool is annotated truthfully', () => {
  it('covers the full surface (guards against the meta-test going blind)', () => {
    expect(tools.map((t) => t.name).sort()).toEqual(['skill_file', 'skill_list', 'skill_load', 'skill_run']);
  });

  it('meets the fleet annotation rules', () => {
    expect(annotationProblems(tools)).toEqual([]);
  });

  it('marks the local file reads closed-world and skill_run open-world', () => {
    const ann = Object.fromEntries(tools.map((t) => [t.name, t.annotations ?? {}]));
    // list/load/file only read the skill directories on local disk.
    for (const name of ['skill_list', 'skill_load', 'skill_file']) {
      expect(ann[name]?.openWorldHint, name).toBe(false);
    }
    // A declared script is opaque to this adapter by construction and may
    // reach anything — same reasoning as its destructiveHint.
    expect(ann['skill_run']).toMatchObject({ readOnlyHint: false, destructiveHint: true, openWorldHint: true });
  });
});
