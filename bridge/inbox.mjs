// Picks waiting for Claude, shared by the bridge server (writes) and the prompt hook / MCP tools (read and clear).
// One JSON line per pick in ~/.claude/element-picker/inbox.jsonl (ELEMENT_PICKER_DIR to move it).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = process.env.ELEMENT_PICKER_DIR || path.join(os.homedir(), '.claude', 'element-picker');
export const INBOX = path.join(DIR, 'inbox.jsonl');
/** Picks older than this are dropped unread: they belong to a conversation that has moved on. */
const MAX_AGE_MS = 60 * 60 * 1000;

export function add(pick) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.appendFileSync(INBOX, JSON.stringify(pick) + '\n', { mode: 0o600 });
}

/** Take every waiting pick and clear the inbox (rename first, so a pick arriving meanwhile is not lost). */
export function drain() {
  const taken = `${INBOX}.${process.pid}.${Date.now()}`;
  try {
    fs.renameSync(INBOX, taken);
  } catch {
    return [];
  }
  const text = fs.readFileSync(taken, 'utf8');
  fs.rmSync(taken, { force: true });
  const now = Date.now();
  return text
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    })
    .filter((p) => typeof p.text === 'string' && now - p.at < MAX_AGE_MS);
}

export function format(picks) {
  const head =
    picks.length > 1
      ? `The user picked ${picks.length} elements in their browser with the element picker:`
      : 'The user picked this element in their browser with the element picker:';
  const note =
    'Each [UI element] block points at UI: open the Component file and find the element by its classes, attributes or text; ' +
    'Size, Styles, Box and Parent are what is on screen. "Layout changes tried live" lines are edits the user made in the browser ' +
    'and wants made in source. The user\'s message says what to do.';
  return [head, note, ...picks.map((p) => p.text)].join('\n\n');
}
