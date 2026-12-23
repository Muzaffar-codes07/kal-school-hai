// One final answer per child (#98): the school's answer first, then one line on whether
// anything official could change it. The news never decides that school is off (G1): it only
// says what disagrees, from whom, and sends the parent to both sources.
// Also the parent's choices: which alerts, quiet hours, and which widget add-ons.
import * as copy from './copy.js';
import { fill } from './view.js';
import { ATTENDS } from './advice.js';
import { store } from './store.js';
import { h } from './dom.js';

export const PREFS_KEY = 'ksh:prefs';
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DEFAULT_PREFS = Object.freeze({
  alerts: { plan: true, headsUp: true, morning: false },
  quiet: { on: false, from: '21:00', to: '07:00' },
  addons: { todo: true, phase: true, news: true, status: true },
});

// Stored choices, checked one by one; anything unreadable falls back to the default.
export function readPrefs(raw) {
  const pick = (group, key, test) => (test(raw?.[group]?.[key]) ? raw[group][key] : DEFAULT_PREFS[group][key]);
  const bool = v => typeof v === 'boolean';
  const time = v => typeof v === 'string' && TIME.test(v);
  const each = (group, test) => Object.fromEntries(Object.keys(DEFAULT_PREFS[group]).map(k => [k, pick(group, k, test)]));
  return {
    alerts: each('alerts', bool),
    quiet: { on: pick('quiet', 'on', bool), from: pick('quiet', 'from', time), to: pick('quiet', 'to', time) },
    addons: each('addons', bool),
  };
}
export const loadPrefs = () => readPrefs(store.get(PREFS_KEY));

// Quiet hours may run past midnight (21:00 to 07:00). Equal ends mean no quiet time.
export function inQuiet(quiet, time) {
  if (!quiet?.on || !TIME.test(time ?? '') || quiet.from === quiet.to) return false;
  return quiet.from < quiet.to ? time >= quiet.from && time < quiet.to : time >= quiet.from || time < quiet.to;
}

// May this alert go out now? kind: conflict | answer (the school's answer for the day changed)
// | plan (another line of the plan changed) | headsUp | morning.
export function mayAlert(kind, prefs, time) {
  if (kind === 'conflict') return true; // always on, never held
  if (kind === 'answer') return prefs.alerts.plan; // switchable, but quiet hours never hold it
  const on = kind === 'plan' ? prefs.alerts.plan : prefs.alerts[kind];
  return Boolean(on) && !inQuiet(prefs.quiet, time);
}

// views: describeChild results with ref, name, stamp and tone. advice: describeAdvice's result,
// or null when the plan couldn't be checked again. Returns { [ref]: { tone, line } }.
// planAdvice: { [ref]: the plan's own advice (#100) }. Its CHECK_BOTH_SOURCES counts as a conflict too,
// so the answer card and the trip never disagree about it (#110 review).
export function describeFinal(views, advice, { stale = false, planAdvice = {} } = {}) {
  const t = copy.final;
  return Object.fromEntries(views.map(view => {
    if (stale || !advice) return [view.ref, { tone: 'unchecked', line: t.stale }];
    const sample = advice.sample !== false; // the replay's feeds; the plan's own advice is not a sample
    // Only an order whose class scope covers this child (#96 review).
    const conflict = ATTENDS.has(view.tone) ? advice.items.find(a => a.conflict && a.refs?.includes(view.ref)) : null;
    if (conflict) return [view.ref, { tone: 'conflict', sample, line: fill(t.conflict, { title: conflict.title, source: conflict.source, stamp: view.stamp }) }];
    if (planAdvice[view.ref]?.status === 'CHECK_BOTH_SOURCES') return [view.ref, { tone: 'conflict', sample: false, line: fill(t.planConflict, { stamp: view.stamp }) }];
    // A failed or old feed is named, for this child; it never reads as all clear.
    const failed = advice.failedFor?.[view.ref] ?? advice.failed;
    if (failed.length) return [view.ref, { tone: 'unchecked', sample, line: fill(t.unchecked, { names: failed.join(copy.advice.and) }) }];
    const n = [...advice.items, ...advice.more].filter(i => !i.for || i.for.includes(view.ref)).length;
    if (!sample && !n) return [view.ref, { tone: 'unchecked', sample, line: t.coverageUnknown }];
    const [one, many, calm] = sample ? [t.headsUp, t.headsUps, t.calm] : [t.headsUpPlan, t.headsUpsPlan];
    return [view.ref, n ? { tone: 'headsUp', sample, line: fill(n === 1 ? one : many, { n }) } : { tone: 'calm', sample, line: calm }];
  }));
}

// The child page's line, under the school's answer.
export const renderFinal = final => final && h('section', { class: `final is-${final.tone}`, role: final.tone === 'conflict' ? 'alert' : null, 'aria-label': copy.final.label },
  h('h3', {}, copy.final.label),
  h('p', {}, final.line, final.sample !== false && ' ', final.sample !== false && h('span', { class: 'chip is-sample' }, copy.final.sample)));

// The You page panel: alert kinds, quiet hours, widget add-ons. Every change saves at once.
export function renderPrefs(onChange = () => {}, local = false) {
  const t = copy.final;
  let prefs = loadPrefs();
  const status = h('p', { role: 'status', class: 'small muted' });
  const save = next => { prefs = next; store.set(PREFS_KEY, prefs); status.textContent = t.saved; onChange(prefs); };
  const box = (id, label, checked, onToggle, disabled = false) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', id, checked, disabled, onchange: e => onToggle(e.target.checked) }), ' ', label);
  const set = (group, key) => v => save({ ...prefs, [group]: { ...prefs[group], [key]: v } });
  const time = (key, label) => h('label', { class: 'time' }, `${label} `,
    h('input', { type: 'time', value: prefs.quiet[key], onchange: e => TIME.test(e.target.value) && set('quiet', key)(e.target.value) }));
  return h('section', { class: 'panel prefs', 'aria-labelledby': 'p-prefs' },
    h('h2', { id: 'p-prefs' }, t.heading),
    h('p', { class: 'muted' }, t.explain),
    !local && h('fieldset', {}, h('legend', {}, t.alertsLegend),
      box('pref-conflict', `${t.kinds.conflict} · ${t.always}`, true, () => {}, true),
      box('pref-plan', t.kinds.plan, prefs.alerts.plan, set('alerts', 'plan'))),
    !local && h('fieldset', {}, h('legend', {}, t.quietLegend),
      box('pref-quiet', t.quietOn, prefs.quiet.on, set('quiet', 'on')),
      h('div', { class: 'actions' }, time('from', t.quietFrom), time('to', t.quietTo)),
      h('p', { class: 'small muted' }, t.quietNote)),
    h('fieldset', {}, h('legend', {}, t.addonsLegend),
      ...Object.keys(DEFAULT_PREFS.addons).filter(k => !local || k !== 'news').map(k => box(`addon-${k}`, t.addons[k], prefs.addons[k], set('addons', k))),
      h('p', { class: 'small muted' }, t.addonsNote)),
    status);
}
