// Words for the final answer per child, alert choices and widget add-ons (#98).
// Re-exported by copy.js as copy.final.
export const final = {
  label: 'Could anything change this?',
  calm: 'No disagreeing official order in these sample feeds. The school’s answer is the one to follow.',
  headsUp: 'No disagreeing official order in these sample feeds. {n} area heads-up for the whole family to read.',
  headsUps: 'No disagreeing official order in these sample feeds. {n} area heads-ups for the whole family to read.',
  // The plan's own advice (contracts/v2): real checks, so no "sample" in the words.
  calmPlan: 'No official order disagrees with the school for this day. The school’s answer is the one to follow.',
  headsUpPlan: 'No official order disagrees with the school. {n} area heads-up to read.',
  headsUpsPlan: 'No official order disagrees with the school. {n} area heads-ups to read.',
  conflict: '{title} ({source}). The school still says “{stamp}”. Check both sources.',
  planConflict: 'The plan says an official order may disagree with the school, which still says “{stamp}”. Check both sources.',
  unchecked: 'Couldn’t check {names}. That isn’t an all clear.',
  stale: 'News not checked: this plan couldn’t be checked again.',
  sample: 'Sample news',

  heading: 'Alerts and widget',
  explain: 'Choose what you’re told about and what the widget shows. Your choices stay on this device.',
  alertsLegend: 'Alerts',
  kinds: {
    conflict: 'An official order that disagrees with the school',
    plan: 'Changes to the school’s plan',
    headsUp: 'Area heads-ups (weather, roads)',
    morning: 'Morning reminder',
  },
  always: 'Always on',
  quietLegend: 'Quiet hours',
  quietOn: 'Hold back routine plan updates during quiet hours',
  quietFrom: 'From',
  quietTo: 'To',
  quietNote: 'A change to the school’s answer for the day, or a disagreeing official order, still comes through.',
  addonsLegend: 'Widget add-ons',
  addons: {
    todo: 'Preparation reminders',
    phase: 'Where the school day is',
    news: 'Area heads-ups line',
    status: 'School-day reports (at school, absent, bus, dismissal)',
  },
  addonsNote: 'Open a row for all reports. Urgent actions and conflicting orders stay visible.',
  saved: 'Saved on this device.',
};
