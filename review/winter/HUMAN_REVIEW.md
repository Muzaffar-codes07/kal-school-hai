# Source check and human review

**State: OPEN.** Claude Code did the checks in the first two tables on 20 December 2026. They don't replace a
person. Every box below is for a person, and none is ticked. `second_reviewer` stays `PENDING` on all 44 rows, and
`HINDI_PENDING_NATIVE_SPEAKER` stays on every wording. Don't write reviewers' names in this file.

## Not settled by this file

- **RJ1-07, its days and classes are our interpretation.** The circular prints neither for the buses. Monday to Saturday comes from
  the hours printed above the sentence. It is shown only where a start and an end are printed for that class and day.
- **LDK1-02, who it applies to, is still unresolved for Kendriya Vidyalayas.** They get no answer until that is settled.
- **D56 still needs a personal source review by the owner of this dataset,** on the scanned page. Claude Code's reading doesn't count as one.
- **42 of 42 means the instructions registered in `clauses.csv`.** It doesn't mean every instruction in all seven circulars, and it
  doesn't mean that each one applies to every class. RJ1-07, 09 and 10 are held back on purpose for some.
- **Nothing here is approved by a person.** The Hindi isn't reviewed either.

## The seven originals

Each PDF was downloaded again that day. All seven have the SHA-256 in `sources.csv`. Each page was opened as an image
and compared with the quotes, dates and classes in `clauses.csv`.

| Document | Original source | Hash verified | Relevant quotation verified | Date/scope verified | Language review | Status |
|---|---|---|---|---|---|---|
| B092, Bal Bharati, Noida | Internet Archive copy. The school's own address now returns a web page, not the PDF | Yes | 16 of 16, text and page image | 15 and 16 January 2024 printed. IX to XII for the bus and private transport lines is our reading. 18 January is our limit | English original. Hindi wording pending | Human check pending |
| LDK1, LAHDC Kargil | Ladakh information department. `ladakh.gov.in` has an expired certificate | Yes | 3 of 3, text and page image | Both dates, X and XII, "Government and Private" and Anganwadi printed. The dates of LDK1-02 and 03 come from the paragraph before | English original. Hindi wording pending | Human check pending. Press release, not the signed order |
| HP3, DAV New Shimla | School site, plain HTTP only | Yes | 8 of 8, text and page image. HP3-02 runs over two lines of the table | Every date printed. The calendar has no issue date. Who "present board classes" are is our reading | English original. Hindi wording pending | Human check pending |
| RJ1, Ryan Edunation, Jaipur | Internet Archive copy. The school's site has a certificate fault | Yes | 10 of 10, text and page image | Start date, hours and the days of those hours printed. Days for bus, uniform, drop-off and gate are our reading, and so is 31 March 2024 | English original. Hindi wording pending | Human check pending |
| S14, Sanskriti | Official address | Yes | 2 of 2, text and page image | Classes printed. 15 December is read from "tomorrow" in the next paragraph. 16 December is our limit | English original. Hindi wording pending | Human check pending |
| D1056, Delhi Directorate of Education | Official address | Yes | 2 of 2, text and page image | Nursery to V and "till further orders" printed. The number 1056 is handwritten | English original. Hindi wording pending | Human check pending |
| D56, Delhi Directorate of Education | Official address | Yes | 3 of 3, **page image only** | VI to IX and XI, X and XII, "immediate effect until further orders" printed. "Up to Class V" is read as Nursery, Prep and I to V | English original. Hindi wording pending | Human check pending, with the scan itself |

**D56.** Page 1 is a scan with no text layer, so no test can check it. It was read from the page image at 130 dpi. The text is
clear, and these passages are there word for word:

- Paragraph 2: "are directed to conduct normal (in physical mode) classes in schools for students of classes VI to IX & XI"
- Paragraph 2: "The classes for students up to Class V will be mandatorily conducted in a Hybrid Mode i.e. both in physical and
  online mode (wherever online mode is feasible)", followed by "with immediate effect until further orders"
- Paragraph 3: "classes for students of Classes X and XII are being conducted in physical mode and shall continue"

## A separate technical check

