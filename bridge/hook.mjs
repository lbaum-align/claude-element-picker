#!/usr/bin/env node
// Claude Code UserPromptSubmit hook: adds elements picked in the browser since the last message to the prompt,
// so "make this wider" just works after a pick. Register in ~/.claude/settings.json (see README).
import { readFileSync } from 'node:fs';
import { drain, format } from './inbox.mjs';

// The prompt Claude Code sends on stdin: picks the user already pasted into it are not added a second time.
let prompt = '';
try {
  prompt = JSON.parse(readFileSync(0, 'utf8')).prompt ?? '';
} catch {}
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const pasted = squash(prompt);
const picks = drain().filter((p) => !pasted.includes(squash(p.text)));
if (picks.length) {
  // systemMessage: a visible line for the user — the picks themselves go to Claude as hidden context.
  const names = picks.map((p) => /^Component: ([^\n—]+)/m.exec(p.text)?.[1].trim() ?? /^Path: (?:.* > )?([^\n]+)/m.exec(p.text)?.[1] ?? 'element');
  process.stdout.write(
    JSON.stringify({
      systemMessage: `Element picker: attached ${picks.length > 1 ? `${picks.length} picks` : 'pick'} (${names.join(', ')})`,
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: format(picks) },
    }),
  );
}
