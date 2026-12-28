// Fills a scratch vault with an invented family, for trying the plugin and for
// screenshots: node scripts/make-fixtures.mjs <vault folder>
// It writes through the plugin's own record code, so the notes are what the plugin writes.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { styleFromProfile } from "../src/activity.ts";
import { complaintRecord, measurementRecord, packageName, recordText, slugify } from "../src/records.ts";
import { addDays, applyUpdate, dateKey, updateText } from "../src/model.ts";
import { writeRows } from "../src/trackers.ts";

const vault = process.argv[2];
if (!vault || !existsSync(`${vault}/.obsidian`)) throw new Error("Give the folder of a scratch vault.");
const folder = "dossiers/anamnesis";
const profile = `${vault}/.bubble-vault/profile.toml`;
const place = { style: styleFromProfile(existsSync(profile) ? readFileSync(profile, "utf8") : null), folder, base: vault, status: "" };
const today = dateKey(new Date());
const ago = (n) => addDays(today, -n);
const write = (record, data) => {
	const name = packageName(record.date, record.slug);
	mkdirSync(`${vault}/${folder}/${name}`, { recursive: true });
	if (data) writeFileSync(`${vault}/${folder}/${name}/${name}.csv`, data);
	writeFileSync(`${vault}/${folder}/${name}/${name}.md`, recordText(place, record));
};
const person = (name, born, sex, main) => write({ kind: "person", date: ago(400), created: ago(400), title: name, slug: slugify(`person ${name}`), fields: { person: name, born, sex, main: main || null }, bubbles: [{ date: ago(400), time: "09:00", text: `Records of ${name} start here.` }] });
person("Robin", "1988-04-12", "male", true);
person("Sam", "1990-09-02", "female");
person("Pip", addDays(today, -520), "female");

const complaint = (who, name, course, area, start, severity, text, updates = []) => {
	const first = /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : ago(300);
	const record = complaintRecord({ person: who, name, course, area, started: start, severity, text, checkin: "" }, first, "08:15");
	const fm = { ...record.fields };
	for (const [n, update, level, note, ended] of updates) {
		const input = { update, severity: level, text: note ?? "", ended };
		applyUpdate(fm, input, ago(n));
		record.bubbles.push({ date: ago(n), time: "20:40", text: updateText(input) });
	}
	record.fields = fm;
	write(record);
};
complaint("Robin", "Neck pain", "recurring", "Neck", ago(9), 7, "Woke up with it. One sharp spot on the left.", [[7, "worse", 8, "Slept four hours."], [4, "better", 5]]);
complaint("Robin", "Neck pain", "recurring", "Neck", ago(420), 5, "", [[405, "gone", null, "Went away after a week of stretching.", ago(408)]]);
complaint("Robin", "Cut in finger", "one-time", "Hand", ago(150), 4, "Kitchen knife. No stitches needed.", [[140, "better", 2], [125, "gone", null, "Closed.", ago(126)]]);
complaint("Robin", "Blocked ear", "recurring", "Ears", "2023-03", 3, "", [[290, "gone", null, "", "2023-06"]]);
complaint("Robin", "Blocked ear", "recurring", "Ears", ago(640), 3, "After swimming.", [[610, "gone", null, "", ago(612)]]);
complaint("Robin", "Blocked ear", "recurring", "Ears", ago(230), 2, "", [[212, "gone", null, "Drops helped.", ago(214)]]);
complaint("Robin", "Eczema", "chronic", "Hands", "2016", 3, "Worse in winter.", [[250, "calm", 1], [30, "flare", 4, "Cold weather."]]);
complaint("Robin", "Dizziness", "one-time", "Head", ago(48), 4, "When standing up.", [[40, "gone", null, "", ago(41)]]);
complaint("Pip", "Ear infection", "one-time", "Ears", ago(3), 6, "Fever of 39.1.", [[1, "same", 6]]);
complaint("Sam", "Hay fever", "chronic", "Nose", "2005", 4, "", [[180, "calm", 1]]);

const measure = (who, n, values, note = "") => write(measurementRecord(who, ago(n), "07:10", values, note, ago(n), "07:12"));
measure("Robin", 380, { height: 184, waist: 95, weight: 92.4 });
measure("Robin", 372, { pushups: 17, sit_rise: 9, balance_sec: 41, reaction_ms: 262, grip: 51, waist: 95 });
measure("Robin", 196, { pushups: 24, sit_rise: 9.5, sit_reach: 4, balance_sec: 55, reaction_ms: 248, grip: 50, waist: 92 }, "Left leg is the weaker one.");
measure("Robin", 60, { systolic: 128, diastolic: 81, pulse: 61 });
measure("Robin", 200, { systolic: 134, diastolic: 84, pulse: 64 });
measure("Robin", 12, { waist: 90, weight: 86.1, systolic: 124, diastolic: 78, pulse: 58 });
measure("Pip", 2, { temperature: 39.1 });
measure("Pip", 20, { weight: 10.4, height: 79 });

write({ kind: "medication", date: ago(56), created: ago(56), title: "Exampline", slug: "exampline", fields: { person: "Robin", medication: "Exampline", dose: "50 mg", started: ago(56), reason: "Blood pressure" }, bubbles: [{ date: ago(56), time: "10:00", text: "💊 Exampline 50 mg" }] });

// A repeatable "random" walk, so screenshots do not change.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
const rows = [];
for (let n = 700; n >= 1; n--) {
	const date = ago(n);
	const sick = n <= 9 ? 1 : 0;
	const season = Math.sin(n / 58);
	rows.push({ date, metric: "hrv", value: Math.round(46 + 5 * season + 6 * rnd() - 12 * sick) }, { date, metric: "readiness", value: Math.round(79 + 4 * season + 7 * rnd() - 9 * sick) }, { date, metric: "resting_hr", value: Math.round(54 - 2 * season + 2 * rnd() + 6 * sick) }, { date, metric: "sleep_hours", value: Math.round((7.2 + 0.7 * rnd() - 1.2 * sick) * 100) / 100 }, { date, metric: "steps", value: Math.round(7600 + 3200 * rnd()) });
}
const track = (source, data) => write({ kind: "tracker", date: ago(1), created: ago(1), title: `${source} data Robin`, slug: `${source}-robin`, fields: { person: "Robin", tracker: source, data: `${packageName(ago(1), `${source}-robin`)}.csv`, first: data[0].date, last: data[data.length - 1].date, imported: ago(1) }, bubbles: [{ date: ago(1), time: "12:00", text: "📥 Export read" }] }, writeRows(data));
track("oura", rows);
const weight = [];
for (let n = 700; n >= 2; n -= 3) weight.push({ date: ago(n), metric: "weight", value: Math.round((86 + 6.5 * Math.min(1, n / 380) + 0.5 * rnd()) * 10) / 10 });
track("withings", weight);
console.log(`Wrote an invented family to ${vault}/${folder}`);