On 20 December the API side repeated the technical checks on this branch, as it was before the RJ1-07 fix, and reported the result to
us in a message. It isn't recorded on GitHub yet. It confirmed 50 of 50 expected answers, 42 of 42 registered instructions, 23
sibling comparisons, 46 of 46 tests, the seven PDF hashes, and the D56 quotes against the scanned page. It also found that the
Jaipur bus line reached classes with no printed hours. That is fixed, so **the replay part of this check has to be repeated**.

It isn't the owner's source review or a native speaker's review of the Hindi, so it ticks none of the boxes below.

## The two new lines

| | RJ1-07, buses | LDK1-02, break exception |
|---|---|---|
| Printed | "The School buses shall ply on their routes accordingly." | "However, this shall not apply to Class 10th and 12th students, for whom remedial classes will continue as per the existing arrangement." |
| Sent as | `transport` `FOLLOWS_NEW_HOURS` | Order `BREAK_EXEMPT`, `PRESS_RELEASE`, X and XII, 15 December 2025 to 10 March 2026 |
| Our reading | I to X from Monday to Saturday, Pre Primary from Monday to Friday. The sentence prints no day and no class. "Accordingly" points to the hours above it, and those are the classes and days they are printed for | "This" is the winter vacation in the paragraph before, so its dates are used |
| Still unknown | Every stop time, how much later buses run, and whether one runs for XI, XII or Pre Primary on Saturday. Those families see no bus line | The timetable, and whether any given day has a class |
| Never | A time, a delay, a route, a trip, proof of school | "Normal school day", or a replacement for LDK1-03 |

LDK1-02 and LDK1-03 quote the same sentence and are sent as two orders, so either can be traced or withdrawn alone.

## Jaipur: who the uniform, the drop-off time and the gate time are for

Read again from the page image on 20 December. Printed, each as a line of its own, with no class and no weekday:

- RJ1-08: "Also kindly note, from Tuesday (28th Nov) onwards students have to wear winter uniform."
- RJ1-09: "Parents are requested to drop their kids last by 8:25 AM."
- RJ1-10: "School gate will close at 8:30 AM"

