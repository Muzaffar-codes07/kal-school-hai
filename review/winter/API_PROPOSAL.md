# The winter API (#100 and #117): what was agreed, and what is still open

Checked against #117 at `b7b37c2`. Vedanshu owns the contract. Both are merged into `main`. Neither has an
active policy on AWS, so no parent sees any of this.

## Agreed and fixed

Vedanshu accepted these four on 20 December and built them in `c82e568`. The replay confirms each one, so
`known-gaps.json` is empty.

| Was wrong | Case | Now |
|---|---|---|
| Old campus hours stayed after a later notice moved the class online | GRD-1, GRD-2 | Gone for the classes the later notice covers. Other classes keep theirs |
| "Till further orders" needed an end date nobody printed | PRB-OPEN-ORDER | `openEnded: true`, and no date is shown |
| "To be announced" lasted one day | PRB-TBA-18 | `ROUTINE_PENDING` can cover several days, up to a limit a person chose |
| A press release looked like a signed order | PRB-KAR-TYPE | `sourceType`. Left out when nobody has confirmed it |

Three more, found while checking `c82e568` and fixed in `77ae90e`:

| Was wrong | Now | Test |
|---|---|---|
| A feed that was too old, expired or for another day looked like a day nobody covers | `orderCheck: UNAVAILABLE`. A feed that was read and holds no order still gives the plain answer | `feed.test.mjs`, first group |
| A later notice extended the break, and the phone still said "Hostel return: 13 February" | "Check with school", with both notices cited and no date. Day pupils don't get the hostel line | `replay.test.mjs`, "an extended break" |
| A replaced order came back when its replacement was withdrawn or expired | `CHECK_SCHOOL`, no order shown, for the classes concerned only | `feed.test.mjs`, "does not bring the older order back" |

Fixed in `cd2a2af`, from Muzaffar's review and question 4 of the last version:

| Was wrong | Now | Test |
|---|---|---|
| An old empty order feed counted as a check | `checkedAt` for each office. Too old, missing or in the future is `UNAVAILABLE` | `feed.test.mjs`, "empty, last checked" |
| An order that can't be used gave the plain "not covered" | `UNAVAILABLE`, or the office is named beside the school's answer | `feed.test.mjs`, "not registered", "do not know" |
| A feed that was read and holds nothing still named the office as unavailable | Not named | `feed.test.mjs`, "withdrawn", "empty" |
| The replacing order had ended, and the school's plan was still shown as settled | `CHECK_BOTH_SOURCES`, and the phone says to contact the school | `feed.test.mjs`, "the order that counts" |

Added by Vedanshu in `b7b37c2`, for the two family instructions that had no place in the API:

| Had no place | Now | Test |
|---|---|---|
| RJ1-07: buses follow the new hours, no time given | `transport` can be `FOLLOWS_NEW_HOURS`. It makes no trip, delay or pickup time | `mappings.test.mjs`, "RJ1-07" |
| LDK1-02: the break leaves out X and XII | `BREAK_EXEMPT`, an order of its own beside `REMEDIAL_CONTINUES`. Against a `VACATION` for the same class it gives `CHECK_BOTH_SOURCES` | `mappings.test.mjs`, "LDK1-02", "a vacation order" |

A replacement that has ended still has to stay in the feed. If both records are dropped, nothing shows that the
old order had ended.

## Questions

1. **Delhi circulars 1056 and 56.** Same office and file number, but 56 does not name 1056. `replacements.csv` has
   what speaks for and against a link. Nothing is linked, so parents would get `CHECK_BOTH_SOURCES` for Nursery to V.
   Who confirms it? Not B alone: we wrote the rows.
2. **School notices with no end date** (Jaipur, Sanskriti) still stop at a limit we chose. Agreed for now, since the
   answer doesn't show that date. After it the parent gets "day not covered".
3. **One web address per issuer.** Delhi puts its circulars on `edudel.nic.in` and on `www.edudel.nic.in`. With one
   stable issuer, the API drops an order from the other address. Circular 1056 is the same file on both, so the
   register now uses `www` for both circulars. Whoever writes the live feed has to do the same. An order from the
   other address is now reported as a failed check.
4. **The smaller gaps below:** now, later or never?
5. **The bus line for classes with no printed hours** (Jaipur: Pre Primary on Saturday, XI and XII). The API side found
   that those families saw it too. The adapter now sends it only for a class and day with a printed start and end, so this
   needs no change in the API. `HOLD` isn't used for the rest: it comes out as `CONFLICT`, and the circular doesn't
   contradict itself. For Vedanshu to decide: the API still accepts `FOLLOWS_NEW_HOURS` without any hours. Should it?
6. **A gate time for a class with no printed hours.** "School gate will close at 8:30 AM" is true of the gate for everybody, but in
   `hours` it reads like that child's timetable. `preparation` has `IF_ATTENDING_CAMPUS`; `hours` has nothing like it. We hold the
   gate time back for those classes. Later, could `hours` carry the same condition? Not needed for the submission.
7. **What the page can show.** The page reads v1. Its own code, given these answers, shows "Check with school", but has no place for
   `hours` or `conditionalPreparation`, and prints `FOLLOWS_NEW_HOURS` as it is. The phone helper has the uniform and the bus line, but
   not `hours`, and no "check with school" line of its own here. A screen for v2 (#71) needs all four.

## Where each kind of instruction stands

| Instruction | In `main` today | Still missing |
|---|---|---|
| District order without a school notice | `authorityAction`, with the school's own answer kept apart. `openEnded` and `sourceType` | Nothing |
| School decision against an order | `CHECK_BOTH_SOURCES` | Nothing |
| Boarders return | `HOSTEL_RETURN`, filtered on the phone | Nothing |
| Requested or required arrival | `REQUEST`, `RULE`, `STATED` | Nothing |
| Own transport or school bus | `FAMILY_DROP_OFF`, `FAMILY_PICK_UP`, and `journey` for the bus | Whether the classes are printed or our reading: `scopeBasis` |
| Bus there and back, 70 and 40 minutes | One `journey` each way, as text | `offsetMinutes` as a number |
| Bus follows the new hours, no time given | `transport` `FOLLOWS_NEW_HOURS`, sent only where hours are printed. The phone says stop times are unknown | That the classes and days are our reading: `scopeBasis` |
| Online, hybrid, in person, stop in person | All four, also as order effects | Nothing |
| Remedial classes continue | `REMEDIAL_CONTINUES` gives `CHECK_TIMETABLE` | `timetable: NOT_GIVEN` |
| The break does not apply to X and XII | Left out of `VACATION`, and `BREAK_EXEMPT` says so | Nothing |
| Uniform and packing while attendance is unknown | `IF_ATTENDING_CAMPUS` | Nothing |
| Academic year | `academicPeriod` on a school notice | The session on `SESSION_START`, and which X and XII a reopening means |

`mapping.csv` has the same for each of the 42 family instructions, with the proposed fields.
