// Builds one self-contained HTML file of the parent screen that opens from disk with no server
// and no API: web/preview/api.mjs answers from the contract fixtures. For reviewing the design
// and recording the demo only; the hosted page is web/index.html with its own modules.
// Usage: node web/preview/build.mjs [out.html]   (default: Kal-School-Preview.html one level up
// from the repository). Needs esbuild once from npm: npx downloads it on first run.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('..', import.meta.url));
const repo = resolve(web, '..');
const out = resolve(process.argv[2] ?? join(repo, '..', 'Kal-School-Preview.html'));

const work = mkdtempSync(join(tmpdir(), 'ksh-preview-'));
try {
  cpSync(web, join(work, 'web'), { recursive: true, filter: src => !src.includes('.test.') });
  // The preview's API answers from fixtures; ../../src and ../../contracts resolve via links.
  cpSync(join(web, 'preview', 'api.mjs'), join(work, 'web', 'api.js'));
  writeFileSync(join(work, 'web', 'api.js'), readFileSync(join(work, 'web', 'api.js'), 'utf8')
    .replaceAll("'../view.js'", "'./view.js'").replaceAll("'../../", "'../"));
  symlinkSync(join(repo, 'src'), join(work, 'src'));
  symlinkSync(join(repo, 'contracts'), join(work, 'contracts'));

  const bundle = join(work, 'bundle.js');
  execFileSync('npx', ['--yes', 'esbuild@0.28.2', join(work, 'web', 'app.js'), '--bundle', '--format=iife',
    '--target=es2022', '--log-level=warning', `--outfile=${bundle}`], { stdio: 'inherit' });

  const dataUri = (file, type) => `data:${type};base64,${readFileSync(join(web, file)).toString('base64')}`;
  // A literal </script> inside the bundle would end the inline script early.
  const script = readFileSync(bundle, 'utf8').replaceAll('</script', '<\\/script');
  const css = readFileSync(join(web, 'styles.css'), 'utf8');
  // A fixed time for the demo: the page reads ?now= on a local or file:// address only.
  // On the widget alone (?view=widget, e.g. from a phone's Home Screen) it sits under the widget.
  const picker = `<script>(() => { const at = document.getElementById('demo-switch'); if (!at) return;
  const alone = document.documentElement.classList.contains('widget-only');
  const times = [['', 'Live clock'], ['07:35', 'Morning'], ['09:00', 'School hours'], ['14:50', 'Dismissal'], ['19:00', 'Evening']];
  const select = document.createElement('select'); select.className = 'demo-time'; select.setAttribute('aria-label', 'Preview time');
  for (const [value, label] of times) select.append(new Option(label, value));
  select.value = new URLSearchParams(location.search).get('now')?.slice(11, 16) ?? '';
  select.addEventListener('change', () => { const q = new URLSearchParams(location.search); select.value ? q.set('now', '2026-01-21T' + select.value) : q.delete('now'); location.search = q; });
  if (!alone) return at.append(select);
  const label = document.createElement('label'); label.className = 'demo-switch is-widget'; label.append('Replay time ', select);
  document.getElementById('view').append(label); })();</script>`;

  let html = readFileSync(join(web, 'index.html'), 'utf8')
    .replace(/\s*<link rel="modulepreload"[^>]*>/g, '')
    .replace(/\s*<link rel="manifest"[^>]*>/, '\n  <meta name="apple-mobile-web-app-capable" content="yes">\n  <meta name="mobile-web-app-capable" content="yes">\n  <meta name="apple-mobile-web-app-title" content="Kal School">')
    .replace(/<link rel="stylesheet" href="styles.css">/, () => `<style>${css}</style>`)
    .replace(/<script type="module" src="app.js"><\/script>/, '')
    .replace(/href="img\/favicon.svg"/, `href="${dataUri('img/favicon.svg', 'image/svg+xml')}"`)
    .replace(/href="img\/apple-touch-icon.png"/, `href="${dataUri('img/apple-touch-icon.png', 'image/png')}"`)
    .replaceAll('src="img/logo.svg"', `src="${dataUri('img/logo.svg', 'image/svg+xml')}"`)
    .replace('</header>', '<div id="demo-switch" class="demo-switch"></div></header>')
    .replace('</body>', () => `<script>${script}</script>${picker}</body>`);
  writeFileSync(out, html);
  console.log(`Preview | ${out}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