The only hours printed are I to X (Monday to Friday 8:30 to 2:30, Saturday 8:30 to 12:30) and "Pre Primary Classes" (Monday to Friday 8:30
to 12:30). The circular never mentions XI, XII, Nursery, LKG or UKG. The [CBSE record](https://saras.cbse.gov.in/SARAS/AffiliatedList/AfflicationDetails/1730830)
shows the school as Senior Secondary, for a period that starts on 1 April 2025. That says nothing about 2023.

SUPPORTED: the circular says it. INTERPRETED: a fair reading that a person has to confirm. UNKNOWN: not enough to say anything.

| Instruction | Class | Day | Source support | What the parent gets | Reason |
|---|---|---|---|---|---|
| RJ1-08 uniform | I to X | Monday to Saturday | SUPPORTED | "If attending campus: Required" | "Students", with no exception, and school hours are printed |
| RJ1-08 uniform | Pre Primary | Monday to Friday | SUPPORTED | Same | Same |
| RJ1-08 uniform | Pre Primary | Saturday | INTERPRETED | Same | "Students" covers them if they come in. No Saturday hours are printed |
| RJ1-08 uniform | XI, XII | Monday to Saturday | INTERPRETED | Same | "Students" covers them if the school has them |
| RJ1-08 uniform | Nursery, LKG, UKG and other young classes | Monday to Saturday | INTERPRETED | Same | "Students" covers them. The class names aren't printed |
| RJ1-09 drop-off 8:25 | I to X | Monday to Saturday | SUPPORTED | 8:25, as a request to families | The start is printed as 8:30 |
| RJ1-09 drop-off 8:25 | Pre Primary | Monday to Friday | SUPPORTED | Same | Same |
| RJ1-09 drop-off 8:25 | Pre Primary | Saturday | UNKNOWN | Nothing. Check with school | No start is printed, so 8:25 may not be their time |
| RJ1-09 drop-off 8:25 | XI, XII | Monday to Saturday | UNKNOWN | Nothing. Check with school | Same |
| RJ1-09 drop-off 8:25 | Nursery, LKG, UKG and other young classes | Monday to Saturday | UNKNOWN | Nothing. Check with school | It isn't printed that "Pre Primary" means them |
| RJ1-10 gate 8:30 | I to X | Monday to Saturday | SUPPORTED | "Gate 8:30", apart from the lesson hours | The gate closes when their lessons start |
| RJ1-10 gate 8:30 | Pre Primary | Monday to Friday | SUPPORTED | Same | Same |
| RJ1-10 gate 8:30 | Pre Primary | Saturday | INTERPRETED | Held back. Check with school | True of the gate, but beside a class with no hours it looks like a timetable, and the API can't add "if attending" to a time |
| RJ1-10 gate 8:30 | XI, XII | Monday to Saturday | INTERPRETED | Held back. Check with school | Same |
| RJ1-10 gate 8:30 | Nursery, LKG, UKG and other young classes | Monday to Saturday | INTERPRETED | Held back. Check with school | Same |
| All three | Every class | Sunday, and before 28 November 2023 | UNKNOWN | "Day not covered" | No Sunday hours are printed, and the notice starts on the 28th |

None of these says that there is school on a given day. The answer stays "check with school" for every class.

"What the parent gets" is the API's answer, with the uniform also in the phone helper. Tested on `b7b37c2`: the page's own code turns that
answer into the stamp "Check with school" for every class. The page doesn't read v2 yet, and has no place for the uniform, the drop-off
or the gate. The phone helper shows neither time, and has no "check with school" line of its own here.

## For a person to confirm

- [ ] **Sources.** The seven originals say what `clauses.csv` says: quote, date, class, and rule or request.
- [ ] **D56.** The three passages above, read on the scanned page itself.
- [ ] **RJ1-07, meaning.** "Buses follow the revised school hours. Stop times are unknown." is a fair reading.
- [ ] **RJ1-07, days.** Monday to Saturday is right for I to X, and Monday to Friday for Pre Primary, although no day is printed
      for the buses.
- [ ] **RJ1-07, classes shown.** I to X and Pre Primary. No class is printed for the buses either.
- [ ] **RJ1-07, classes held back.** XI, XII, and Pre Primary on Saturday see nothing about a bus, because the circular prints no
      hours for them. So do Nursery, LKG, UKG and the other names for young classes: it only says "Pre Primary Classes", and
      we don't assume which names that covers at this school.
- [ ] **RJ1-07, what a family may do with it.** The line says how the school's buses run in general. It doesn't show that there is
      school that day, that this child has a seat, or when to be at the stop. For that the family has to ask the school.
- [ ] **RJ1-08, uniform.** "Students" means every student, also in a class the circular gives no hours for, and "if attending campus" is
      enough of a limit.
- [ ] **RJ1-08, Pre Primary.** The youngest classes have a winter uniform too. The circular makes no exception for them.
- [ ] **RJ1-09, drop-off.** 8:25 is right for I to X from Monday to Saturday and Pre Primary from Monday to Friday, as a request and never as a
      bus time. It is right to hold it back from everyone else.
- [ ] **RJ1-10, gate.** Same classes and days. Held back where no hours are printed. That is a precaution. It doesn't say the gate works
      differently for those classes.
- [ ] **Jaipur, class names.** Does "Pre Primary Classes" cover Nursery, LKG and UKG at this school? If yes, they get the Pre Primary
      hours, bus line, drop-off and gate time together.
- [ ] **Jaipur, XI and XII.** Did the school have them in 2023-24? The circular never mentions them.
- [ ] **LDK1-02.** X and XII only, for the dates of the break, and no claim that their school is open.
- [ ] **LDK1-03.** It stands beside LDK1-02, and "check the timetable" is the right thing to tell these families.
- [ ] **Kargil, Kendriya Vidyalayas.** Still unresolved: their own calendar has other dates, so nothing is shown for them.
- [ ] **Hindi.** A native speaker has read every `say_hi` and `never_say_hi` in `wording.csv`. W07 and W11 are the two new lines.
- [ ] **End dates we chose.** Noida 18 January 2024, Jaipur 31 March 2024, Sanskriti 16 December 2025.
- [ ] **Signatures.** D1056 and D56 show one. A person decides whether they may be called signed orders.
- [ ] **What is left out.** 42 of 42 counts the instructions in `clauses.csv`, not everything the notices print. S14 also
      has tests in physical mode on 15 December, the camera and attendance rule, pre-boards offline and advice to wear N95 masks.
      B092 has a period table, and HP3 has the rest of the year.
- [ ] **The 50 cases** are development tests with answers written by Claude Code. They are not a blind test, and they say
      nothing about accuracy at a new school.
