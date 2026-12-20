# Parent experience audit

Baseline 240abcd on c/travel, 20 Dec 2026. The static ES modules call a revisioned Lambda API. Reviewed clauses and citations come from school snapshots in DynamoDB or the memory store. Publication and review are separate from family reads. The public handler accepts only Sanskriti. The page pins 21 Jan 2026. The mock compares whole request bodies. Issue references below come from source and team notes, not verified board status. Both GitHub CLI queries failed to reach api.github.com.

| Feature | Backend availability | Frontend representation | Integration status | Missing functionality | Required action |
|---|---|---|---|---|---|
| Family #61 | One school, 1–5 opaque refs | You, setup, bottom switcher | Partial | High · same refs inherit sample reports and roads, 422 blocks setup | Isolate fixtures and identities, local schedules, recovery |
| Plan and reasons #7 | resolve, status, revision evidence | stamps, facts, Why, Hindi | Connected | High · cache regression on reload, same revision leaves stale UI | Guard revisions and repaint |
| Attendance #99 | No attendance store or inbound mail/SMS | Sample reports in widget only | Sample | High · one latest event displaces unrelated dimensions | Resolve independently, show origin and history |
| Journey #66 | Transport fact, no live legs or geometry | Mode, route text, two directional advisory adapters | Partial | High · route matches buried, no dismissal actions | Prioritize relevant updates, preserve denials |
| Weather, air, news and orders #65 #68 | No feed endpoint in handler | Family samples with TTL and class scope | Sample | High · sample leaks into custom profiles | Gate sample inputs including draft reasons |
| Preparation #70 #74 | No supply list or timetable | Sample gear and clock, local ticks and reminders | Partial | Medium · long duplicate widget list | Single linked prompt |
| Forwarded files #72 | No public trusted index | Local sample comparison | Sample | Medium · no production verification | Keep isolated |
| Communication #69 | No delivery or receipt | Bilingual drafts and optional speech | Local | Medium · no inbound confirmation | Explicit parent records only |
| Calendar #58 | Notice dates and moved exams | Week strip and agenda | Partial | Medium · no intraday events or future decisions | Add sourced history and dated plans |
| Bell #75 #98 | No push service | Revision badge, foreground dialog, optional browser alerts | Partial | High · duplicates, inactive preferences, no report updates | Deduplicate and scope read state |
| Widget #59 #76 | None | Family and standalone private browser view | Partial | High · tall rows, stale refresh, hidden small avatars | Compact rows, freshness, private default |
| Offline and installation | Plan cache only | Retry and stale banner | Partial | Medium · no shell cache, manifest or native app | Add static shell fallback and manifest |
| Review and publication | Protected notice routes, Python extraction, manual approval | Separate reviewer tools | Separate by design | No parent write privileges | Preserve boundary |

Baseline npm test stopped at listen EPERM. Direct node --test passed 32 of 34 files, with failures in check-live and check-races. No backend contract or reviewer changes planned.

## Original widget restoration

Restored the original widget renderer and styling from 240abcd. The historical replay preserves its original rows, reasons, optional reports, preparation list and next-weekday display. The pill now follows the day phase and available reports. The daily notebook uses those same original rows with parent entries. The child page now puts Route & transport below the decision. School notices and reasons, travel controls and the Before school checklist expand separately. The family home has its own presentation as described below.

## Selectable calendar and widget status

The standalone preview is `Kal-School-Preview.html`, one folder above the repository (build it with `node web/preview/build.mjs`). Refresh an open tab. The replay follows the current IST clock on the historical plan day. Preview time selects a fixed demonstration time. A timetable never establishes attendance or dismissal.

Each date is a button. The detail section follows the selected date independently of the family widget. Switching weeks does not change the active school day. The calendar retains the weekly list under This week’s notices. The standalone preview uses the existing resolver on the S18 and S20 replay fixtures. The hosted UI requests the selected date with lesson membership unknown, checks school, date, family and revision, and preserves dated exam facts. The fixed mock can fall back to the winning citation and its matching replay date range.

- January 19 and 20 show the older hybrid notice in the standalone replay. January 22 shows the new grade-specific lesson modes and the moved test. Verify the timetable separately.
- Without date-specific coverage, a weekday up to two calendar days after the plan can show the last supported lesson mode as an unconfirmed possibility. This is a short extrapolation, with no live news, traffic, weather or probability model. Weekends and more distant dates stay unresolved without evidence.
- In the daily notebook, a local estimate requires opening records for the previous two matching weekdays, no contrary records in the four-week lookback, and a date within seven days. Explicit entries take precedence.
- calendar.js, outlook.js, household.js, status.js and app.js connect date selection and status to the original UI. outlook.test.mjs and status.test.mjs cover scope, date validation, overrides and estimates. DOM checks exercised the seven dates, navigation, child filtering, time transitions, retry, privacy and late responses.

## Parent home and navigation

