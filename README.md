# Kal School Hai?

*"Is there school tomorrow?"*

A school sends out a notice, then another one that changes it. Kal School Hai? shows a parent what the notices mean for each child: who goes in, what moved, and the line in the notice that says so.

Built for [Winter Hacks 2026](https://www.wemakedevs.org/aws/winter).

**The demo:** Wednesday 21 January 2026, using two real notices from Sanskriti School, Delhi. Class VIII goes back to campus, Class IV stays hybrid, and a unit test moves to 22 January. If the older notice arrives last, the answer doesn't change. This is a historical replay with fictional children. School times, reports, weather, traffic and news on the page are sample data, and there is no live bus or pickup time.

**Try it:** https://main.d2m1475z9zuogj.amplifyapp.com

**Status:** the page, the v1 API and the storage are live on AWS in Sydney. Both notices were reviewed and published there on 18 December 2026. The page was last updated on 20 December. A newer v2 API runs as a separate stack. No policy is active on it, and the page doesn't use it.

## Start here

You need Node.js 22 or newer.

```sh
npm ci                  # installs the packages
npm test                # checks the shared examples and the code
npm run mock -- after   # local API with example replies, at http://127.0.0.1:4174
npm run web             # in a second terminal: the page, at http://127.0.0.1:4175
```

[contracts/README.md](contracts/README.md) explains the requests and replies. [docs/TEAM.md](docs/TEAM.md) has everyone's tasks and deadlines.

## Who owns what

| Owner | Area | Folders |
|---|---|---|
| A · Vedanshu | Decisions and API | `src/domain` `src/api` `contracts` |
| B · Shivam | Circulars and review | `src/ingest` `review` `examples` |
| C · Tuhin | Parent screen and video | `web` `demo` |
| D · Muzaffar | AWS, storage and integration | `infra` `src/store` `tests/integration` |

## How we work

1. Pick your task from the [issues](https://github.com/Muzaffar-codes07/kal-school-hai/issues) and move it on the project board.
2. Start a short branch named after your role, such as `c/family-screen`.
3. Run `npm test`, then open a small pull request that says `Closes #<issue>`.
4. Ask the reviewer named for your role in [docs/TEAM.md](docs/TEAM.md).
5. If `main` breaks, fix it or undo the change before starting anything new.

To change anything in `contracts`, ask A first and update the example request and reply together.

**Never commit** AWS keys, `.env` files, original PDFs or real children's details.

AI assistants follow [AGENTS.md](AGENTS.md), which tells them to keep the issues and the board up to date.

## Sources

- [Sanskriti School notice, 18 January 2026](https://sanskritischool.edu.in/News2026/Jan/January18.pdf)
- [Sanskriti School notice, 20 January 2026](https://sanskritischool.edu.in/News2026/Jan/JAN%2020_School%20_Offline%20Class%20Advisory.pdf)
- [Sanskriti School notice, 14 December 2025](https://sanskritischool.edu.in/News2025/Dec/DECEMBER%2014%2C2025.pdf)

[docs/CREDITS.md](docs/CREDITS.md) credits the fonts, packages and people. [docs/WRITEUP.md](docs/WRITEUP.md) is the project write-up.

## License

[MIT](LICENSE). The school's notices, the fonts and the packages keep their own terms, see [docs/CREDITS.md](docs/CREDITS.md).

## AI tools used

- Claude Code
- Codex
- ChatGPT

Add any other tool you use here. The submission has to list them all.
