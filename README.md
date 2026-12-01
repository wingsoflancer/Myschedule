# My Schedule

A routine-based schedule and calendar that runs entirely in your browser — no install, no account, no server.

Open `index.html` in a browser to use it. Your data is saved in the browser (localStorage); use **Export** / **Import** to back it up or move it to another device.

## Features

- **Routines per type of day** — set one routine for weekdays, one for weekends and one for holidays (with optional variations for specific weekdays). Every day on the calendar gets the right routine automatically.
- **Manual entry** — add one-off entries to any day, swap or add a routine for a single day, or skip an activity just for today.
- **Calendar** — month and week views, with weekends and public holidays marked automatically. Toggle tracking or mark your own holidays.
- **Public holidays for 226 countries**, including states / regions, calculated offline.
- **Light, dark and automatic themes.**

## Project layout

| File | What it is |
| --- | --- |
| `index.html` | Page structure |
| `styles.css` | All styling (light and dark themes) |
| `app.js` | App logic |
| `vendor/` | [date-holidays](https://github.com/commenthol/date-holidays) v3.39.2 for offline holiday data |

## Credits

Holiday data: [date-holidays](https://github.com/commenthol/date-holidays) (ISC and CC-BY-SA-4.0 — see `vendor/date-holidays-LICENSE`), with [Nager.Date](https://date.nager.at) as an online fallback.
