<p align="center"><img src="public/icon256.png" width="112" alt=""></p>

# Greenline PDF Editor

### The PDF editor that doesn't choke on construction drawings.

500 MB merged drawing sets. A0 sheets traced from CAD with millions of lines. 1,500-page specifications. Scanned tender books. The files that make ordinary PDF editors freeze, run out of memory or quietly crash are the files Greenline was built for. Free, offline, open source.

<p align="center"><img src="brand/greenline/screenshots/measure.png" width="900" alt="Greenline measuring room areas, a corridor length and a count of doors on an A1 floor plan, with the Counts and totals panel open"></p>

## Why it exists

I'm an engineer in the tendering department of a main contractor. Every tender lands as a pile of huge PDFs, and I lost too many hours watching PDF programs hang on them. So I built one that doesn't: speed and stability came first, then the measuring and markup tools a tender needs.

It was built with **Claude 5.5** by Anthropic. I set the requirements and tested it on real tender files; Claude wrote the code.

## Numbers, not adjectives

| | |
|---|---|
| A 317 MB scanned book | opens in **under half a second** |
| A 46 MB sheet of 15 million pen strokes that almost no PDF program could open | opens and draws, simplified to 481 thousand strokes **with no visible change** |
| A 1.26 GB merged drawing set | saves in **about 6 seconds** |
| A drawing engine running out of memory on a monster page | **restarts by itself**; the window and your work carry on |

How: pages are read from disk only as they're needed, never the whole file at once. Drawing, editing and batch jobs each run in their own background engine (a drawing engine can use up to 4 GB), so one overloaded engine can't take the app down with it. An engine that dies is restarted with your file from its last automatic copy.

## What it does

- **Take-off measuring:** set the scale or calibrate on a known dimension, then length, area *with* perimeter, count, and count by tag (e.g. every D-01 door mark on a plan). Corners snap to the drawing - ends, middles and perpendicular - with Ortho, a crosshair and a magnifier for exact points, and any outline can be continued from any corner; totals go straight to Excel.
- **Markups:** clouds, callouts, arrows and text boxes formatted like a word processor; stamps, including your own company seal from a scan.
- **Pages:** merge, extract, insert, reorder and rotate thousands of pages; combine files straight from Windows Explorer's right-click menu.
- **Drawing sets:** "Link the sheets" links every "see A-301" to that sheet and adds a Sheets bookmark group; a Layers panel turns CAD layers on and off, on screen, in print and in exports.
- **Scans:** OCR in English, Arabic, Malayalam and Russian, fully offline.
- **Languages:** menus and messages in English, Arabic (beta, right to left), Malayalam (beta) and Russian (beta). Text in all four can be typed, found and printed. Missing yours? Ask for it in Settings › Language.
- **Export:** BOQs and schedules to Excel, documents to Word.
- **Print:** A0 sheets fitted onto A3 or A4, or at actual size for drawings to scale, with a preview of every sheet; or just a marked part of a sheet, enlarged to the paper.
- **Optional:** an AI assistant (Claude, ChatGPT or DeepSeek, with your own key) and an offline translator.

<p align="center"><img src="brand/greenline/screenshots/zoom.gif" width="800" alt="Zooming from a whole A1 sheet into a 1:50 unit plan"></p>

| | |
|---|---|
| <img src="brand/greenline/screenshots/markup.png" alt="A cloud, a callout and a text box on a unit plan"> | <img src="brand/greenline/screenshots/measure-dark.png" alt="The same take-off in the dark theme"> |

<sub>The screenshots use a made-up drawing, not a real project: <a href="brand/greenline/screenshots/sample-floor-plan.pdf">try it yourself</a>.</sub>

## Private by design

Your files never leave your PC. The only things that go online are update checks (here, on GitHub), the translator's one-off language download, the AI assistant only when you use it, problem reports only when you send them (see below), the anonymous user count (see below; you can turn it off), and, on Linux, the spelling check's dictionary.

**AI assistant.** It does nothing until you add a key of your own for Claude, ChatGPT or DeepSeek. Nothing of your files goes out in the background: only the pages the panel lists, with your question or for a translation, when you press Send or Translate. They go to the service you chose (Anthropic for Claude, OpenAI for ChatGPT, DeepSeek for DeepSeek), and that service bills your own account. DeepSeek's servers are in China, by DeepSeek's privacy policy. Apart from that, the app only checks a key with its service when you save it and asks the service for its list of models; neither carries anything from a file. What a service does with what it receives is set by its own terms, not by this app. Translating on this PC needs no key and sends none of your pages.

