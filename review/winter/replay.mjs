// Runs the winter scenarios through the v2 campus API in memory. No network, no AWS, no live plan.
// Usage: node review/winter/replay.mjs [checkout that has the winter contract] [--write]
// Any answer that isn't exactly the one in expected.json makes this exit 1.
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApi, loadRegister } from './adapter.mjs';
import { checkClauses, checkFamilies, checkScenarios } from './check.mjs';
import { coverage, reviewed, secondReview } from './report.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const code = resolve(args.find(a => !a.startsWith('--')) ?? process.env.KSH_V2_CHECKOUT ?? join(here, '../..'));
const api = await loadApi(code);
if (!api) {
  console.error(`No winter contract with the bus and break lines in ${code}. They came with #117: pass a checkout of main that has it.`);
  process.exit(2);
}
const register = loadRegister();
const results = await checkScenarios(api, register);
const families = await checkFamilies(api, register);
const lost = [...await checkClauses(api, register), ...families.failures];
for (const r of results) for (const f of r.failures) console.error(`FAIL ${r.case_id}: ${f}`);
for (const f of lost) console.error(`FAIL ${f}`);
if (args.includes('--write')) {
  const cols = ['case_id', 'set', 'observed_action', 'authority', 'verdict', 'known_gap', 'exact_match'];
  writeFileSync(join(here, 'results.csv'), [cols, ...results.map(r => cols.map(c => (c === 'exact_match' ? (r.failures.length ? 'FAIL' : 'PASS') : r[c])))].map(r => r.join(',')).join('\n') + '\n');
  writeFileSync(join(here, 'coverage.csv'), coverage(register));
  if (!reviewed()) writeFileSync(join(here, 'second-review.csv'), secondReview(register));
}
for (const set of ['DEV', 'PROBE']) {
  const rows = results.filter(r => r.set === set), count = v => rows.filter(r => r.verdict === v).length;
  console.log(`${set}: ${rows.length} cases. Actions only: ${count('CORRECT_ACTION')} correct, ${count('CORRECTLY_WITHHELD')} correctly withheld, ${count('UNSUPPORTED_INPUT')} unsupported, ${count('WRONG_CONFIDENT')} wrong confident. Whole answer exact: ${rows.filter(r => !r.failures.length).length}, of which ${rows.filter(r => r.known_gap).length} with a known gap.`);
}
const family = Object.values(register.expected.clauses);
console.log(`Instructions: ${family.filter(Boolean).length} of ${family.length} reach a parent with the right classes, ${lost.length} failures.`);
console.log(`Siblings: ${families.checked} children asked together, ${families.failures.length} differ from being asked alone.`);
process.exitCode = lost.length || results.some(r => r.failures.length) ? 1 : 0;
