// The child's answer and its reason in Hindi (#60), folded under the English card. The same
// codes as the card, so the two can never say different things. Opened by the parent.
import { hindi } from './copy-hindi.js';
import { fill } from './view.js';
import { h } from './dom.js';

export function describeHindi(view) {
  const action = hindi.actions[view?.codes?.action] ?? hindi.actions.fallback;
  const reason = fill(hindi.reasons[view?.codes?.reason] ?? hindi.reasons.fallback, { name: view?.name ?? '' });
  return { action, reason, counts: hindi.counts };
}

export function renderHindi(view) {
  const t = describeHindi(view);
  return h('details', { class: 'hindi', lang: 'hi' },
    h('summary', { 'aria-label': hindi.label }, hindi.heading),
    h('p', {}, h('strong', {}, `${view.name}: ${t.action}`)),
    h('p', {}, t.reason),
    h('p', { class: 'muted small' }, t.counts));
}
