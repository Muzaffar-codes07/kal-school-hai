// Order scope belongs to the reviewed campus policy and the trusted order feed.
// No institution or district override is accepted from a parent request.
const legacy = ['CAMPUS_CLOSED', 'CAMPUS_OPEN'];
const modes = new Map([
  ['VACATION', 'NO_CLASS'], ['REQUIRE_ONLINE', 'ONLINE'], ['REQUIRE_HYBRID', 'HYBRID'],
  ['IN_PERSON', 'IN_PERSON'], ['REMEDIAL_CONTINUES', 'CHECK_TIMETABLE'],
]);
export const authorityEffects = [...legacy, ...modes.keys(), 'STOP_IN_PERSON', 'BREAK_EXEMPT'];

export function validDate(s) {
  return typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
}

const sourceTypes = ['SIGNED_ORDER', 'PRESS_RELEASE'];

// Plainly about another place, kind of school, class or date. An order we can't read is not this:
// it might well be about this child, so the check for orders has failed.
export function outOfScope(policy, { area, institutionTypes, grades, excludedGrades, from, through }, grade, day) {
  const leavesOut = (list, value) => Array.isArray(list) && list.length > 0 && !list.includes(value);
  return (typeof area === 'string' && area !== '' && area !== policy.area)
    || (policy.institutionType !== undefined && leavesOut(institutionTypes, policy.institutionType))
    || (leavesOut(grades, grade) && grades.every(g => policy.grades.includes(g))) || (Array.isArray(excludedGrades) && excludedGrades.includes(grade))
    || (validDate(from) && from > day) || (validDate(through) && through < day);
}

export function scopeOrder(policy, provider, record, grade) {
  const { effect, effects, qualifier, area, from, through, openEnded, sourceType,
    institutionTypes, excludedGrades = [], supersedes } = record;
  const list = (xs, ok) => Array.isArray(xs) && xs.length && new Set(xs).size === xs.length && xs.every(ok);
  if (effect !== undefined) {
    // Old flags can warn about a published school plan but cannot create coverage.
    if (['effects', 'qualifier', 'area', 'from', 'through', 'openEnded', 'sourceType', 'supersedes', 'institutionTypes', 'excludedGrades']
      .some(key => Object.hasOwn(record, key))) return null;
    // It still has to name the classes it covers, and this child's class among them. A flag with
    // no usable class list can't be read, so the check for orders fails rather than closing a class.
    if (!list(record.grades, g => policy.grades.includes(g)) || !record.grades.includes(grade)) return null;
    return legacy.includes(effect) && provider.effects.includes(effect) ? { effect } : null;
  }
  if (!list(effects, e => provider.effects.includes(e) && !legacy.includes(e))
    || !list(record.grades, g => policy.grades.includes(g)) || !record.grades.includes(grade)
    || (supersedes !== undefined && !list(supersedes,
      id => typeof id === 'string' && id.trim() && id !== record.id))
    || area !== policy.area || !validDate(record.day) || !validDate(from) || from > record.day
    // "Till further orders" has no last day. The feed's own freshness and retraction still end it.
    || (openEnded === undefined ? !validDate(through) || through < record.day : openEnded !== true || through !== undefined)
    || (sourceType !== undefined && !sourceTypes.includes(sourceType))
    || !list(institutionTypes, t => typeof t === 'string' && t.length > 0)
    || !institutionTypes.includes(policy.institutionType)
    || !Array.isArray(excludedGrades) || excludedGrades.includes(grade)
    || !excludedGrades.every(g => policy.grades.includes(g))
    || (qualifier !== undefined && !(qualifier === 'ONLINE_WHERE_FEASIBLE' && effects.includes('REQUIRE_HYBRID')))) return null;
  return {
    id: record.id, area, from, ...(openEnded ? { openEnded } : { through }), effects,
    ...(sourceType ? { sourceType } : {}), ...(qualifier ? { qualifier } : {}),
    ...(supersedes ? { supersedes } : {}),
  };
}

// Resolve one issuer, day and grade at a time. Retired records can establish
// that an old rule ended, but never supply current advice.
export function currentOrders(active, retired = []) {
  const byId = new Map([...active, ...retired].filter(item => item.effects).map(item => [item.id, item]));
  const replaced = new Set(), replacing = new Set();
  for (const item of byId.values()) {
    for (const id of item.supersedes ?? []) {
      const old = byId.get(id);
      if (!old || old.issuer !== item.issuer || old.issuedAt >= item.issuedAt) continue;
      if (item.sourceType === 'PRESS_RELEASE' && old.sourceType !== 'PRESS_RELEASE') continue;
      if (old.sourceType === 'SIGNED_ORDER' && item.sourceType !== 'SIGNED_ORDER') continue;
      replaced.add(id);
      replacing.add(item.id);
    }
  }
  const unresolved = retired.some(item => replacing.has(item.id) && !replaced.has(item.id));
  return { items: active.filter(item => !replaced.has(item.id)), unresolved };
}

export function compareOrders(items, child) {
  const effects = new Set(items.flatMap(it => it.effects ?? (it.effect ? [it.effect] : [])));
  const actions = [...effects].filter(e => modes.has(e)).map(e => modes.get(e));
  const campus = ['GO_FOR_CLASS', 'GO_FOR_TEST', 'HYBRID'].includes(child.action);
  const closed = effects.has('CAMPUS_CLOSED') || effects.has('STOP_IN_PERSON');
  const remote = actions.includes('ONLINE') || actions.includes('NO_CLASS');
  const physical = actions.includes('IN_PERSON') || actions.includes('HYBRID');
  // An explicit exception does not establish attendance or supply a timetable.
  const exempt = effects.has('BREAK_EXEMPT');
  const incompatibleOrders = actions.length > 1 || (closed && (physical || effects.has('CAMPUS_OPEN')))
    || (exempt && effects.has('VACATION'));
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
    : actions[0] ?? (effects.has('STOP_IN_PERSON') || exempt ? 'CHECK_SCHOOL' : undefined);
  return { conflict, showTravel: campus && !conflict, authorityAction };
}
