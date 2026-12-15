#!/usr/bin/env node
// Tells the user when a newer element-picker is available.
//
// The skill is installed with `git clone`, so "is there an update?" is "is this clone behind its remote?".
// Everything here is plain git against the skill's own remote: no GitHub API, no HTTP, nothing about the user
// or their project leaves the machine. The answer is cached so the prompt hook can read it without waiting
// for the network, and the refresh runs detached in the background.
//
//   node scripts/update-check.mjs            one line for the user, "" when up to date (reads the cache,
//                                            refreshes it in the background when it is stale)
//   node scripts/update-check.mjs --now      refresh first, then report (waits for git)
//   node scripts/update-check.mjs --json     the cache as JSON
//   node scripts/update-check.mjs --refresh  refresh the cache and print nothing (what the background job runs)
//
// Off with ELEMENT_PICKER_NO_UPDATE_CHECK=1. Check interval: ELEMENT_PICKER_UPDATE_INTERVAL hours (default 24).
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CACHE = join(ROOT, '.update-check.json');
const HOURS = Number(process.env.ELEMENT_PICKER_UPDATE_INTERVAL) || 24;
const OFF = process.env.ELEMENT_PICKER_NO_UPDATE_CHECK === '1';

const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const tryGit = (...args) => { try { return git(...args); } catch { return ''; } };
const readCache = () => { try { return JSON.parse(readFileSync(CACHE, 'utf8')); } catch { return {}; } };
const writeCache = (data) => { try { writeFileSync(CACHE, JSON.stringify(data, null, 2) + '\n'); } catch {} };

/** The installed version, or '' before VERSION existed. */
export function localVersion() {
  try { return readFileSync(join(ROOT, 'VERSION'), 'utf8').trim(); } catch { return ''; }
}

/** Ask the remote what it has. Needs the network; takes a second or two. */
export function refresh() {
  const cache = { ...readCache(), checked: Date.now(), behind: 0, local: localVersion() };
  // An install that is not a git clone (a copied folder, a release zip) has no remote to compare against.
  if (!tryGit('rev-parse', '--git-dir')) return writeCache({ ...cache, error: 'not a git clone' }), cache;
  try { git('fetch', '--quiet', '--no-tags'); } catch { return writeCache({ ...cache, error: 'fetch failed' }), cache; }
  // The tracked branch, falling back to the remote's default branch for a clone with no upstream set.
  const upstream = tryGit('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}') || tryGit('rev-parse', '--abbrev-ref', 'origin/HEAD') || 'origin/main';
  const behind = Number(tryGit('rev-list', '--count', `HEAD..${upstream}`)) || 0;
  // `git show` reads the fetched commit, so the new version number costs no extra request.
  const remote = tryGit('show', `${upstream}:VERSION`).trim();
  const next = { checked: cache.checked, behind, local: cache.local, remote, upstream };
  writeCache({ ...next, notified: cache.notified });
  return next;
}

/** Start refresh() in a detached child, so a hook never waits on the network. */
function refreshInBackground() {
  try {
    spawn(process.execPath, [fileURLToPath(import.meta.url), '--refresh'], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

/**
 * What to tell the user, from the cache alone — '' when up to date, unknown, or switched off.
 * Refreshes in the background when the cache is older than the interval.
 * @param {{ once?: boolean }} opts once: return the line only the first time this update is seen.
 */
export function updateNotice({ once = false } = {}) {
  if (OFF) return '';
  const cache = readCache();
  if (!cache.checked || Date.now() - cache.checked > HOURS * 3600e3) refreshInBackground();
  if (!cache.behind) return '';
  const tag = `${cache.remote || ''}@${cache.behind}`;
  if (once && cache.notified === tag) return '';
  if (once) writeCache({ ...cache, notified: tag });
  // An install from before VERSION existed has no local version to show, only the one it can move to.
  const version = !cache.remote || cache.remote === cache.local ? ''
    : cache.local ? ` (v${cache.local} → v${cache.remote})` : ` (v${cache.remote})`;
  const commits = cache.behind === 1 ? '1 new commit' : `${cache.behind} new commits`;
  return `Element picker: update available${version} — ${commits}. Run: git -C ${ROOT} pull`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = process.argv[2] ?? '';
  if (arg === '--refresh') refresh();
  else if (arg === '--json') process.stdout.write(JSON.stringify({ ...readCache(), local: localVersion(), off: OFF }, null, 2) + '\n');
  else {
    if (arg === '--now' && !OFF) refresh();
    const line = updateNotice();
    if (line) process.stdout.write(line + '\n');
    else if (OFF) process.stdout.write('Element picker: update checks are off (ELEMENT_PICKER_NO_UPDATE_CHECK=1).\n');
    else process.stdout.write(`Element picker${localVersion() ? ' v' + localVersion() : ''} is up to date.\n`);
  }
}
