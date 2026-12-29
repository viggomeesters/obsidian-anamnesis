# Anamnesis

Your health in one place, as notes you own. Log a complaint, and Anamnesis asks how it is going until it is over. Next to it come your measurements, a fitness test twice a year, your medication and the data of your Oura ring or Withings scale, so you (or an agent you trust) can see what belongs together.

![The overview: a question about an open complaint with one-tap answers, open complaints, weight, sleep and heart rate, and facts worth a look](docs/images/overview-dark.png)

> Tested on desktop (Linux); the narrow layout was tried in a window as wide as a phone, not on a phone. Not in the Obsidian community directory yet. Screenshots show an invented family. Changes are in the [changelog](CHANGELOG.md).

## Why

A sore neck is written down on the day it hurts and never closed. Two years later nobody knows how long it took, how often it came back, or that it started a week after a new medicine. Anamnesis treats a complaint like a ticket: it opens, it gets short updates, and it closes with an end date. Everything is a plain note in your vault.

## What it does

- **Complaints that open and close.** One-time (a cut), recurring (a neck that comes back) or chronic (eczema that flares up and calms down). When it is time, a small question appears: *Gone*, *Better*, *Same* or *Worse*. One tap and it is saved. "Gone" asks since when; a guess is fine, and so is not knowing.
- **Every time it came back.** Complaints with the same name belong together, and a timeline shows your years at a glance.
- **Measurements.** Weight, waist, blood pressure, temperature and more. BMI and waist to height follow by themselves.
- **A fitness test, twice a year.** Seven short tests that say something about healthy ageing: push-ups, sit and rise, sit and reach, balance with your eyes closed, reaction time, grip strength and waist to height.
- **Tracker data from a zip.** Drop the export of Oura or Withings in; Anamnesis keeps one value per day per metric in a small CSV. Import again next month: new days are added, and days the export changed are updated.
- **Medication**, with start and end, because a new complaint can be a side effect.
- **Worth a look.** Facts counted from your records, such as a complaint that began days after a new medicine, or a heart rate variability well under your usual. No diagnosis.
- **A health brief.** Everything on one page: for your doctor, or with instructions for an AI agent.
- **For the whole family.** Each person has their own records; children do not get the adult tests and ratios.

| Complaints over the years | Trackers, with open complaints shaded |
| --- | --- |
| ![Open and earlier complaints with a timeline over ten years](docs/images/complaints-dark.png) | ![Charts of sleep, readiness, heart rate variability and heart rate](docs/images/trackers-light.png) |

Anamnesis keeps records. It does not diagnose and gives no medical advice.

## Install

Until it is in the community directory, install it by hand:

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/viggomeesters/obsidian-anamnesis/releases/latest).
2. Put them in `<vault>/.obsidian/plugins/anamnesis/`.
3. Restart Obsidian and turn on **Anamnesis** under **Settings → Community plugins**.

## Use

Click the heart in the ribbon, or run **Anamnesis: Open**. Start with yourself, then **Log complaint** or **Measure**. The menu with three dots holds the fitness test, medication, the import, the health brief and people.

Commands: *Open*, *Log a complaint*, *Ask how it is going now*, *Add a measurement*, *Do the fitness test*, *Add medication*, *Import tracker data*, *Make a health brief*.

### When it asks

A new complaint is asked about after a few days, sooner when it is severe, and less often the longer it lasts. A chronic complaint is asked about while it flares up. A complaint is asked about at most once a day on each device; when Anamnesis is open, the question is in the overview instead. You can turn the pop-up questions off in the settings; the overview keeps showing what is due.

### Dates you no longer know

A start or end can be a day, a month (`2023-03`) or only a year (`2016`). Anamnesis shows what you know and does not make a day up.

### Import

- **Oura**: ask for an export of your data under your account on the Oura website.
- **Withings**: download your data in the app, under your profile.
- **Anything else**: a CSV by itself, not in a zip, with the columns `date,metric,value`, for example `2026-03-14,weight,82.4`. The metric names are in [docs/data-format.md](docs/data-format.md).

From a zip, Anamnesis opens only the files it knows by name, and uses them only when their columns match. Account details and serial numbers in an export are not read, and the zip is not kept.

## Your notes

Every record is one note, found by its `category` property and not by its folder. The format is in [docs/data-format.md](docs/data-format.md); it stays readable without this plugin and works in Bases and search.

With [Bubble Vault](https://github.com/viggomeesters/obsidian-bubble-vault) the records are event packages in an *Anamnesis* dossier with your vault's own style, and every update is a chat bubble. Without it they are plain notes with the same properties. In a vault with a Bubble Vault profile, a record made on desktop also gets a Finder link, which holds the full path of your vault; keep that in mind when you share a note.

If you use [Headache Diary](https://github.com/viggomeesters/obsidian-headache-diary), your headache days and preventive medication show up here, when the diary keeps its days as Bubble Vault events. They stay in the diary; Anamnesis only reads them.

## Settings

- **Folder**: where new records go. Empty means an *Anamnesis* folder is made with the first record.
- **Ask how it is going**: the pop-up questions about open complaints.
- **Headache Diary belongs to**: whose diary it is, if you share a vault.

## Privacy and access

- **Network:** none. The plugin makes no requests and sends nothing anywhere.
- **Vault access:** to find your records, the plugin lists the vault's Markdown files and looks at their properties through Obsidian's metadata cache; it uses its own records and those of Headache Diary (pain, medication, dates). In a vault with a Bubble Vault profile it also looks through the file names for `vault-event-status.base` when it makes a record. It reads the text of its own records, its own CSV files, and `.bubble-vault/profile.toml` when that exists.
- **Writes:** its own records and data files, and the folder note of its own dossier when that does not exist yet (made by Bubble Vault, if you use that). Its settings, with the folder and names you chose, are in its `data.json`; which complaints were asked about today is kept on the device. It never deletes a note.
- **Clipboard:** only written, when you press a copy button in the health brief. What you paste into an AI service leaves your device; that choice is yours.
- **Files outside the vault:** only an export you choose or drop yourself.

Health data is sensitive. Anyone who can open your vault, or the place it syncs to, can read it.

## Development

```bash
npm ci
./scripts/check.sh
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [how the screenshots are made](docs/screenshots.md). Tests and screenshots use invented people only. Report a security problem as [SECURITY.md](SECURITY.md) describes.

## License

[MIT](LICENSE)
