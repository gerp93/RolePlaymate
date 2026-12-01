import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Every channel the renderer can invoke must have a handler in the main process. A handler lost in a
// merge makes the invoke reject, and the page waiting on it hangs (v0.0.100 lost the conversation
// handlers and the chat sat on "Checking Ollama..." forever).
const mainDir = fs.existsSync(path.join(process.cwd(), 'src', 'main'))
  ? path.join(process.cwd(), 'src', 'main')
  : path.resolve(__dirname, '..', '..', 'src', 'main');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) out.push(full);
  }
  return out;
}

function matches(re: RegExp, text: string): string[] {
  return [...text.matchAll(re)].map((m) => m[1]);
}

test('every channel invoked by a preload script has an ipcMain handler', () => {
  const invoked = new Set<string>();
  for (const preload of ['preload.ts', 'unlockPreload.ts']) {
    const file = path.join(mainDir, preload);
    if (!fs.existsSync(file)) continue;
    for (const c of matches(/ipcRenderer\s*\.invoke\(\s*['"`]([^'"`]+)['"`]/g, fs.readFileSync(file, 'utf8'))) invoked.add(c);
  }
  assert.ok(invoked.size > 50, `expected many invoked channels, found ${invoked.size}`);

  const handled = new Set<string>();
  for (const file of sourceFiles(mainDir)) {
    if (/preload\.ts$/i.test(file)) continue;
    for (const c of matches(/ipcMain\s*\.handle\(\s*['"`]([^'"`]+)['"`]/g, fs.readFileSync(file, 'utf8'))) handled.add(c);
  }

  const missing = [...invoked].filter((c) => !handled.has(c)).sort();
  assert.deepEqual(missing, [], `Channels invoked by the renderer with no ipcMain.handle:\n  ${missing.join('\n  ')}`);
});
