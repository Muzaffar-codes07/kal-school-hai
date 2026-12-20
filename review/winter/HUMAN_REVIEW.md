# Source check and human review

**State: OPEN.** Claude Code did the checks in the first two tables on 20 December 2026. They don't replace a
person. Every box below is for a person, and none is ticked. `second_reviewer` stays `PENDING` on all 44 rows, and
`HINDI_PENDING_NATIVE_SPEAKER` stays on every wording. Don't write reviewers' names in this file.

## Not settled by this file

- **RJ1-07, Monday to Saturday, is our interpretation.** The circular prints no day for the buses.
- **LDK1-02, who it applies to, is still unresolved for Kendriya Vidyalayas.** They get no answer until that is settled.
- **D56 still needs a personal source review by the owner of this dataset,** on the scanned page. Claude Code's reading doesn't count as one.
- **42 of 42 means the instructions registered in `clauses.csv`.** It doesn't mean every instruction in all seven circulars.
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

## The two new lines

| | RJ1-07, buses | LDK1-02, break exception |
|---|---|---|
| Printed | "The School buses shall ply on their routes accordingly." | "However, this shall not apply to Class 10th and 12th students, for whom remedial classes will continue as per the existing arrangement." |
| Sent as | `transport` `FOLLOWS_NEW_HOURS` | Order `BREAK_EXEMPT`, `PRESS_RELEASE`, X and XII, 15 December 2025 to 10 March 2026 |
| Our reading | Monday to Saturday. The sentence prints no day and no class. "Accordingly" points to the hours above it, which are printed for Monday to Saturday | "This" is the winter vacation in the paragraph before, so its dates are used |
| Still unknown | Every stop time, how much later buses run, and whether one runs for a class with no printed hours | The timetable, and whether any given day has a class |
| Never | A time, a delay, a route, a trip, proof of school | "Normal school day", or a replacement for LDK1-03 |

LDK1-02 and LDK1-03 quote the same sentence and are sent as two orders, so either can be traced or withdrawn alone.

## For a person to confirm

- [ ] **Sources.** The seven originals say what `clauses.csv` says: quote, date, class, and rule or request.
- [ ] **D56.** The three passages above, read on the scanned page itself.
- [ ] **RJ1-07, meaning.** "Buses follow the revised school hours. Stop times are unknown." is a fair reading.
- [ ] **RJ1-07, days.** Monday to Saturday is right, although no day is printed for the buses.
- [ ] **RJ1-07, classes.** Pre Primary on Saturday, XI and XII see the line too, because it names no class. The circular
      prints no hours for them. Keep it, or limit the line to classes and days with hours?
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
