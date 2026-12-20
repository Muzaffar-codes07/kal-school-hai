// A season-based look (#62). Decorative only: text, links, status stamps and every colour that
// carries meaning stay the same in every season. The season comes from the plan's date and the
// school's area, never from the device's location, so nothing is asked for and nothing is sent.
const AREAS = {
  // Delhi: winter brings fog and smog; summer heat; then the monsoon.
  delhi: { winter: [11, 12, 1, 2], summer: [3, 4, 5, 6], monsoon: [7, 8, 9, 10] },
};

export function seasonFor(day, area = 'delhi') {
  const month = /^\d{4}-(\d\d)-\d\d$/.exec(String(day))?.[1];
  const table = AREAS[area];
  if (!month || !table) return null;
  return Object.keys(table).find(season => table[season].includes(Number(month))) ?? null;
}

// Only winter has a look so far. Any other season keeps the plain page.
export const LOOKS = ['winter'];

export function applySeason(day, root = globalThis.document?.documentElement) {
  const season = seasonFor(day);
  if (!root) return season;
  if (LOOKS.includes(season)) root.dataset.season = season; else delete root.dataset.season;
  return season;
}
