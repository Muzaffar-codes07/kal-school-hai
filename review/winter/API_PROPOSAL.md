# Proposal for the winter API (#100)

Written against #100 at `9bd7e50`. These are proposals. Vedanshu decides, and nothing on that branch was changed.

## Four fixes, with a patch

[`api-proposal.patch`](api-proposal.patch) changes 3 files and adds 4 tests. It applies cleanly to `9bd7e50`.

| Problem today | Case | Fix |
|---|---|---|
| A later notice moves the class online, but the old campus hours stay, with "drop off at 09:00" as a rule | GRD-1, GRD-2 | Leave out hours from an older notice once a later one makes the day online or a holiday. Hours in the newer notice stay, because they can be an online timetable |
| "Till further orders" needs an end date. Parents see a date nobody printed, and the day after it the order is gone | PRB-OPEN-ORDER | `openEnded: true` in place of `through`. One of the two is required, never both |
| "To be announced" lasts one day | PRB-TBA-18 | Let `ROUTINE_PENDING` cover several days |
| A press release looks like a signed order | PRB-KAR-TYPE | Optional `sourceType`: `SIGNED_ORDER` or `PRESS_RELEASE`, returned with the order |

| Check, run on separate copies | Result |
|---|---|
| #100's own tests with the patch | 225 tests, 223 pass, 0 fail, 2 skipped |
| Our 50 scenarios with the patch and no accepted gaps | All 50 exact, 0 wrong confident |
| What changed in the expected answers for that run | Only order labels: no invented end date, and the source type |

**Before taking it:** an open-ended order stays until the feed withdraws it. If Delhi's circular 1056 stays in the feed next to circular 56, parents get `CHECK_BOTH_SOURCES`. So whoever adds a replacement must also mark the old order withdrawn.

## Questions for Vedanshu

1. **A school notice with no end date** (Jaipur hours and uniform, Sanskriti hybrid). We send a date by which someone must look again. After it, the instruction stops and the parent gets "day not covered". We suggest `openEnded` with a `reviewBy` date that gives `CHECK_SCHOOL` once it has passed. Not in the patch, because it changes how coverage works.
2. **Replacing an order:** is marking it withdrawn enough, or do you want a `supersedes` field?
   Today a withdrawn order counts as a source we couldn't use, so the answer stays `PARTIAL` even when the new order is fine.
3. **The order feed is down and the school has no notice.** The parent gets `UNSUPPORTED_DAY`, the same as for a day nobody covers. Should it say that orders couldn't be checked?
4. **The smaller gaps below:** now, later or never?

[`feed.test.mjs`](feed.test.mjs) shows what happens today when orders are late, down, withdrawn or replaced. No old or
broken order is ever shown, and the school's own answer always stays.

## What we would test once questions 2 and 3 are decided

These describe what a parent must and must not be told. The field names are yours to choose. `feed.test.mjs` pins today's behaviour, so those lines will fail and need changing when it changes.

| | Given | Then | Never |
|---|---|---|---|
| W1 | Circular 1056 is withdrawn, 56 is active. Class III, 21 January 2026 | Only 56 is in force. The answer is not marked partial for that reason | 1056 shown as in force |
| W2 | The only order is withdrawn, and the school has its own notice | The school's answer, and no order | "Orders couldn't be checked" |
| W3 | The only order is withdrawn, and the school has no notice | Whatever you choose for a day nobody covers | The withdrawn order, or "school is open" |
| W4 | An order is withdrawn, and the feed for another issuer is down | The second issuer is named as not checked | The two states mixed up |
| F1 | The feed is down or too old, and the school has no notice | The parent learns that orders couldn't be checked | Words that mean "no restrictions" |
| F2 | The feed is down, and the school has a notice | The school's answer, and that orders couldn't be checked. Today: yes | The last order we saw |
| F3 | The feed works and holds no order for this class and day | A different answer from F1 | "Couldn't be checked" |

Also for you to decide: is a withdrawn order kept anywhere a parent or reviewer can see it?

## Where each kind of instruction stands

| Instruction | In #100 today | Still missing |
|---|---|---|
| District order without a school notice | `authorityAction`, with the school's own answer kept apart | Nothing |
| School decision against an order | `CHECK_BOTH_SOURCES` | Nothing |
| Boarders return | `HOSTEL_RETURN`, filtered on the phone | Nothing |
| Requested or required arrival | `REQUEST`, `RULE`, `STATED` | Nothing |
| Own transport or school bus | `FAMILY_DROP_OFF`, `FAMILY_PICK_UP`, and `journey` for the bus | Whether the classes are printed or our reading: `scopeBasis` |
| Bus there and back, 70 and 40 minutes | One `journey` each way, as text | `offsetMinutes` as a number |
| Bus follows the new hours, no time given | Nothing | `FOLLOWS_SCHOOL_HOURS`, with `timing: NOT_GIVEN`. Never a worked-out pickup time |
| Online, hybrid, in person, stop in person | All four, also as order effects | Nothing |
| Remedial classes continue | `REMEDIAL_CONTINUES` gives `CHECK_TIMETABLE` | `timetable: NOT_GIVEN` |
| The break does not apply to X and XII | Those classes are left out of it | A line that says so |
| Uniform and packing while attendance is unknown | `IF_ATTENDING_CAMPUS` | Nothing |
| Academic year | `academicPeriod` on a school notice | The session on `SESSION_START`, and which X and XII a reopening means |

`mapping.csv` has the same for each of the 42 family instructions, with the proposed fields.
