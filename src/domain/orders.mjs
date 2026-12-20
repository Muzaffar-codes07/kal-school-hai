// Order scope belongs to the reviewed campus policy and the trusted order feed.
// No institution or district override is accepted from a parent request.
const legacy = ['CAMPUS_CLOSED', 'CAMPUS_OPEN'];
const modes = new Map([
  ['VACATION', 'NO_CLASS'], ['REQUIRE_ONLINE', 'ONLINE'], ['REQUIRE_HYBRID', 'HYBRID'],
  ['IN_PERSON', 'IN_PERSON'], ['REMEDIAL_CONTINUES', 'CHECK_TIMETABLE'],
]);
export const authorityEffects = [...legacy, ...modes.keys(), 'STOP_IN_PERSON'];

function validDate(s) {
  return typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
}

export function scopeOrder(policy, provider, record, grade) {
  const { effect, effects, qualifier, area, from, through, institutionTypes, excludedGrades = [] } = record;
  const list = (xs, ok) => Array.isArray(xs) && xs.length && new Set(xs).size === xs.length && xs.every(ok);
  if (effect !== undefined) {
    // Old flags can warn about a published school plan but cannot create coverage.
    if (['effects', 'qualifier', 'area', 'from', 'through', 'institutionTypes', 'excludedGrades']
      .some(key => Object.hasOwn(record, key))) return null;
    return legacy.includes(effect) && provider.effects.includes(effect) ? { effect } : null;
  }
  if (!list(effects, e => provider.effects.includes(e) && !legacy.includes(e))
    || area !== policy.area || !validDate(from) || !validDate(through) || from > record.day || through < record.day
    || !list(institutionTypes, t => typeof t === 'string' && t.length > 0)
    || !institutionTypes.includes(policy.institutionType)
    || !Array.isArray(excludedGrades) || excludedGrades.includes(grade)
    || !list(record.grades, g => policy.grades.includes(g))
    || !excludedGrades.every(g => policy.grades.includes(g))
    || (qualifier !== undefined && !(qualifier === 'ONLINE_WHERE_FEASIBLE' && effects.includes('REQUIRE_HYBRID')))) return null;
  return { id: record.id, area, from, through, effects, ...(qualifier ? { qualifier } : {}) };
}

export function compareOrders(items, child) {
  const effects = new Set(items.flatMap(it => it.effects ?? (it.effect ? [it.effect] : [])));
  const actions = [...effects].filter(e => modes.has(e)).map(e => modes.get(e));
  const campus = ['GO_FOR_CLASS', 'GO_FOR_TEST', 'HYBRID'].includes(child.action);
  const closed = effects.has('CAMPUS_CLOSED') || effects.has('STOP_IN_PERSON');
  const remote = actions.includes('ONLINE') || actions.includes('NO_CLASS');
  const physical = actions.includes('IN_PERSON') || actions.includes('HYBRID');
  const incompatibleOrders = actions.length > 1 || (closed && (physical || effects.has('CAMPUS_OPEN')));
  const conflict = incompatibleOrders
    || (closed && campus)
    || (child.restriction.value === 'CAMPUS_CLOSED' && (physical || effects.has('CAMPUS_OPEN')))
    || (remote && campus)
    || (physical && ['ONLINE', 'NO_CLASS'].includes(child.action))
    || (actions.includes('HYBRID') && child.action === 'GO_FOR_CLASS')
    || (actions.includes('IN_PERSON') && child.action === 'HYBRID')
    || (actions.includes('ONLINE') && child.action === 'NO_CLASS')
    || (actions.includes('NO_CLASS') && child.action === 'ONLINE');
  const authorityAction = incompatibleOrders && items.some(it => it.effects) ? 'CHECK_BOTH_SOURCES'
    : actions[0] ?? (effects.has('STOP_IN_PERSON') ? 'CHECK_SCHOOL' : undefined);
  return { conflict, showTravel: campus && !conflict, authorityAction };
}
