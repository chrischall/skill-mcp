/**
 * Packaging invariants that otherwise only fail once a tag exists.
 *
 * The fleet-wide checks are the shared kit's: `repository.url` for npm
 * provenance, public access for a scoped package, `files` carrying `dist`,
 * `skills` and `mint.yaml`, one bin, plugin.json's `mcpServers`, `.mcp.json`
 * launching `npx -y <package>` (never the gitignored `dist/`), server.json's
 * 100-char description cap and schema date, the manifest schema, the manifest
 * tool roster, and every version-bearing file registered with release-please.
 *
 * What stays below is this repo's own: the name split. Unscoped `skill-mcp` is
 * taken on npm, so the PACKAGE is scoped — and only the npm-publish identity
 * takes the scope. The bin, the registry name and the plugin name stay
 * unscoped so the whole identity is one word.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkManifestRoster,
  checkPackaging,
  checkReleaseFiles,
  listRegisteredTools,
} from '@chrischall/mcp-utils/test';
import { createDeps } from '../src/deps.js';
import { registerSkillTools } from '../src/tools/skills.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) as Record<string, unknown>;

const pkg = read('package.json');
const serverJson = read('server.json');
const plugin = read('.claude-plugin/plugin.json');

describe('fleet packaging contract', () => {
  it('package.json, plugin, .mcp.json, server.json and manifest.json pass checkPackaging', () => {
    expect(checkPackaging({ root: ROOT })).toEqual([]);
  });

  it('every version-bearing file is registered with release-please and agrees', () => {
    expect(checkReleaseFiles({ root: ROOT, versionFiles: ['src/version.ts'] })).toEqual([]);
  });

  it("manifest.json's tool roster equals the registered roster, and README names every tool", async () => {
    const deps = await createDeps({ SKILLS_DIR: join(ROOT, 'skills') });
    const registered = await listRegisteredTools((server) => registerSkillTools(server, deps));
    expect(checkManifestRoster({ root: ROOT, registered, readme: true, prefix: 'skill' })).toEqual([]);
  });
});

describe('the scoped / unscoped name split', () => {
  it('is published under the scope', () => {
    expect(pkg.name).toBe('@chrischall/skill-mcp');
  });

  it('keeps the bin, the registry name and the plugin name UNSCOPED', () => {
    expect(Object.keys(pkg.bin as object)).toEqual(['skill-mcp']);
    expect(pkg.mcpName).toBe('io.github.chrischall/skill-mcp');
    expect(serverJson.name).toBe('io.github.chrischall/skill-mcp');
    expect(plugin.name).toBe('skill-mcp');
  });

  it('points its single bin at dist/index.js, which tsconfig rootDir makes true', () => {
    expect((pkg.bin as Record<string, string>)['skill-mcp']).toBe('dist/index.js');
  });
});
