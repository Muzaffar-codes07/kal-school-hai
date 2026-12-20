// The You page: your details, setup, and this device's settings (alerts, alert choices and
// widget add-ons (#98), names on the widget (#76), clearing the device (#61)).
import { fold } from './home.js';
import { renderHousehold } from './household.js';
import * as copy from './copy.js';
import { h } from './dom.js';
import { store } from './store.js';
import { renderSetup } from './setup.js';
import { renderPrefs } from './final.js';

const alertsKey = 'ksh:alerts'; // device alerts turned on
export const detailKey = 'ksh:widget-detail';
export const widgetDetail = () => store.get(detailKey) === true;
// Device alerts: off until the parent turns them on, and only for a newer plan.
export const alertsOn = () => store.get(alertsKey) === true && 'Notification' in window && Notification.permission === 'granted';

export function renderProfile(profile, ctx) {
  return h('div', { class: 'profile' },
    renderHousehold(ctx.local),
    fold(ctx.local ? 'Schools & schedules' : 'Replay family & school', h('div', { class: 'profile' },
      h('section', { class: 'panel', 'aria-labelledby': 'p-school' },
        h('h2', { id: 'p-school' }, copy.profile.school), h('p', {}, profile.school)),
      ...profile.children.map(child => h('section', { class: `panel is-child hue-${child.hue}`, 'aria-labelledby': `p-${child.ref}` },
        h('div', { class: 'card-head' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, child.initial),
          h('h2', { id: `p-${child.ref}` }, child.name, h('span', { class: 'grade' }, child.grade))),
        h('dl', { class: 'rows' }, child.rows.map(row => h('div', {}, h('dt', {}, row.label), h('dd', {}, row.value)))),
      )),
      !ctx.local && renderSetup()), 'schools'),
    fold(ctx.local ? 'Widget preferences' : 'Notifications & widget preferences', h('div', { class: 'profile' },
      !ctx.local && renderAlertSetting(ctx),
      renderPrefs(undefined, !!ctx.local)), 'notification-settings'),
    fold('Widget preview & privacy', renderPrivacySetting(), 'widget-settings'),
    fold('Device storage', renderClearDevice(), 'device-settings'),
  );
}

// Names and answers on the widget page: off until the parent shows them (#76).
function renderPrivacySetting() {
  const on = widgetDetail();
  const preview = new URL(location.href);
  preview.searchParams.set('view', 'widget');
  preview.hash = '';
  const box = h('section', { class: 'panel', 'aria-labelledby': 'p-privacy' },
    h('h2', { id: 'p-privacy' }, copy.privacy.heading),
    h('p', { class: 'muted' }, copy.privacy.explain),
    h('p', { role: 'status' }, on ? copy.privacy.on : copy.privacy.off));
  box.append(h('button', {
    type: 'button', class: 'btn', // the label says what a tap does; the status line says the state
    onclick: () => { store.set(detailKey, !on); const next = renderPrivacySetting(); box.replaceWith(next); next.querySelector('button').focus(); },
  }, on ? copy.privacy.hide : copy.privacy.show));
  box.append(h('a', { class: 'link-small', href: preview.href }, 'Open browser widget preview'));
  return box;
}

// Everything this app keeps in the browser goes, after a second tap (#61, #76).
function renderClearDevice() {
  const status = h('p', { role: 'status' });
  const actions = h('div', { class: 'actions' });
  const ask = () => {
    const yes = h('button', { type: 'button', class: 'btn', onclick: () => {
      let done = true;
      try {
        for (const key of Object.keys(localStorage)) if (key.startsWith('ksh:')) localStorage.removeItem(key);
      } catch { done = false; } // storage blocked: nothing was kept in the first place
      if (done) { location.reload(); return; }
      status.textContent = copy.privacy.blocked;
    } }, copy.privacy.confirm);
    actions.replaceChildren(yes, h('button', { type: 'button', class: 'btn ghost', onclick: () => { actions.replaceChildren(start()); actions.querySelector('button').focus(); } }, copy.privacy.cancel));
    yes.focus();
  };
  const start = () => h('button', { type: 'button', class: 'btn ghost', onclick: ask }, copy.privacy.clear);
  actions.append(start());
  return h('section', { class: 'panel', 'aria-labelledby': 'p-device' },
    h('h2', { id: 'p-device' }, copy.privacy.device),
    h('p', { class: 'muted' }, copy.privacy.deviceExplain),
    actions, status);
}

function renderAlertSetting(ctx) {
  const box = h('section', { class: 'panel', 'aria-labelledby': 'p-alerts' },
    h('h2', { id: 'p-alerts' }, copy.alerts.heading), h('p', { class: 'muted' }, copy.alerts.explain));
  const status = h('p', { role: 'status' });
  box.append(status);
  if (!('Notification' in window)) { status.textContent = copy.alerts.unsupported; return box; }
  if (Notification.permission === 'denied') { status.textContent = copy.alerts.blocked; return box; }
  const on = alertsOn();
  status.textContent = on ? copy.alerts.on : copy.alerts.off;
  box.append(h('button', {
    type: 'button', class: 'btn',
    onclick: async () => {
      if (on) store.set(alertsKey, false);
      else {
        try { store.set(alertsKey, (await Notification.requestPermission()) === 'granted'); }
        catch { status.textContent = copy.alerts.unsupported; return; }
      }
      ctx.reschedule();
      box.replaceWith(renderAlertSetting(ctx));
    },
  }, on ? copy.alerts.turnOff : copy.alerts.turnOn));
  return box;
}
