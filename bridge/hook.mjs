#!/usr/bin/env node
// Claude Code UserPromptSubmit hook: adds elements picked in the browser since the last message to the prompt,
// so "make this wider" just works after a pick. Register in ~/.claude/settings.json (see README).
import { readFileSync } from 'node:fs';
import { drain, format } from './inbox.mjs';
import { updateNotice } from '../scripts/update-check.mjs';

// The prompt Claude Code sends on stdin: picks the user already pasted into it are not added a second time.
let prompt = '';
try {
  prompt = JSON.parse(readFileSync(0, 'utf8')).prompt ?? '';
} catch {}
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const pasted = squash(prompt);
const picks = drain().filter((p) => !pasted.includes(squash(p.text)));

// systemMessage: visible lines for the user — the picks themselves go to Claude as hidden context.
const lines = [];
if (picks.length) {
  const names = picks.map((p) => /^Component: ([^\n—]+)/m.exec(p.text)?.[1].trim() ?? /^Path: (?:.* > )?([^\n]+)/m.exec(p.text)?.[1] ?? 'element');
  lines.push(`Element picker: attached ${picks.length > 1 ? `${picks.length} picks` : 'pick'} (${names.join(', ')})`);
}
// Said once per new version, from a cache the check refreshes in the background: this never waits on the network.
try {
  const notice = updateNotice({ once: true });
  if (notice) lines.push(notice);
} catch {}

if (lines.length) {
  process.stdout.write(
    JSON.stringify({
      systemMessage: lines.join('\n'),
      ...(picks.length ? { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: format(picks) } } : {}),
    }),
  );
}
