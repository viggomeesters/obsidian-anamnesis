# Data format

Every record is a Markdown note with properties. The `category` property makes it a record; the folder does not matter. A date is a day (`2026-03-14`), a month (`2026-03`) or a year (`2026`) where the table says so. A property that is missing is unknown.

Each record is an event package in the shape of Bubble Vault, also in a vault without it: `<dossier>/YYYYMMDD-<slug>/YYYYMMDD-<slug>.md`, with event properties and style classes. A Bubble Vault profile gives them the vault's own style and adds a Finder link on desktop, which holds the full path of the vault on that computer. The date in the name is the first day the start can mean.

## Person: `category: health-person`

| Property | Meaning |
|---|---|
| `person` | The name; every other record points to it with the same name |
| `born` | Day, month or year |
| `sex` | `male` or `female` |
| `main` | `true` for the person shown first |

## Complaint: `category: health-complaint`

One note per episode. Episodes with the same `complaint` of the same person are shown together.

| Property | Meaning |
|---|---|
| `person`, `complaint`, `area` | Whose, what, where |
| `course` | `one-time`, `recurring` or `chronic` |
| `status` | `active`, `resolved`, or `calm` for a chronic complaint |
| `started`, `ended` | Day, month or year. Resolved without `ended` means the end is not known |
| `severity` | 0 to 10, the last known |
| `trend`, `updated` | The last update and its day |
| `checkin` | The day to ask how it is going |
| `managed_in` | Another place that keeps the details |

The background, such as where an older complaint comes from, is text under `## Context`. Updates are entries under `## Activity`, one callout each, starting with `Started`, `Better`, `Same`, `Worse`, `Gone`, `Flaring up` or `Calm`.

## Measurement: `category: health-measurement`

`person`, `date`, `time` and one property per metric, with a key from the list below.

## Medication: `category: health-medication`

`person`, `medication`, `dose`, `started`, `ended`, `reason`.

## Tracker: `category: health-tracker`

One note per tracker per person: `person`, `tracker` (`oura`, `withings` or `other`), `data`, `first`, `last`, `days`, `metrics`, `imported`. The values are in the CSV that `data` names, next to the note (without `data`: the same name as the note), with the columns `date,metric,value`: one value per day per metric. On a day with a value from more than one source, a measurement you typed goes first, then Oura, then Withings, then other data.

## Metrics

| Key | Name | Unit | Accepted |
|---|---|---|---|
| `weight` | Weight | kg | 1 to 400 |
| `height` | Height | cm | 30 to 250 |
| `waist` | Waist | cm | 20 to 250 |
| `systolic` | Blood pressure, upper | mmHg | 50 to 260 |
| `diastolic` | Blood pressure, lower | mmHg | 30 to 180 |
| `pulse` | Pulse | bpm | 25 to 230 |
| `temperature` | Temperature | °C | 30 to 44 |
| `body_fat` | Body fat | % | 2 to 70 |
| `muscle` | Muscle mass | % | 10 to 98 |
| `water` | Body water | % | 20 to 80 |
| `pushups` | Push-ups | - | 0 to 300 |
| `sit_rise` | Sit and rise | 0 to 10 | 0 to 10 |
| `sit_reach` | Sit and reach | cm | -60 to 60 |
| `balance_sec` | Balance, eyes closed | s | 0 to 3600 |
| `reaction_ms` | Reaction time | ms | 80 to 2000 |
| `grip` | Grip strength | kg | 0 to 120 |
| `vo2max` | VO₂ max | - | 10 to 95 |
| `sleep_hours` | Sleep | h | 0 to 24 |
| `sleep_score` | Sleep score | - | 1 to 100 |
| `readiness` | Readiness | - | 1 to 100 |
| `hrv` | Heart rate variability | ms | 1 to 300 |
| `resting_hr` | Lowest heart rate at night | bpm | 25 to 150 |
| `temp_deviation` | Skin temperature, deviation | °C | -10 to 10 |
| `spo2` | Blood oxygen | % | 60 to 100 |
| `vascular_age` | Vascular age | years | 10 to 110 |
| `steps` | Steps | - | 0 to 150000 |
| `activity_score` | Activity score | - | 1 to 100 |
| `active_calories` | Active calories | kcal | 0 to 15000 |

BMI and waist to height are worked out and not stored.
