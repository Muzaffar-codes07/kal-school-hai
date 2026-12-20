# Sanskriti, 20 January 2026: the four things to wear or bring

A check of `contracts/v2/s20-preparation.json` (#117, `b7b37c2`, now in `main`), for the Sanskriti replay. It isn't part of the winter
dataset in `review/winter`, and isn't counted there.

**State: OPEN.** Claude Code compared the candidate with the [original PDF](https://sanskritischool.edu.in/News2026/Jan/JAN%2020_School%20_Offline%20Class%20Advisory.pdf)
on 20 December 2026, page image and text. The SHA-256 matches (`a6949b5f…`). A person still has to confirm it. Nothing may be
activated or published from this table. **The classes and the replay window of F07 to F10 need human review:** neither is printed beside them.

| Candidate fact | Original S20 quotation | Obligation | Grade scope | Replay applicability | Verification result |
|---|---|---|---|---|---|
| S20-F07, mask | "Wear N95 masks and RFID at all times during school hours." | Supported as required. It is a plain instruction, without "must" | None printed, only "students" | No date printed. See below | Supported. Classes and dates are our reading |
| S20-F08, RFID | The same sentence | As F07 | As F07 | As F07 | Supported. The notice says "RFID", not "card" |
| S20-F09, uniform | "Students must wear their winter uniform." | Supported: "must" | As F07 | As F07 | Supported. Classes and dates are our reading |
| S20-F10, tiffin | "Bring a packed tiffin from home." | Supported as required. A plain instruction, without "must" | As F07 | As F07 | Supported. Classes and dates are our reading |

**What the candidate adds to the notice**

- **Classes I to IX and XI.** The heading says "Important Instructions for students" and names no class. The list is the set the replay
  already uses. It leaves out Nursery, which this notice does mention, and X and XII, which it doesn't.
- **21 to 22 January.** The notice brings VI to IX and XI back "from tomorrow, Wednesday, January 21, 2026" and prints no end. The end is
  the end of our replay, not of the school's rule.
- **Only on campus.** "During school hours" supports it for mask and RFID. For uniform and tiffin it is our reading. Mira's day is hybrid, so
  Mira sees the list only if the family chooses campus.

**What it leaves out.** The next sentence: "Visits to the canteen are discouraged due to poor air quality." That is advice, not a
rule (S20-F11). The tiffin line reads better with it.

**They can't go in alone.** A notice is published whole. The four have to be sent with the five clauses already there: S20-junior, S20-request,
S20-senior, S20-exam and S20-transport. Sent by themselves, they would remove the school's decision for that day.

**For a person to confirm**

- [ ] The four quotes, and "required" for each
- [ ] Classes I to IX and XI, and whether Nursery belongs
- [ ] 21 and 22 January, as the limit of the replay only
- [ ] F07 to F10 reviewed in `examples/S20.json`, where they are still `draft`
