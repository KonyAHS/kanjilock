<div align="center">

<img src="assets/icon.svg" alt="KanjiLock logo" width="112" height="112">

# KanjiLock 漢字ロック

**Write kanji to earn screen time.**<br>
A handwriting practice PWA that follows your Anki schedule and locks your phone until you've done your writing.

[![GitHub stars](https://img.shields.io/github/stars/KonyAHS/kanjilock?style=flat&logo=github&color=32534b)](https://github.com/KonyAHS/kanjilock/stargazers)
[![TypeScript](https://img.shields.io/badge/TypeScript-React%20PWA-32534b?logo=typescript&logoColor=white)](#develop)
[![Node](https://img.shields.io/badge/node-23.6%2B-32534b?logo=node.js&logoColor=white)](#server)
[![Platform](https://img.shields.io/badge/platform-iOS%20Safari-c9a46c?logo=apple&logoColor=white)](#blocking-apps-on-ios)
[![License](https://img.shields.io/badge/license-MIT-c9a46c)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/KonyAHS/kanjilock?color=c9a46c)](https://github.com/KonyAHS/kanjilock/commits)

[How it works](#how-it-works) · [Anki](#anki) · [Server](#server) · [Blocking apps](#blocking-apps-on-ios) · [Develop](#develop)

</div>

## How it works

- **Today's set**: a few words per day (the number is up to you), picked in this order: words you missed in Anki today, words that are new in Anki today, words you added yourself, then words that are due.
- **Writing**: each stroke is checked against KanjiVG data for shape, position, direction and order. New words go study → trace → write from memory. Words you miss come back at the end of the session and again the next day.
- **Time**: each minute of active writing earns a set number of minutes (×3 by default; idle time doesn't count). You can unlock for 5/10/15/30 minutes or a custom amount, go into debt up to a limit you set, and lock early to get unused minutes back.
- **Extra practice**: drilling the words you already wrote today (without changing their schedule), more due words, reviewing words ahead of schedule, or any Jōyō kanji or word you pick.
- **Learned**: a tab listing the kanji and words you wrote today (or any earlier day), with the ones you missed marked. Tap a kanji to trace it or write it again without changing its schedule, or write them all. Each kanji has a memory note; your notes are also listed and searchable there, and a kanji's note shows up right after you write it in a session.
- **Reminders**: with the server, KanjiLock can push one of your notes (with its kanji) every so often, outside quiet hours. Turn it on under Settings → Reminders, from the Home Screen app (iOS 16.4+). Tapping a reminder opens that kanji.
- **Offline**: the app shell and kanji dictionary are precached. Stroke data for words due in the next N days (3 by default) is saved to IndexedDB, and you can also save all Jōyō kanji at once.

## Anki

**With the KanjiLock server (recommended).** The server serves the app and adds a read-only Anki API. When the app opens (at most every 15 minutes), or when you tap **Sync now**, the server:

1. asks your running Anki to sync with AnkiWeb through AnkiConnect, then
2. reads a copy of `collection.anki2` (plus its WAL) and returns the notes, due dates and review history.

It never writes to the collection. The first sync asks which decks to use and which field holds the word, reading, meaning and sentence; after that it runs on its own. If you review on AnkiWeb or another device, KanjiLock picks it up on the next sync.

**Without a server.** Export your deck as an `.apkg` with **Include scheduling information** turned on, then import it under Settings → Anki.

Either way, when Anki has rescheduled a card, KanjiLock follows Anki's date; otherwise it keeps its own writing schedule.

## Server

`server/server.ts` runs on Node 23.6+ with no build step for the server itself. Environment variables:

| Variable | Meaning |
|---|---|
| `ANKI_PROFILE_DIR` | Folder that contains `collection.anki2`, mounted read-only |
| `ANKICONNECT_URL` | AnkiConnect URL, used to trigger the AnkiWeb sync (optional) |
| `PORT` | Default `3005` |
| `SYNC_MIN_GAP_S` | Minimum seconds between AnkiWeb syncs (default `60`) |
| `DATA_DIR` | Writable folder for reminder keys, the push subscription and a copy of your notes (default `./data`, `/data` in Docker) |
| `PUSH_SUBJECT` | Contact URL that push services require on each reminder; nothing is emailed (default `https://github.com/KonyAHS/kanjilock`) |

<details>
<summary><b>Deploy with Docker</b></summary>

<br>

```sh
cd deploy
ANKI_PROFILE_DIR="/path/to/Anki2/User 1" TZ=Europe/London docker compose up -d --build
```

Or put those variables in `deploy/.env` (git-ignored) and run plain `docker compose up -d --build`.

The container listens on `127.0.0.1:3005`. iOS needs HTTPS for a Home Screen app with push, so put it behind a reverse proxy or, for example, [Tailscale Serve](https://tailscale.com/kb/1312/serve):

```sh
tailscale serve --bg --https=8450 http://127.0.0.1:3005
```

Then open the HTTPS address in Safari on your iPhone and use Share → Add to Home Screen. The app keeps working offline when the server can't be reached.

</details>

> [!WARNING]
> The server has no login. Anyone who can reach it can read your Anki notes, so keep it on localhost or a private network such as a tailnet.

## Blocking apps on iOS

A web app can't block other apps by itself. KanjiLock sends the "unlocked until" time to one Shortcut (`KanjiLock`), and an "App is opened" automation runs that same shortcut, which goes back to the Home Screen when the time is up. Settings → Lock setup has an **Add to Shortcuts** button plus the automation steps (iOS doesn't let apps install automations).

The shortcut is generated by `npm run shortcut`, which writes `public/KanjiLock.unsigned.shortcut` and signs it into `public/KanjiLock.shortcut` through RoutineHub's HubSign service (iOS only imports signed shortcuts). On a Mac you can sign it yourself instead:

```sh
shortcuts sign --mode anyone --input public/KanjiLock.unsigned.shortcut --output public/KanjiLock.shortcut
```

## Develop

```sh
npm install
npm run dev      # http://localhost:5173 (also on your LAN)
npm test         # stroke matcher, Anki reader, scheduler, push encryption
npm run build    # typechecks app + server, outputs dist/
ANKI_PROFILE_DIR=/path/to/profile npm run serve
```

`npm run data` rebuilds `public/data/kanji.json`. `npm run icons` rebuilds the icons.

## Credits

- Stroke data: [KanjiVG](https://kanjivg.tagaini.net) © Ulrich Apel, CC BY-SA 3.0
- Kanji dictionary: KANJIDIC2 © EDRDG, CC BY-SA 4.0, via [kanji-data](https://github.com/davidluzgouveia/kanji-data)

## Contributing

KanjiLock is made for my own use, but bug reports and suggestions are welcome.

## License

[MIT](LICENSE). Stroke data and the kanji dictionary keep their own licenses (see [Credits](#credits)).
