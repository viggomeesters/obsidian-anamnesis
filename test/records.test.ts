import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STYLE, readBubbles } from "../src/activity.ts";
import { complaintRecord, measurementRecord, readContext, recordText, slugify, yamlValue } from "../src/records.ts";
import { insights } from "../src/insights.ts";
import { briefText } from "../src/brief.ts";
import { parseUpdate, toComplaint, toMedication } from "../src/model.ts";
import { parse } from "yaml";

const place = { style: { ...DEFAULT_STYLE, author: "Sam", profile: true }, folder: "dossiers/anamnesis", base: "/home/sam/my vault", status: "" };

test("a new complaint is an event package note that reads back as the same complaint", () => {
	const record = complaintRecord({ person: "Sam", name: "Neck pain", course: "one-time", area: "Neck", started: "2026-11-08", severity: 8, text: "One spot: sharp", checkin: "2026-11-14" }, "2026-11-12", "05:23");
	const text = recordText(place, record);
	const fm = parse(text.split("---\n")[1]) as Record<string, unknown>;
	assert.deepEqual([fm.type, fm.category, fm.event_date, fm.created], ["event", "health-complaint", "2026-11-08", "2026-11-12"]);
	assert.equal(toComplaint("x", fm)?.severity, 8);
	assert.match(text, /\[Finder\]\(file:\/\/\/home\/sam\/my%20vault\/dossiers\/anamnesis\/20261108-neck-pain\)/);
	assert.ok(!recordText({ ...place, style: DEFAULT_STYLE }, record).includes("file://"), "no path on disk without a Bubble Vault profile");
	assert.match(text, /> \*\*\[\[dossiers\/anamnesis\/anamnesis\|Anamnesis\]\]\*\*/);
	assert.deepEqual(readBubbles(place.style, text).map(parseUpdate).map((u) => [u.update, u.severity, u.text]), [["started", 8, "One spot: sharp"]]);
});

test("a complaint known by year only keeps its year", () => {
	const record = complaintRecord({ person: "Sam", name: "Eczéma: hands", course: "chronic", area: "", started: "2015", severity: null, text: "", checkin: "" }, "2026-12-28", null);
	assert.deepEqual([record.date, record.slug], ["2015-01-01", "eczema-hands"]);
	const fm = parse(recordText(place, record).split("---\n")[1]) as Record<string, unknown>;
	assert.deepEqual([fm.started, fm.complaint, "area" in fm], ["2015", "Eczéma: hands", false]);
});

test("YAML quotes what could be read as something else", () => {
	for (const value of ["yes", "null", "a: b", "2019", "# x", "- x", "", 'say "hi"', "ends ", "2026-11"]) assert.deepEqual(parse(`k: ${yamlValue(value)}`), { k: value });
	assert.equal(slugify("!!!"), "record");
});

test("a measurement names itself after what was measured", () => {
	assert.equal(measurementRecord("Sam", "2026-12-01", "", { weight: 90.6 }, "", "2026-12-01", null).title, "Weight Sam, 1 Dec 2026");
	const test = measurementRecord("Sam", "2026-12-01", "07:00", { pushups: 17, grip: 60, sit_rise: 9 }, "left leg", "2026-12-01", "08:00");
	assert.equal(test.title, "Fitness test Sam, 1 Dec 2026");
	assert.equal(test.bubbles[0].text, "Push-ups 17 · Sit and rise 9/10 · Grip strength 60 kg\n\nleft leg");
});

const c = (path: string, complaint: string, started: string, extra = {}) => {
	const out = toComplaint(path, { person: "Sam", complaint, started, course: "recurring", ...extra });
	assert.ok(out);
	return out;
};

test("worth a look: repeats, new medication, weight, and nothing on quiet records", () => {
	const med = toMedication("med", { person: "Sam", medication: "Example", started: "2026-10-01" });
	assert.ok(med);
	const weight = Array.from({ length: 200 }, (_, i) => ({ date: new Date(Date.UTC(2026, 5, 13 + i)).toISOString().slice(0, 10), value: 100 - i * 0.05 }));
	const out = insights({
		complaints: [c("a", "Dizziness", "2026-10-09", { ended: "2026-10-12" }), c("b", "Dizziness", "2026-11-20", { ended: "2026-11-21" }), c("d", "Dizziness", "2026-12-20", { ended: "2026-12-21" })],
		medication: [med],
		series: new Map([["weight" as const, weight]]),
		today: "2026-12-28",
		adult: true,
	});
	assert.deepEqual(out.map((i) => i.icon), ["repeat", "pill", "scale"]);
	assert.match(out[1].title, /Dizziness started 8 days after Example/);
	assert.match(out[2].title, /Weight down \d+% in half a year/);
	assert.deepEqual(insights({ complaints: [c("a", "Cough", "2026-12-20")], medication: [], series: new Map(), today: "2026-12-28", adult: true }), []);
});

test("the brief lists facts with their note; only the agent version carries instructions", () => {
	const input = {
		person: { path: "p", name: "Sam", born: "1990-05-10", sex: "male" as const, main: true },
		complaints: [c("x/20261220-cough.md", "Cough", "2026-12-20"), c("x/20190101-knee.md", "Knee", "2019", { ended: "2019" })],
		medication: [], series: new Map([["weight" as const, [{ date: "2026-12-01", value: 90 }]]]), headaches: null, insights: [],
		log: new Map([["x/20261220-cough.md", ["2026-12-21: Worse | at night\nbad"]]]), today: "2026-12-28",
	};
	const text = briefText(input, false);
	assert.match(text, /36 years · male · 90 kg on 1 Dec 2026/);
	assert.match(text, /\*\*Cough\*\*: recurring, since 20 Dec 2026 · 8 days \(\[\[20261220-cough\]\]\)\n {2}- 2026-12-21: Worse \/ at night bad/);
	assert.match(text, /## Earlier\n\n- \*\*Knee\*\*/);
	assert.ok(!text.includes("Do not give a diagnosis"));
	assert.ok(briefText(input, true).includes("Do not give a diagnosis"));
	const body = new Map([["height" as const, [{ date: "2026-12-01", value: 90 }]], ["waist" as const, [{ date: "2026-12-01", value: 45 }]]]);
	assert.ok(briefText({ ...input, series: body }, false).includes("Waist to height"));
	assert.ok(!briefText({ ...input, series: body, person: { ...input.person, born: "2025-01-10" } }, false).includes("Waist to height"), "not for a child");
});

test("the background reads back without link marks, and is empty when there is none", () => {
	assert.equal(readContext("# A\n\n## Context\n\nFrom [[a/b|the old note]] and [[c]].\n\n## Activity\n\nx\n"), "From the old note and c.");
	assert.equal(readContext("## Context\n\nLast"), "Last");
	assert.equal(readContext("## Activity\n\nx\n"), "");
});
