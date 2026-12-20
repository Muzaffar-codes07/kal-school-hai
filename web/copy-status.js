// Observations describe only what their named source reports.
export const status = {
  unknown: 'School-day status not known',
  stale: 'School-day status is out of date',
  onTheWay: 'Reported on the way',
  inSchool: 'Reported at school',
  absent: 'Reported absent',
  busDelayed: 'Bus reported delayed by {delay} minutes',
  sentHomeEarly: 'Early dismissal confirmed',
  schoolOver: 'Dismissal confirmed',
  scheduledEnd: 'Scheduled end {time} · time passed',
  conflicting: 'Status reports disagree',
};

// After school (#99): the next weekday for one child, never called a school day. Its answer is the school's to publish,
// so until then the widget says so and shows only what the notices already say about that day.
export const nextDay = {
  heading: 'Next weekday · {date}',
  notOut: 'not confirmed as a school day, and the school’s plan for it isn’t out yet',
  later: '{date}: {text}',
};