- The family page in home.js keeps the dated school answer visible while the status changes. It uses the same child state as the standalone widget. The original standalone widget renderer and its opt-in controls remain separate. The browser preview at the file URL above is a local bundle using the historical fixtures.
- Each row links to the child’s details, Route & transport and Checklist. Manual daily plans also have Add update. Travel reports retain their source and time. The parent can save a usual route before a school opening is known. Replay restrictions still suppress travel where required.
- Urgent tasks open the reminders panel. Other tasks, sample news, evidence, profile details and notification controls expand on request. The bell settings link opens the corresponding section. The desktop layout puts the calendar beside the family or child plan.
- The calendar has direct day shortcuts and opens on the next date when the evening state calls for it. Plan day and Next day belong to the dated replay. Today and Tomorrow belong to the local daily plan. Selecting a forecast never changes the active plan or the attendance log.

## Coverage after implementation

| Feature | Backend availability | Frontend representation | Integration status | Missing functionality | Required action |
|---|---|---|---|---|---|
| Daily profiles | No additional service | You → Your daily plan, up to five distinct nicknames, schools and schedules | Device only, IST | No authenticated family accounts or school discovery | Provision verified schools and private accounts before syncing |
| School decision | Existing Sanskriti replay API | Plan, reasons, source dates, Why, Hindi, changed facts, questions | Connected for historical mode | No current notice coverage | Publish current reviewed notices through the existing reviewer workflow |
| Attendance and dismissal | No inbound channel | Child → Record an update, report history, family, bell | Parent entries or fictional replay | No verified attendance, automatic email or SMS processing | Add consent, school identity and authenticated dated events |
| Journey and weather | Transport fact, optional leg and advisory adapters | Directional road matches, usual way, recorded delays, cancellations, flooding, rain, diversion, pickup and arrival | Local and labelled samples | No map coordinates, alternative routing, departure estimates, live forecasts or traffic | Add a verified provider and service coverage before suggesting routes |
| Preparation and messages | No delivery service | Per-child reminders, replay sample equipment, drafts, forwarded notice check | Local, sample comparisons limited to demo | No delivery receipts or production PDF index | Supply approved index and an authorized communication channel |
| Timeline | Replay notice dates | Weekly agenda, parent seven-day view, report history | Today and tomorrow accept parent opening records. Later dates can show labelled estimates | No official holiday calendar | Add calendar coverage per school |
| Alerts | No push server | Priority bell, individual read identities, child links, device permissions and quiet hours | In-app for both modes, optional device notifications for replay plan changes while open | No closed-app push or scheduled morning reminder | Add opt-in delivery infrastructure |
| Widget | Web only | Original linked rows and checklist, private preview, browser desktop layout | Shared day model | No native launcher or lock-screen widget | Android AppWidget host or iOS WidgetKit extension with private sync |
| Offline and installation | Static web hosting | Manifest, standalone launch, network-first shell, last plan with warning | Implemented, browser installation unverified | Browser cache eviction and initial offline launch without a prior visit | Exercise on target devices over HTTPS |

## State and trust

- The replay stays fixed on 21 January 2026. Class, lesson membership, exam applicability and original date, restrictions, transport, school requests and online attendance remain governed by the existing resolver. A campus restriction does not prove all learning is cancelled. Area news cannot override a school decision. Disagreements and travel denials suppress travel guidance. Source links use the same revision as the plan.
- The opt-in daily view makes no plan request. Each child has a random reference. Reports are indexed by reference and effective date and sorted by report time. Tomorrow's opening can be entered today. School time is Asia/Kolkata. No weekday or weekend is assumed open. The notebook is manual, with no reconciliation between devices or simultaneous writers. Use nicknames and a private browser. Local storage is readable by people with browser access. Records remain until cleared. Changing an identity starts a new record. Switching modes hides widget details again.
- Opening, attendance, journey, dismissal, pickup, transport, route and emergency each keep their latest observation. Duplicate observations collapse, a later correction wins, and conflicting newest reports in one channel require checking. History retains older observations. Parent entries remain parent assertions. Neither a clock nor a missing absence message establishes presence. A scheduled end is unconfirmed until a report arrives.
- Emergencies, conflicting sources, pickup actions, closures, absences, early dismissal and travel disruption outrank routine scheduling and preparation. The strongest visible item supplies context and additional items count toward the link. A scheduled day switches to pending attendance at start. Dismissal and return require separate updates. At 18:00 IST tomorrow becomes the default focus unless the day is still in progress or a higher priority update applies. A report of returning home remains visible until superseded. Day rollover uses IST.
- Visible plans recheck every ten minutes when idle. Opt-in notifications allow background polling subject to browser throttling. A failed check, older revision or a check older than fifteen minutes triggers stale treatment. Reopening a connection rechecks the service. The static cache excludes API paths and third-party requests. The separate browser plan cache is validated on fallback. An open page updates on storage events and minute ticks. The bell marks the currently displayed items read on opening.
- Program files are under web/. app.js connects both modes. home.js and home.test.mjs cover school answers and child reports. day.js resolves channels and priorities. household.js provides setup, input and the weekly outlook. widget.js is unchanged from the baseline. styles.css uses the existing theme for the new controls. view.js checks reply cardinality. settings.js, setup.js, final.js and copy-final.js handle privacy and supported preferences. prepare.js and drafts.js isolate sample inputs. index.html, manifest.json and worker.js provide the web shell. day.test.mjs and worker.test.mjs cover transitions and cache boundaries. No changes to backend, contracts, dependencies or deployment.

