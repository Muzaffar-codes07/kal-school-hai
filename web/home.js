// Family and child pages share a school answer. The separate widget keeps its own
// time-sensitive layout. A report about a child never proves the school is open.
import { h, icon } from './dom.js';
import { clock12, schoolClock } from './prepare.js';
import { formatDate } from './view.js';
import { renderContextRow, renderContextStrip, sharedContext } from './context.js';

export function schoolAnswer(view, state) {
  if (state.stale) return 'Check the latest notice';
  if (view.closed) return view.codes ? 'Campus closed' : 'No school';
  if (view.facts.some(f => f.conflict) || state.conflict) return 'Check with school';
  if (!view.codes) return view.stamp;
  switch (view.codes.action) {
    case 'GO_FOR_CLASS': return 'Yes, on campus';
    case 'GO_FOR_TEST': return 'Go in for the test';
    case 'HYBRID': return 'Yes, hybrid classes';
    default: return view.stamp;
  }
}

export function dayBrief(view, kid) {
  const s = kid.state;
  const answer = schoolAnswer(view, s);
  const urgent = s.urgent && s.actions[0];
  // At night keep the latest return report alongside the dated school answer.
  // The next day's forecast belongs to the calendar.
  const last = [s.latest.journey, s.latest.pickup, s.latest.dismissal]
    .filter(e => ['home', 'returning', 'collected', 'ended', 'early'].includes(e?.key))
    .sort((a, b) => b.time - a.time)[0];
  const status = s.stamp === 'Tomorrow' ? last?.label : s.stamp;
  const badge = status && status !== view.stamp && status !== answer && !answer.startsWith(status + ' · ') ? status : null;
  let hint;
  if (s.stale) hint = 'Last saved plan · ' + view.stamp;
  else if (urgent) hint = urgent.stamp === 'Delayed opening' ? null : urgent.text;
  else if (s.stamp === 'Tomorrow') {
    if (!view.codes && s.message !== 'Decision pending') hint = 'Tomorrow · ' + s.message;
    else if (last) hint = 'Reported ' + clock12(schoolClock(new Date(last.time)).time);
  } else if (s.phase === 'during' && s.attendanceState === 'pending' && !badge) hint = 'Attendance pending';
  else if (badge && s.message && badge !== 'Attendance pending') hint = s.message.replace(/^Sample · /, '');
  else if (view.next) hint = view.next;
  else if (!badge && view.tone === 'hybrid') hint = 'Check which days to attend in person';
  else if (s.phase === 'before') hint = 'Starts at ' + clock12(s.start);
  else if (view.closed) hint = 'Check for revised instructions';
  // A simulated report keeps its Sample label beside it, like the bus delay (#111 review).
  const sample = !!badge && s.sampleReports && (s.stamp === 'Tomorrow' ? !!last : s.stampReport);
  return { answer, badge, hint, urgent: !!urgent, sample };
}

// contexts: describeContext per child, in the same order (context.js). open(ctx) shows the sheet.
export function renderHome(widget, views, pupils, href, demo, contexts = [], open = () => {}) {
  const together = sharedContext(contexts);
  return h('article', { class: 'widget home', 'aria-labelledby': 'home-heading' },
    h('div', { class: 'widget-head' },
      h('span', { class: 'icon-dot', 'aria-hidden': 'true' }, icon('day')),
      h('h2', { class: 'widget-label', id: 'home-heading' }, widget.today ? 'School today?' : 'School plan'),
      h('span', { class: 'widget-date' }, formatDate(widget.day, 'short'))),
    h('ul', { class: 'widget-kids' }, widget.children.map((kid, i) => {
      const view = views[i];
      const { answer, badge, hint, urgent, sample } = dayBrief(view, kid);
      const link = (section, label) => h('a', { href: href(kid.ref, section + '/' + widget.day),
        'aria-label': label + ' for ' + kid.name }, label);
      const change = kid.changes[0];
      // The change itself, in the notice's words ("Unit test moved to Thu, 22 Jan"), not just its label.
      const changed = change && (view.facts.find(f => f.label === change.label)?.text ?? change.label + ' updated');
      const ctx = contexts[i];
      return h('li', { class: 'kid-item hue-' + kid.hue },
        h('a', { class: 'kid', href: href(kid.ref) },
          h('span', { class: 'avatar', 'aria-hidden': 'true' }, kid.initial),
          h('span', { class: 'kid-top' },
            h('span', { class: 'kid-name' }, kid.name),
            h('span', { class: 'kid-school' }, pupils[i].school || kid.grade)),
          h('strong', { class: 'school-answer' }, answer),
          (badge || hint) && h('span', { class: 'kid-status' + (urgent ? ' priority' : '') },
            badge && h('span', { class: 'stamp' + (/pending|unconfirmed|Out of date/i.test(badge) ? ' is-open' : '') }, badge),
            sample && h('span', { class: 'chip is-sample' }, 'Sample'),
            hint && h('span', {}, hint)),
          change && !kid.state.stale && h('span', { class: 'home-change' }, changed, h('span', { class: 'home-change-more' }, ' · View details')),
          h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')),
        ctx && renderContextRow(ctx, () => open(ctx), together.shared),
        h('div', { class: 'quick-links' },
          (!view.codes || (!view.closed && view.tone !== 'check')) && link('route', 'Route & transport'),
          link('prepare', kid.todo?.count ? 'Checklist (' + kid.todo.count + ')' : 'Checklist'),
          !view.codes && link('update', 'Add update')));
    })),
    renderContextStrip(together),
    h('p', { class: 'widget-basis' }, demo ? widget.basis.replace('Replay', 'Sample reports') : widget.basis));
}

export function renderReports(kid) {
  const { history, phase, attendanceState, end, urgent, message, stamp, stale } = kid.state;
  if (stale) return null;
  const time = e => clock12(schoolClock(new Date(e.time)).time);
  const pending = phase === 'during' && attendanceState === 'pending';
  if (!history.length && !pending && !urgent && !phase) return null;
  return h('div', { class: 'day-reports' },
    urgent && h('strong', {}, stamp, ' · ', message),
    pending && h('p', {}, 'Attendance pending · no confirmation yet'),
    phase === 'after' && !kid.state.latest.dismissal && h('p', {}, 'Dismissal unconfirmed'),
    !urgent && history.length > 0 && h('strong', {},
      phase === 'after' && !kid.state.latest.dismissal ? 'Last report · ' : '',
      history[0].label, ' · ', time(history[0]), ' · Sample'),
    phase && !kid.state.latest.dismissal && h('p', { class: 'small' }, 'Scheduled end · ' + clock12(end) + ' (sample)'),
    history.length > 0 && h('details', {}, h('summary', {}, 'Attendance & journey history'),
      h('ol', {}, history.map(e => h('li', {}, time(e), ' · ', e.label, ' · ', e.source)))));
}

export function fold(label, body, name, open = false) {
  if (!body || body.hidden) return null;
  return h('details', { class: 'fold ' + name, open },
    h('summary', {}, label), body);
}
