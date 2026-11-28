<img src="assets/icon.svg" width="64" height="64" alt="">

# KanjiLock

A personal PWA for kanji handwriting practice that earns screen time. It follows your Anki schedule, so words you're reviewing in Anki come up for writing on the same days.

## How it works

- **Today's set**: a few words per day (the number is up to you), picked in this order: words you missed in Anki today, words that are new in Anki today, words you added yourself, then words that are due.
- **Writing**: each stroke is checked against KanjiVG data for shape, position, direction and order. New words go study → trace → write from memory. Words you miss come back at the end of the session and again the next day.
- **Time**: each minute of active writing earns a set number of minutes (×3 by default; idle time doesn't count). You can unlock for 5/10/15/30 minutes or a custom amount, go into debt up to a limit you set, and lock early to get unused minutes back.
- **Extra practice**: more due words, reviewing words ahead of schedule, or any Jōyō kanji or word you pick.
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

Deploy on your server:

```sh
cd deploy && docker compose up -d --build
tailscale serve --bg --https=8450 http://127.0.0.1:3005
```

Then open `https://your-server:8450` in Safari on the iPhone (with Tailscale on) and use Share → Add to Home Screen. The app keeps working offline when the server can't be reached.

## Blocking apps on iOS

A web app can't block other apps by itself. KanjiLock hands the unlock length to a Shortcut, and a Shortcuts automation sends you back to the Home Screen when you open a blocked app while you have no time left. Step-by-step setup is in the app under Settings → Lock setup.

## Develop

```sh
npm install
npm run dev      # http://localhost:5173 (also on your LAN)
npm test         # stroke matcher, Anki reader, scheduler
npm run build    # typechecks app + server, outputs dist/
ANKI_PROFILE_DIR=/path/to/profile npm run serve
```

`npm run data` rebuilds `public/data/kanji.json`. `npm run icons` rebuilds the icons.

## Credits

- Stroke data: [KanjiVG](https://kanjivg.tagaini.net) © Ulrich Apel, CC BY-SA 3.0
- Kanji dictionary: KANJIDIC2 © EDRDG, CC BY-SA 4.0, via [kanji-data](https://github.com/davidluzgouveia/kanji-data)