## Verification

- node --test web/*.test.mjs passed 26 of 26 files with normal isolation. Nine new lifecycle and notification tests and one worker test passed. An exploratory run disabling isolation exposed interference between test DOM stubs. Use the repository default process isolation.
- node --test passed 36 of 38 files. The baseline had the same failures. check-live cannot bind 127.0.0.1 and check-races receives empty stderr from its CLI subprocess where it expects Usage. The direct CLI prints Usage. npm test stops in contracts/check.mjs at listen EPERM. git diff --check passed. The existing website file selector includes the manifest, worker and new application modules and excludes tests.
- Local jsdom runs with fictional data exercised family, both children, settings, standalone privacy and opt-in detail links, failed refresh and same-revision recovery, cold cache fallback after a prior visit, two different schools, correcting an absence, pickup changes and opening the bell. The daily mode made zero plan requests. No live API, notification delivery, microphone, service worker registration or PWA installation was verified.
- Chromium and Qt WebEngine failed at sandbox socket initialization. The connected Playwright runner lacked its configured Chrome executable. WeasyPrint rendered the generated family DOM with screen breakpoint rules selected for each width. This is a layout approximation with fallback fonts, without interactive browser, touch, safe-area or container-query validation. The current family panel was checked separately at the available column widths. All sampled rows fit horizontally. This does not establish browser rendering for the entire page.
- Additional DOM tests exercised both modes, one-tap jumps, opening the evidence dialog, the notification preferences link, saving different roads per child, pickup changes in the travel panel, the historical time picker’s four target states, and opening the correct child’s checklist. All passed.

| Screen width in pixels | Available family column | Rendered child row width |
|---|---|---|
| 320 | 288 | 262 |
| 375 | 343 | 317 |
| 390 | 358 | 332 |
| 430 | 398 | 372 |
| 768 | 608 | 576 |
| 1024 | 486 | 454 |
| 1440 | 651 | 619 |

## Walkthrough

1. Start the existing mock with npm run mock -- after and the page with npm run web. Open http://127.0.0.1:4175/ and select Kabir. Inspect the moved test and Why. Compare Mira's hybrid plan.
2. Locally append ?now=2026-01-21T07:35 and then ?now=2026-01-21T09:00 to preview the fictional bus delay and subsequent school reports. Use You → Widget preview & privacy → Open browser widget preview. Names are hidden until opted in.
3. In You → Your daily plan, enter two fictional children with different school nicknames and times. Record School open for one and School closed for the other. Use different report times. Check family rows and the bell.
4. Record an absence and then a later present correction. Open report history. Record a bus delay and a pickup change, followed by collection, returning home and reached home. Add tomorrow's opening. Check that only the relevant child changes. Return to historical mode from You.

## Decision context pass (20 Dec, evening)

| Gap found | Change |
|---|---|
| Weather, roads, district orders and news sat in a closed "Weather & local news" fold, so the cards read as notice-only | `context.js` builds one context per child from the same inputs as the widget. Each source has a status (official, report, checked, nothing found, out of date, not connected) and an effect (sets the answer, changes what you do, no change) |
| No way to see why an answer was given | "How we decided" on each card (a sheet) and on the child page (a fold). It covers what set the answer, what changes the day, what was checked with no change, what isn't available, what changed since the last plan and what is still to check |
| The same area heads-up would repeat on every card | Under the cards, one strip shows what holds for everyone going in, plus the sources checked. A card shows only that child's own context |
| Heads-ups lived apart from Changes & reminders | The family stream now holds alerts, then changes, then trip heads-ups (who, what to do, source, Sample), then to-dos, then news. The separate fold is gone. The bell still carries only changes and alerts |
| The widget repeated the dashboard (lists, change boxes, phase lines) | Each child gets a status, one line (the latest named report, or the next school day in the evening) and at most one note: a disruption before the trip, otherwise the notice's change |
| Later calendar dates looked as certain as the plan day | Dates after the next day fade step by step, and their events are outlined, not filled. No numbers are added |
| Wide screens left a gap between the rail and the content | At 80rem and up the page fills the stage. At 100rem and up the rail and page are centred together, and the family page is plan, stream and calendar side by side |

Honesty rules held: only the school notice sets the answer. Air quality and the school calendar show as not connected. A failed or old feed says it couldn't check, never "all clear". Arrival comes only from a named report, and a bus delay reported before arrival stops asking anything of the parent. Outside the replay, every non-school source shows as not connected.

`node web/preview/build.mjs` rebuilds `Kal-School-Preview.html` from this folder, with `web/preview/api.mjs` answering from the contract fixtures. The `.mjs` keeps it out of `infra/web-files.mjs` uploads. The check: `node --test web/` passes 229, `npm test` passes 347 with 2 skipped, and there is no horizontal overflow on family, both child pages or You at 360, 390, 768, 1024, 1280, 1366, 1440, 1920 and 2560 px (headless Chromium).
