import test from 'node:test';
import assert from 'node:assert/strict';
import { actionCentre, dayState, observations } from './day.js';
import { sampleStatus } from './sample.js';
import { following, localView, logKey } from './household.js';

const day = '2026-01-21';
const at = time => day + 'T' + time + ':00+05:30';
const event = (kind, time, extra = {}) => ({ ref: 'K', kind, at: at(time), source: 'Parent entry', ...extra });
const open = event('open','06:00');
const view = { ref: 'K', stamp: 'School open', tone: 'go', facts: [] };
const state = (time, events = [open], extra = {}) => dayState({
  day, events, now: new Date(at(time)), view, local: true, times: { start: '08:00', end: '14:00' }, next: 'Decision pending', ...extra,
});
const inbox = s => actionCentre({ items: [] }, { children: [{ ref: 'K', name: 'A', state: s }] }).items;

test('a schedule alone proves neither opening, attendance nor dismissal', () => {
  assert.equal(state('08:30', []).operation, 'pending');
  assert.equal(state('08:30', []).phase, null);
  assert.equal(state('07:59').phase, 'before');
  assert.equal(state('08:00').attendanceState, 'pending');
  assert.equal(state('14:00').stamp, 'End unconfirmed');
  assert.equal(state('19:00').stamp, 'Tomorrow');
  assert.equal(state('19:00').message, 'Decision pending');
  assert.equal(following('2026-12-31'), '2027-01-01');
});

test('school and child records remain independent even with the same schedule', t => {
  const data = new Map();
  const original = globalThis.localStorage;
  t.after(() => { globalThis.localStorage = original; });
  globalThis.localStorage = { getItem: key => JSON.stringify(data.get(key)) };
  const one = { ref: 'K', school: 'West', name: 'A', grade: 2 };
  const two = { ...one, ref: 'M', school: 'East' };
  const now = new Date(at('10:00'));
  data.set(logKey('K',day), [open, event('closed','08:15')]);
  data.set(logKey('M',day), [{ ...open, ref: 'M' }]);
  assert.equal(localView(one,day,now).closed, true);
  assert.equal(localView(two,day,now).stamp, 'School open');
  assert.equal(localView(one,following(day),now).stamp, 'Decision pending');
  const tomorrow = event('delayed','09:00',{ start: '10:00', forDay: following(day) });
  data.set(logKey('K',following(day)), [tomorrow]);
  assert.match(localView(one,following(day),now).stamp, /10:00/);
  assert.deepEqual(observations([tomorrow], 'K', day, now), []);
});

test('newer opening and closure reports control the phase without erasing attendance', () => {
  const delayed = [open,event('delayed','07:10',{ start: '10:00' })];
  assert.equal(state('09:00',delayed).stamp, 'Delayed opening');
  assert.equal(state('10:00',delayed).phase, 'during');
  const s = state('11:00',[...delayed,event('present','10:20'),event('closed','10:30')]);
  assert.equal(s.stamp, 'School closed');
  assert.equal(s.attendanceState, 'present');
  assert.equal(s.phase, null);
});

test('deduplicate reports, keep late messages in history and expose ties', () => {
  const absent = event('absent','08:10');
  const correction = event('present','08:30');
  const late = [open,correction,absent,absent,event('absent','11:00')];
  assert.equal(state('08:20',late).stamp, 'Absent');
  const s = state('09:00',late);
  assert.equal(s.history.length, 3);
  assert.equal(s.stamp, 'Present');
  assert.ok(!inbox(s).some(n => n.label === 'Absent'));
  const tied = [...late,event('absent','08:30')];
  assert.equal(state('09:00',tied).stamp, 'Unconfirmed');
  assert.deepEqual(state('09:00',tied),state('09:00',tied.reverse()));
});

test('weather, transport, pickup, emergency and arrival are separately resolved', () => {
  const entries = [open,event('present','08:20'),event('early','13:20'),event('rain','13:25',{ ref: 'M' }),
    event('bus','13:30',{ delay: 20 }), event('changed','13:35'),event('emergency','13:40')];
  const delayed = state('13:32',entries);
  assert.equal(delayed.latest.route, undefined);
  assert.equal(delayed.attendanceState, 'present');
  assert.match(inbox(delayed).map(n => n.label).join(), /20 min/);
  assert.equal(state('13:36',entries).stamp, 'Pickup changed');
  assert.equal(inbox(state('13:41',entries))[0].label, 'Emergency');
  entries.push(event('resolved','13:42'),event('collected','13:43'),event('returning','13:44'),event('home','14:00'));
  assert.equal(state('13:55',entries).stamp, 'Returning home');
  const s = state('14:10',entries);
  assert.equal(s.stamp, 'Reached home');
  assert.ok(!inbox(s).some(n => /Pickup changed|Bus delayed/.test(n.label)));
  assert.equal(state('13:30',entries,{ view: { ...view, ref: 'M' } }).stamp, 'Heavy rain');
});

test('only a current matching road promotes a route alert, denied trips stay withheld', () => {
  const trip = { legs: [{ direction: 'TO_SCHOOL', label: 'Outbound', roads: [{ onRoute: 'yes' }] }] };
  assert.match(state('07:30',[open],{ trip }).message, /route alert/);
  assert.doesNotMatch(state('07:30',[open],{ trip: { ...trip, denied: true } }).message, /route alert/);
  assert.equal(state('07:30',[open],{ trip, conflict:true }).stamp, 'Check school');
  assert.equal(state('07:30',[open],{ todo: { yours:'Your reminder' } }).section, 'prepare');
});

test('stale data suppresses reports and actions, invalid sources never confirm attendance', () => {
  const stale = state('09:00',sampleStatus,{ stale: true });
  assert.equal(stale.stamp, 'Out of date');
  assert.deepEqual(inbox(stale), []);
  assert.equal(state('09:00',[open,event('present','08:00',{ source: '' })]).attendanceState,'pending');
  assert.equal(state('09:00',sampleStatus,{ local:false }).stamp,'Present');
  assert.match(state('09:00',sampleStatus,{ local:false }).message,/Sample/);
  assert.equal(state('09:00',[event('bus','08:00',{ delay: -3 })]).latest.transport,undefined);
});

test('the bell keeps one change with its previous value, sorted after urgent actions', () => {
  const note = { ref:'K', label:'Test', text:'New date' };
  const s = state('09:00',[open,event('absent','08:00')]);
  const notes = actionCentre({ items:[{ ...note, kind:'change', was:'Monday' },{ ...note, kind:'alert' }] },
    { children:[{ ref:'K', name:'A', state:s }] });
  assert.equal(notes.items[0].label,'Absent');
  assert.equal(notes.items.filter(n => n.label === 'Test').length,1);
  assert.equal(notes.items.find(n => n.label === 'Test').was,'Monday');
});

test('sample reports cannot override an unresolved or closed campus', () => {
  for (const child of [{ ...view, closed:true }, { ...view, tone:'check' }]) {
    const s = state('09:00',sampleStatus,{ local:false, view:child });
    assert.equal(s.history.length,0);
    assert.equal(s.attendanceState,'unknown');
  }
});