**Spelling check on Linux.** The first time it is needed, the app downloads the dictionary for your language from Google's servers. This is how the browser engine inside the app gets its dictionaries, and Google sees your internet address and the language asked for, as with any download. The words you type are checked on your PC and are not sent anywhere. On Windows the app uses only Windows' own spelling checker and downloads nothing.

## Counting users

The app counts how many installs there are, to see how popular it is. Nothing more. It asks you on first start; one click turns it off.

- **Sent, once a day:** a random number made on your PC (not linked to you), the app version, and Windows or Linux. Nothing else.
- **Not sent:** your name, PC name, files, folders, settings or what you do in the app.
- **Kept:** the developer's [small open receiver](reports-receiver/worker.js) keeps the number only in scrambled form (a hash), for 30 days after you last use the app, and adds up counts per day, week and month. The totals are kept for about a year; nobody can look up a person. Your internet address, which any connection shows, is used in scrambled form for an hour to stop floods of pings, and is not kept with the count.
- **What it cannot tell:** who you are, how often you start the app, or what you open. Two PCs, or two Windows users on one PC, count as two.
- **Turn it off:** Settings › Privacy › "Count me as a user of this app" (or answer "Turn it off" in the first-start window). Nothing is sent after that, and the random number is deleted from your PC.

## Install

**Windows 10/11.** Download **Greenline PDF Editor Setup &lt;version&gt;.exe** from [Releases](https://github.com/nabilmunla/greenline-pdf-editor/releases/latest) and run it. No admin rights needed.

The setup isn't code-signed yet, so Windows may say "Windows protected your PC": click **More info**, then **Run anyway**.

**Linux** (64-bit: Mint, Ubuntu, Debian, Fedora and the like). Two choices, both in [Releases](https://github.com/nabilmunla/greenline-pdf-editor/releases/latest):

- **.deb** (Mint, Ubuntu, Debian): double-click `greenline-pdf-editor_<version>_amd64.deb` and click **Install** (asks for your password). It appears in the menu.
- **AppImage** (any distribution, no install): right-click `Greenline-PDF-Editor-<version>-x86_64.AppImage` → Properties → Permissions → tick **Allow executing file as program**, then double-click it. It adds itself to the menu. Keep it somewhere you can write to (your home folder): it updates by replacing itself.

Settings › **Make it the default for PDFs** opens PDFs in it on double-click.

New versions are announced inside the app (it asks before downloading anything), with what changed in every version since yours. Every update is signed by the publisher and checked before it's installed.

## Reporting problems

**File › Report a problem** sends your words to the developer, anonymously. No GitHub account needed.

- **Sent:** what you type, the picture of the window if you keep it, the app and Windows (or Linux) versions, memory, and the app's recent log.
- **Taken out first:** your user name, the PC's name, every file name, folder and path. The time is rounded to the hour.
- **Never sent:** your PDF files. (The picture of the window, if you keep it, shows whatever is on screen: untick it when that's private.)
- **Crash reports** are **off** until you turn them on (Settings › Help). Only crashes from then on are sent. The same page lists what's sent, with an example.
- **Where they go:** the developer's own [small open receiver](reports-receiver/worker.js), hosted on Cloudflare. No analytics or crash-reporting company. Like any web host, Cloudflare sees your internet address; the receiver doesn't keep it. Read only by the developer, deleted after 6 months.

Prefer to talk in public? [Open an issue](https://github.com/nabilmunla/greenline-pdf-editor/issues).

## Building from source

Needs Node.js 22, Python 3 (with Pillow), Go 1.24 and `rsvg-convert`; for the Linux packages also `mksquashfs` (squashfs-tools) and `dpkg-deb`.

```
npm ci
npm run build        # the app (dist/) and its background engines
npm test             # unit tests
node_modules/.bin/electron . --no-sandbox     # run it
python3 scripts/publish.py <out>              # Windows setup + update package, Linux AppImage + .deb
```

`publish.py` signs the update list with `keys/update-signing-key.pem`, which is not in this repository: make your own key pair for your own builds (`electron/updsig.cjs` holds the public key copies trust). The sample drawings and scans used by most end-to-end tests aren't published either.

## Licence

Free and open source under the **GNU Affero General Public License v3 or later** (see [LICENSE](LICENSE)). It has to be: the editing engine, [MuPDF](https://mupdf.com), is AGPL. You may use, change and share it; if you pass on a changed copy, pass its source with it. Every other part keeps its own licence: see `public/THIRD-PARTY-NOTICES.txt`.
