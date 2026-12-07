/**
 * تست واحد P2-2 — shouldApplyRemote (منطق همگام‌سازی بوم، بدون سرور).
 * transpile داخل پروسه با typescript (devDependency) و اجرا روی جدول حقیقت.
 * اجرا: node .test-step7-unit.mjs
 */
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';

const root = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(root, 'src/web/canvasSync.ts'), 'utf8');
const { outputText } = ts.transpileModule(src, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
});
const dir = mkdtempSync(join(tmpdir(), 'unit7-'));
const file = join(dir, 'canvasSync.js');
writeFileSync(file, outputText);
const { shouldApplyRemote } = await import(pathToFileURL(file).href);

// جدول حقیقت سند گام ۷: [remote, lastApplied, dirty, saving, انتظار]
const table = [
  ['2026-01-02T00:00:00.000Z', '2026-01-01T00:00:00.000Z', false, false, true, 'remote جدیدتر، تمیز، ذخیره‌نشده → اعمال'],
  ['2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z', false, false, false, 'remote کهنه‌تر از اعمال‌شده → رد'],
  ['2026-01-03T00:00:00.000Z', '2026-01-01T00:00:00.000Z', true, false, false, 'dirty → رد'],
  ['2026-01-03T00:00:00.000Z', '2026-01-01T00:00:00.000Z', false, true, false, 'saving → رد'],
  ['2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z', false, false, false, 'مساوی → کار بی‌ثمر'],
];
let fail = 0;
for (const [remote, last, dirty, saving, expected, label] of table) {
  try {
    assert.equal(shouldApplyRemote(remote, last, dirty, saving), expected, label);
    console.log(`  PASS: ${label}`);
  } catch (err) {
    fail += 1;
    console.log(`  FAIL: ${label} — ${err.message}`);
  }
}
console.log(`unit: ${table.length - fail}/${table.length} PASS — shouldApplyRemote`);
process.exit(fail ? 1 : 0);
