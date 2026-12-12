# Draft Pick Quiz

A self-contained **Magic: The Gathering Limited** winrate & draft trainer powered by **17Lands**, **Scryfall**, and **MTGJSON** — built to deploy cleanly to **Vercel** (`draftpickquiz.vercel.app`) with fully automated 12-hour data syncs published via **GitHub Actions + GitHub Pages**.

## Features

- **Two Game Modes (Single Dynamic Card Viewer)**
  - **Higher / Lower:** Compares two random pack-eligible cards from the set with an animated count-up reveal, optional **Autonext** timer, and **Smart Mode** (pairs constrained within `5%` GIH WR or `2.0` ALSA).
  - **Draft Simulator:** Full **8-seat pod** using exact **MTGJSON** Play/Draft Booster collation (alt-arts, showcase/borderless/foil sheets, bonus sheets, Special Guests, and WUBRG color balancing — with automatic standard Play Booster fallback for brand-new day-1 sets). Includes **Current Color Identity** filtering, **"Pick Anyway"** for low-data cards, and an interactive MTGA-style **Deck Builder** with a collapsible right-hand Sideboard.
- **Metrics & Grace Tolerance**
  - Toggle between **Winrate in Hand (GIH WR)** and **ALSA** (lower is better).
  - Answers within **±1.0% GIH WR** (`Within 1% Margin`) or **±0.50 ALSA** (`Within .5 Margin`) count as correct.
  - Low-sample cards (where 17Lands hides stats for low `n`) appear in simulated packs faded out as `Not Enough Data`.
- **Standard Paper Sets Only & Automatic Set Maintenance**
  - Automatically filters out MTGA-only sets, Alchemy, Cubes, and non-Standard supplemental sets.
  - Shows the **past 3 sets** as Scryfall SVG icon + code bubbles plus a **See All Sets** modal grouped by release year.
  - Every 12 hours, GitHub Actions refreshes the past 2 sets, detects and pulls any newly released Standard set (with day-1 Scryfall fallback → automatic MTGJSON upgrade once published), and detects newly added formats (`QuickDraft`) without any manual intervention.
- **Dark Mode (default) & Light Mode**, plus in-memory per-configuration **Performance History**.

---

## Deploying to Vercel (`draftpickquiz.vercel.app`) + GitHub Pages

1. **Push this repository to GitHub (`main` starts with zero data files).**
2. **Run the initial GitHub Action & enable GitHub Pages:**
   - Go to **Actions → 12-Hour 17Lands Data Pull (GitHub Pages) → Run workflow** (`mode: initial`).
   - Go to **Settings → Pages** → Source: **Deploy from a branch** → branch **`gh-pages`**, folder **`/ (root)`**.
   - Your auto-synced JSON feed is live at `https://<your-username>.github.io/<your-repo>/data`.
3. **Connect the GitHub repo to Vercel:**
   - Import the repo in Vercel and name the project **`draftpickquiz`** (`draftpickquiz.vercel.app`).
   - Add one Environment Variable in Vercel:
     ```
     NEXT_PUBLIC_DATA_BASE_URL=https://<your-username>.github.io/<your-repo>/data
     ```
   - Deploy! All data is served statically from GitHub Pages with zero Vercel serverless function calls or timeouts.

---

## Running Locally

```bash
npm install

# Pull all Standard sets locally (or refresh latest 2 sets with `npm run pull:latest`)
npm run pull:initial

# Start local dev server at http://localhost:3000
npm run dev
```

---

*Card winrate and ALSA data courtesy of [17Lands](https://www.17lands.com). Card imagery and set icons via [Scryfall](https://scryfall.com). Booster collation via [MTGJSON](https://mtgjson.com). Not affiliated with or endorsed by 17Lands or Wizards of the Coast.*
