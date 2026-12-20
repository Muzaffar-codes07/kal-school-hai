# The winter API (#100): what was agreed, and what is still open

Checked against #100 at `c82e568`. Vedanshu owns the contract. Nothing on that branch was changed from here.

## Agreed and fixed

Vedanshu accepted these four on 20 December and built them in `c82e568`. The replay confirms each one, so
`known-gaps.json` is empty.

| Was wrong | Case | Now |
|---|---|---|
| Old campus hours stayed after a later notice moved the class online | GRD-1, GRD-2 | Gone for the classes the later notice covers. Other classes keep theirs |
| "Till further orders" needed an end date nobody printed | PRB-OPEN-ORDER | `openEnded: true`, and no date is shown |
| "To be announced" lasted one day | PRB-TBA-18 | `ROUTINE_PENDING` can cover several days, up to a limit a person chose |
| A press release looked like a signed order | PRB-KAR-TYPE | `sourceType`. Left out when nobody has confirmed it |

Also new there: `supersedes` for an order that replaces another, and `orderCheck: UNAVAILABLE` when the feed is
down and nothing else covers the day.

## Found while checking `c82e568`

The last two are pinned as "today" tests, and the first inside the test for each broken feed, so a fix will show up as a failing line here.

| | What happens | Test | Suggestion |
|---|---|---|---|
| 1 | The school has no notice, and the order feed is too old, expired or for another day. The parent gets the same answer as for a day nobody covers. Only a feed that fails outright is named | `feed.test.mjs`, first group | Give `orderCheck: UNAVAILABLE` whenever the feed can't be used. Keep the plain answer for a fresh feed with no order |
| 2 | A later notice extends the break. The answer is `NO_CLASS`, but the phone still says "Hostel return: 13 February" or "New session: 17 February" | `replay.test.mjs`, "an extended break" | Show "check with the school" in place of the old date. Don't just drop it: boarders can be due back on the last day of a break |
| 3 | Order B replaces order A. B is then withdrawn or expires, and A comes back as the answer, marked only `PARTIAL` | `feed.test.mjs`, "brings the older order back" | `CHECK_SCHOOL`, until someone decides which one holds |

A smaller one: with `sourceType` left out, a press release can replace the older order. Only one marked
`SIGNED_ORDER` is protected.

## Questions

1. **Delhi circulars 1056 and 56.** Same office, both with a signature on the PDF. 56 does not say that it replaces
   1056. Linking them is our reading, so nothing is linked here and parents would get `CHECK_BOTH_SOURCES`. Who
   confirms such a link, and where is that written down?
2. **School notices with no end date** (Jaipur, Sanskriti) still stop at a limit we chose. Agreed for now, since the
   answer doesn't show that date. After it the parent gets "day not covered".
3. **The smaller gaps below:** now, later or never?

## Where each kind of instruction stands

| Instruction | In #100 today | Still missing |
|---|---|---|
| District order without a school notice | `authorityAction`, with the school's own answer kept apart. `openEnded` and `sourceType` | Nothing |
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
