// Why? and the source lines: every notice line behind what the parent reads (#60).
// Evidence always comes from the revision the parent is looking at.
import * as copy from './copy.js';
import { school } from './family.js';
import { fetchJson } from './api.js';
import { describeEvidence, fill, mainLine, validateEvidence } from './view.js';
import { h } from './dom.js';

const $ = id => document.getElementById(id);
const sheet = $('why');
const sources = new Map(); // `${revision}/${clauseId}` -> Promise<evidence record>

export const whyButton = (name, fact, revision) => h('button', {
  type: 'button', class: 'why', 'aria-label': `${copy.ui.why} ${name}, ${fact.label}`, onclick: () => openWhy(name, fact, revision),
}, copy.ui.why);

// One compact line per source under a fact, with the original one tap away. Notices that
// disagree list each side. A source that fails to load is left out; Why? can still retry it.
export function sourceLines(fact, revision) {
  const box = h('span', { class: 'src-lines' });
  Promise.allSettled(fact.evidence.map(id => evidence(revision, id))).then(results => {
    box.replaceChildren(...results.filter(r => r.status === 'fulfilled').map(({ value }) => {
      const source = describeEvidence(value);
      return h('span', { class: 'src-line' },
        h('span', { class: 'src-kind' }, source.kind), ' · ', source.line,
        source.url && [' · ', h('a', {
          href: source.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': fill(copy.sources.openLabel, { date: source.date }),
        }, copy.sources.open, h('span', { 'aria-hidden': 'true' }, ' ↗'))]);
    }));
  });
  return box;
}

// One request per notice line and revision, shared by every Why?.
function evidence(revision, id) {
  const key = `${revision}/${id}`;
  if (!sources.has(key)) {
    const pending = fetchJson(`/revisions/${revision}/evidence/${encodeURIComponent(id)}`).then(r => validateEvidence(r.body, id));
    pending.catch(() => sources.delete(key));
    sources.set(key, pending);
  }
  return sources.get(key);
}

// Evidence always comes from the revision the parent is looking at.
export function openWhy(name, fact, revision) {
  // Keep the caution with the line, so the sheet never reads more definite than the card.
  $('why-context').textContent = `${name} · ${fact.label}: ${mainLine(fact)}`;
  $('why-sources').replaceChildren(...fact.evidence.map(id => {
    // Each source has its own status line, so a failure is announced with the source it belongs to.
    const slot = h('section', { class: 'source' },
      h('p', { class: 'src-status visually-hidden', role: 'status' }),
      h('div', { class: 'src-body' }));
    loadSource(slot, id, revision);
    return slot;
  }));
  sheet.showModal();
}

async function loadSource(slot, id, revision) {
  const status = slot.querySelector('.src-status');
  const body = slot.querySelector('.src-body');
  status.textContent = '';
  slot.setAttribute('aria-busy', 'true');
  body.replaceChildren(h('p', { class: 'loading' }, copy.evidence.loading));
  try {
    const source = describeEvidence(await evidence(revision, id));
    body.replaceChildren(...[
      h('p', { class: 'src-title' }, source.title),
      h('p', { class: 'src-where' }, source.where),
      h('p', { class: 'src-summary' }, h('span', { class: 'src-label' }, copy.evidence.summaryLabel), ' ', source.summary),
      source.url && h('a', { class: 'btn', href: source.url, target: '_blank', rel: 'noopener noreferrer' },
        copy.evidence.open, h('span', { 'aria-hidden': 'true' }, ' ↗')),
    ].filter(Boolean));
  } catch {
    status.textContent = copy.evidence.failed;
    body.replaceChildren(
      h('p', {}, copy.evidence.failed),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => loadSource(slot, id, revision) }, copy.ui.retry),
        h('a', { class: 'btn small ghost', href: school.site, target: '_blank', rel: 'noopener noreferrer' }, copy.ui.official),
      ),
    );
  } finally {
    slot.removeAttribute('aria-busy');
  }
}
