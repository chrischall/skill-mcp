/**
 * The owner's grant — `MCP_SKILL_RUN`, and why it can only narrow.
 *
 * docs/SKILL-MCP.md §7 is unambiguous about where the authority lives: *"A
 * skill's own declaration narrows; it never grants."* The registration stores
 * the intersection of the declaration with what the owner ticked, and the row
 * is the authority afterwards. What §7 does not specify — SKILL-1's brief names
 * only `MCP_SKILLS_PATH` — is the CHANNEL that carries that row to the child.
 *
 * So this adapter reads an optional `MCP_SKILL_RUN` (a JSON array of
 * `{skill, script, env?}`) and gives it exactly one property, which is what
 * makes an unspecified channel safe to add ahead of the write path:
 *
 *   **It can only ever NARROW.** A row naming a script the skill did not
 *   declare grants nothing (and is reported); a row naming a variable the
 *   script did not ask for grants nothing. The widest this adapter is ever is
 *   the declaration itself.
 *
 * What an ABSENT variable means is decided one layer up, in `config.ts`, and it
 * is not the same answer everywhere: when a host injected the roots
 * (`MCP_SKILLS_PATH`) an absent grant is the EMPTY grant, because §7's "empty by
 * default" is about a registration and there is one behind that child; a
 * standalone `SKILLS_DIR` run has no registration and no owner but the person at
 * the terminal, so the declaration stands. This module is the mechanism either
 * way — it never decides which default applies.
 *
 * That direction matters because `MCP_SKILLS_PATH` is reserved on the
 * registration and this name is not (docs/SKILL-MCP.md §12 carries that
 * residual for the plain `env` record). A variable that could only reduce what
 * runs is not a hole even in the hands of the owner who could already edit the
 * registration.
 */
import { isRecord, messageOf } from '@chrischall/mcp-utils';
import { basename } from 'node:path';
import type { Catalog, DiscoveryProblem } from './discovery.js';
import type { RunDeclaration } from './frontmatter.js';

/** A grant that could not be read. Refused rather than treated as absent. */
export class GrantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GrantError';
  }
}

/** One (skill, script) pair the owner accepted, with the variables they ticked. */
export interface GrantEntry {
  skill: string;
  script: string;
  /** Omitted means "no variables" — an empty grant, which is the ordinary case. */
  env?: string[];
}

/** The whole grant. An empty `entries` list means the registration executes nothing. */
export interface Grant {
  entries: GrantEntry[];
}

/**
 * Parse `MCP_SKILL_RUN`. `undefined` when unset or blank; throws
 * {@link GrantError} when it is set to something unreadable — a malformed grant
 * must never be mistaken for an absent one, since those mean opposite things
 * (nothing runs vs. everything declared runs).
 */
export function parseGrant(raw: string | undefined): Grant | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new GrantError(
      `MCP_SKILL_RUN is not valid JSON: ${messageOf(err)}`,
    );
  }
  if (!Array.isArray(parsed)) {
    throw new GrantError('MCP_SKILL_RUN must be a JSON array of {skill, script, env?} objects');
  }

  const entries: GrantEntry[] = parsed.map((entry, index) => {
    if (!isRecord(entry)) throw new GrantError(`MCP_SKILL_RUN[${index}] is not an object`);
    const { skill, script } = entry;
    if (typeof skill !== 'string' || skill === '') {
      throw new GrantError(`MCP_SKILL_RUN[${index}] has no "skill"`);
    }
    if (typeof script !== 'string' || script === '') {
      throw new GrantError(`MCP_SKILL_RUN[${index}] has no "script"`);
    }
    let env: string[] | undefined;
    if (entry.env !== undefined) {
      if (!Array.isArray(entry.env) || entry.env.some((n) => typeof n !== 'string')) {
        throw new GrantError(`MCP_SKILL_RUN[${index}] has a non-string "env" entry`);
      }
      env = entry.env as string[];
    }
    return { skill, script, ...(env !== undefined ? { env } : {}) };
  });

  return { entries };
}

/**
 * Intersect every skill's declared scripts with the grant, returning a catalog
 * whose `scripts` are what may actually run. The DECLARATION is left intact so
 * `skill_list` can still show what the skill offers and what was not granted.
 *
 * The grant is keyed on the skill's DIRECTORY name (docs/SKILL-MCP.md §2.1's
 * uniqueness rule), never on anything a skill's own frontmatter can choose: a
 * bundle that could pick which grant it matched would claim its neighbour's
 * name and be handed the neighbour's script AND the neighbour's environment,
 * which is §7's authority inversion one hop over.
 */
export function applyGrant(catalog: Catalog, grant: Grant | undefined): Catalog {
  if (!grant) return catalog;

  const problems: DiscoveryProblem[] = [...catalog.problems];
  // NUL-separated, and written as the ESCAPE `\0` rather than a literal NUL
  // byte: a raw NUL in a source file makes git treat that file as BINARY, and
  // this module shipped in its own first commit as `Bin 5859 -> 6511 bytes` —
  // no diff at all, on the one file where the owner's authority is intersected.
  //
  // The separator itself is load-bearing. A script path MAY contain a space
  // (`relativePathProblem` refuses only whitespace-ONLY segments), so a space
  // would make `{skill:"a", script:"b c"}` and `{skill:"a b", script:"c"}` one
  // key — and what sits on the other side of that collision is a grant, so the
  // wrong pair matching hands a script the environment the owner ticked for a
  // DIFFERENT one. A NUL can appear in neither half (`relativePathProblem`
  // refuses it outright), which is what makes this key unambiguous on its own
  // terms rather than by depending on discovery's NAME regex in another file.
  const byPair = new Map<string, GrantEntry>();
  for (const entry of grant.entries) byPair.set(`${entry.skill}\0${entry.script}`, entry);

  const skills = catalog.skills.map((skill) => {
    const scripts: RunDeclaration[] = [];
    // The DIRECTORY name, read off the path rather than off `name`. The two
    // hold the same value (discovery.ts serves a skill under its directory
    // name); this is the second line under that rule.
    const skillKey = basename(skill.dir);
    for (const declared of skill.declaration.run) {
      const granted = byPair.get(`${skillKey}\0${declared.script}`);
      if (!granted) continue;
      byPair.delete(`${skillKey}\0${declared.script}`);
      scripts.push({
        ...declared,
        // Intersection, never a union: a grant may not add a variable the
        // script did not ask for, and a declaration may not add one the owner
        // did not tick.
        env: declared.env.filter((name) => (granted.env ?? []).includes(name)),
      });
    }
    return { ...skill, scripts };
  });

  for (const leftover of byPair.values()) {
    problems.push({
      path: leftover.skill,
      reason: 'grant',
      detail: `the registration grants "${leftover.script}" for skill "${leftover.skill}", which that skill does not declare as runnable — nothing is granted by it`,
    });
  }

  return { ...catalog, skills, problems };
}
