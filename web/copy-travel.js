// Getting there, each way on its own (#66, #68). Words only; web/travel.js decides what shows.
export const travel = {
  legs: { TO_SCHOOL: 'To school', FROM_SCHOOL: 'Going home' },
  legUnknown: 'The notices don’t say. Ask the transport desk.',
  fromNotice: 'As the school’s notice states',
  road: 'Road advisory',
  // {issuer}, {reference} and {time} are always there: an advisory without them isn't shown.
  source: '{issuer}, {reference}, {time}',
  sourceNoRef: '{issuer}, {time}',
  window: 'From {from} until {until}',
  until: 'Until {until}',
  recheck: 'A road advisory from {issuer} needs a fresh check before you leave.',
  // Said only for sources that couldn't be read. It never means the roads are clear.
  unavailable: 'Couldn’t check {names}. That doesn’t mean the roads are clear.',
  sources: { roads: 'road updates', district: 'district orders' },
  conflict: 'An official order disagrees with the school. Contact the school before you plan the trip.',
  withheld: 'The plan doesn’t give the trip for this day. Check with the school before you plan it.',
  stale: 'The plan couldn’t be checked again, so no road updates are shown.',
  sample: 'Sample',
  onRoute: 'On your route',
  maybeRoute: 'Possibly on your route',
  offRoute: 'Not on the roads you listed',
  routeLabel: 'Roads on {name}’s way (optional)',
  routeHint: 'For example: Ring Road, ITO',
  routeNote: 'Kept on this device only, never sent. An advisory naming one of these roads exactly is marked; a partial match is marked as possible.',
  routeSaved: 'Saved on this device.',
};
