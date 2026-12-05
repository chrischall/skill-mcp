/**
 * Boot the REAL built artifacts.
 *
 * The handshake half is the fleet's shared suite: the npm bin `dist/index.js`
 * boots WITH `node_modules`, and `dist/bundle.js` — copied alone into a temp
 * directory — boots WITHOUT them, the `.mcpb` runtime where an eager import of
 * an esbuild-`--external` dependency throws `ERR_MODULE_NOT_FOUND` before
 * `initialize`. The tool count is a floor, never exact: PR CI runs the branch
 * merged with `main`.
 *
 * What stays here is this server's own contract, which needs a real
 * `tools/call` against the built files: the default `SKILLS_DIR` resolves
 * against the BUILT file's location (`dist/../skills`), so only the artifacts
 * prove the bundled example skill is what a bare run serves.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, cp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { defineServerBootSuite, ensureBuilt, parseToolResult } from '@chrischall/mcp-utils/test';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

defineServerBootSuite({
  root: ROOT,
  minTools: 4,
  mustInclude: ['skill_list', 'skill_load', 'skill_file', 'skill_run'],
});

interface SkillListBody {
  rootsFrom: string;
  skills: { name: string; executable: boolean; scripts: { script: string }[] }[];
}

/** Spawn `entry`, call `skill_list` over a real stdio client, and close. */
async function callSkillList(entry: string, cwd: string, env: Record<string, string>): Promise<SkillListBody> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    cwd,
    env: { ...(process.env as Record<string, string>), ...env },
    stderr: 'ignore',
  });
  const client = new Client({ name: 'boot-test', version: '0' });
  await client.connect(transport);
  try {
    const result = await client.callTool({ name: 'skill_list', arguments: {} });
    return parseToolResult<SkillListBody>(result as Parameters<typeof parseToolResult>[0]);
  } finally {
    await client.close();
  }
}

let sandbox = '';

beforeAll(async () => {
  ensureBuilt(ROOT);
  sandbox = await mkdtemp(join(tmpdir(), 'skill-boot-'));
  // The .mcpb layout: the bundle under dist/, a package.json declaring ESM,
  // the skills directory beside dist/ — and NO node_modules.
  await cp(join(ROOT, 'dist', 'bundle.js'), join(sandbox, 'dist', 'bundle.js'), { recursive: true });
  await writeFile(join(sandbox, 'package.json'), JSON.stringify({ type: 'module' }));
  await cp(join(ROOT, 'skills'), join(sandbox, 'skills'), { recursive: true });
}, 120_000);

afterAll(async () => {
  if (sandbox) await rm(sandbox, { recursive: true, force: true });
});

describe('the built artifacts serve the bundled example skill', () => {
  it('dist/bundle.js (no node_modules) serves it through a real tool call, by default', async () => {
    const body = await callSkillList(join(sandbox, 'dist', 'bundle.js'), sandbox, {});
    expect(body.rootsFrom).toBe('default');
    const demo = body.skills.find((s) => s.name === 'skill-mcp-demo');
    expect(demo?.executable).toBe(true);
    expect(demo?.scripts.map((s) => s.script)).toEqual(['scripts/report.js']);
  }, 40_000);

  it("dist/index.js defaults to the package's own skills/ directory", async () => {
    const body = await callSkillList(join(ROOT, 'dist', 'index.js'), ROOT, {});
    expect(body.rootsFrom).toBe('default');
    expect(body.skills.map((s) => s.name)).toContain('skill-mcp-demo');
  }, 40_000);
});
