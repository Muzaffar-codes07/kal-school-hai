// A map of the school's area (#63). Nothing loads until the parent asks, and the provider is
// named first. Only the public area around the school is shown: home, the bus stop and the
// family's roads never leave this device. The text list says the same thing without the map.
import { h } from './dom.js';

export const area = {
  name: 'Chanakyapuri, New Delhi',
  // West, south, east, north. The area, not the school's gate: nothing is pinned.
  bbox: [77.170, 28.583, 77.200, 28.606],
};

export const provider = {
  name: 'OpenStreetMap',
  attribution: '© OpenStreetMap contributors',
  copyright: 'https://www.openstreetmap.org/copyright',
};

export const mapUrl = ({ bbox } = area) =>
  `https://www.openstreetmap.org/export/embed.html?bbox=${bbox.map(n => n.toFixed(3)).join('%2C')}&layer=mapnik`;
export const openUrl = ({ bbox } = area) => {
  const [w, s, e, n] = bbox;
  return `https://www.openstreetmap.org/?#map=15/${((s + n) / 2).toFixed(4)}/${((w + e) / 2).toFixed(4)}`;
};

const words = {
  heading: 'Map of the school’s area',
  lead: 'The area around the school, for getting your bearings. It shows no route and no home.',
  listTitle: 'In words',
  list: schoolName => [
    `School: ${schoolName}`,
    `Area: ${area.name} (approximate, nothing pinned)`,
    'Your home, bus stop and roads stay on this device and are never put on the map.',
  ],
  ask: `Showing the map loads it from ${provider.name}, which then sees your device’s address (its IP), as any website does. Nothing about your family is sent.`,
  show: `Show the map from ${provider.name}`,
  notNow: 'Not now',
  declined: 'No map loaded. The list above says the same.',
  open: `Open the area on ${provider.name}`,
  frameTitle: `Map of ${area.name} from ${provider.name}`,
};

export function renderAreaMap(schoolName) {
  const slot = h('div', { class: 'area-map-slot' });
  const status = h('p', { class: 'muted small', role: 'status' });
  const attribution = () => h('p', { class: 'map-credit small' },
    h('a', { href: provider.copyright, target: '_blank', rel: 'noopener' }, provider.attribution));
  const show = () => {
    status.textContent = '';
    slot.replaceChildren(
      h('iframe', { class: 'area-map', title: words.frameTitle, src: mapUrl(), loading: 'lazy', referrerpolicy: 'no-referrer' }),
      attribution(),
      h('p', { class: 'small' }, h('a', { href: openUrl(), target: '_blank', rel: 'noopener noreferrer' }, words.open, ' ↗')));
  };
  const ask = () => slot.replaceChildren(h('div', { class: 'map-ask' },
    h('p', { class: 'small' }, words.ask),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn small', onclick: show }, words.show),
      h('button', { type: 'button', class: 'btn small ghost', onclick: () => { slot.replaceChildren(); status.textContent = words.declined; } }, words.notNow))));
  ask();
  return h('section', { class: 'panel area', 'aria-labelledby': 'area-map-title' },
    h('h2', { id: 'area-map-title' }, words.heading),
    h('p', { class: 'muted' }, words.lead),
    h('p', { class: 'small' }, h('strong', {}, words.listTitle)),
    h('ul', { class: 'area-list' }, words.list(schoolName).map(line => h('li', {}, line))),
    slot, status);
}
