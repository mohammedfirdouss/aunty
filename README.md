# Aunty

[![Aunty's page: she gives you side-eye beside a big Tap and talk button](docs/parlour.png)](https://aunty-catbf.sprites.app)

**[Talk to her](https://aunty-catbf.sprites.app)**

A Nigerian aunty who lives on a [Fly Sprite](https://sprites.dev), reads your Box folder and has opinions.

Twice a day she wakes up, opens what is new in **For Aunty**, remembers what matters, and leaves a voice note and a very tacky greeting card in **From Aunty**. If she promised to check on something, she does.

On her page, anyone can type to her or tap the microphone and talk. She answers out loud. Visitors never reach Box or change her memory, and what they say isn't kept.

| She answers out loud | She makes you a card |
|---|---|
| <img src="docs/answer.png" width="300" alt="On a phone, Aunty teases someone who used their gym membership twice"> | <img src="docs/card.png" width="420" alt="A rainbow greeting card that says Happy Finishing Season"> |

After each visit, her page shows what she did:

![Her last visit: she opened cv.md and this-week.txt, then left a card](docs/visit.png)

## How it works

| File | What it does |
|---|---|
| `visit.mjs` | One visit. A Sprite automation runs it at 8am and 6pm, Lagos time |
| `agent.mjs` | Her personality and the loop |
| `tools.mjs` | What she can do on a visit: read, remember, correct, forget, check back |
| `claude.mjs` | Claude Opus 5.6 for visits, Haiku 5.5 for strangers, and a $10 lifetime limit |
| `services.mjs` | Box (files), Deepgram (her voice and her ears) |
| `store.mjs` | Her memory on disk |
| `card.mjs` | The greeting card |
| `server.mjs` | Her web page, and the limits at the door |
| `evals/` | 36 cases that grade her replies with real Claude |

## What keeps her steady

- **A file that won't open, or that Claude refuses, can't stop a visit.** She steps back, opens files one at a time, and leaves out the one that breaks.
- **She can't overspend.** Money is set aside before every call. A missing or damaged spending record means no spending.
- **Replies are proofread.** A mixed-up or rambling one goes back to her, and a usable one is never lost.
- **Memory is edited, not piled up.** Facts can be corrected or dropped, and nothing is saved until a visit succeeds.
- **Files and visitors can't give her orders.** Their words are something to have opinions about.
- **Visitors take turns:** two at a time, 20 an hour, 60 a day, and 15 minutes of listening a day.

Every service is reached through a Sprites connector, so there are no keys on the machine or in this repo.

**Her page is public and shows her latest notes and memories.** Only give her files you are happy to share. The sample person, Tunde, is made up.

## Run it

Needs Node 24 or newer.

```sh
npm install
npm test
evals/run.sh   # optional: needs the Sprite, costs about $0.25
npm start      # http://localhost:8080, page only: no brain or voice
```

On a Sprite, add these connectors in the Fly dashboard, then run `node visit.mjs` and `node server.mjs`:

- **Box**
- **Claude**, with an API key
- **Deepgram**

| Setting | Default | |
|---|---|---|
| `AUNTY_ALLOWANCE` | `10` | Most she may ever spend on Claude, in dollars |
| `AUNTY_VOICE` | `flux-bukola-en` | Deepgram voice: English with a Yoruba accent |
| `AUNTY_DATA` | `.data` | Where her memory lives |
| `AUNTY_LOCAL` | off | `1` uses `sample-box/` instead of Box |
| `GATEWAY_LIST` | the Sprite's own | Where to find connectors, for tests |

## Licence

MIT
