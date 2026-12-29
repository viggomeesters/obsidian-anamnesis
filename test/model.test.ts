import { test } from "node:test";
import assert from "node:assert/strict";
import {
	addDays, ageOn, answersFor, applyUpdate, daysBetween, dueCheckins, episodeDays, groupComplaints, headacheSummary, isAdult, isPartialDate, lastDay,
	medicationFromRegimen, nextCheckin, parseUpdate, showAge, showDuration, showPeriod, toComplaint, toMeasurement, updateText, type Complaint, type Frontmatter,
} from "../src/model.ts";

const fm = (extra: Frontmatter = {}): Frontmatter => ({ category: "health-complaint", person: "Sam", complaint: "Neck pain", course: "one-time", status: "active", started: "2026-11-08", severity: 8, ...extra });
const complaint = (path: string, extra: Frontmatter = {}): Complaint => {
	const c = toComplaint(path, fm(extra));
	assert.ok(c);
	return c;
};

test("partial dates: a day, a month or a year, nothing else", () => {
	for (const ok of ["2026-11-08", "2024-06", "2019"]) assert.ok(isPartialDate(ok), ok);
	for (const bad of ["2026-02-30", "2026-13", "19", "", "soon"]) assert.ok(!isPartialDate(bad), bad);
	assert.equal(lastDay("2024-02"), "2024-02-29");
	assert.equal(toComplaint("", fm({ started: 2019 }))?.started, "2019");
	assert.equal(daysBetween("2026-03-28", "2026-03-30"), 2);
	assert.equal(addDays("2026-12-30", 3), "2027-01-02");
});

test("age in whole years, in months under two", () => {
	assert.equal(ageOn("1990-05-10", "2026-05-09"), 35);
	assert.equal(ageOn("1990-05-10", "2026-05-10"), 36);
	assert.equal(ageOn("1990", "2026-05-10"), null);
	assert.equal(showAge("2025-07-20", "2026-12-19"), "16 months");
	assert.equal(showDuration(1), "1 day");
	assert.equal(showDuration(15), "2 weeks");
});

test("gone closes a complaint with the day it was over", () => {
	const props = fm({ checkin: "2026-11-12" });
	applyUpdate(props, { update: "gone", severity: null, text: "", ended: "2026-11-22" }, "2026-11-30");
	assert.deepEqual([props.status, props.ended, props.severity, props.checkin, props.updated], ["resolved", "2026-11-22", 0, undefined, "2026-11-30"]);
	assert.equal(showPeriod(complaint("a", props), "2026-12-28"), "8 Nov 2026 – 22 Nov 2026 · 2 weeks");
	assert.equal(updateText({ update: "gone", severity: null, text: "Slept on it", ended: "2026-11-22" }), "✅ Gone · since 22 Nov 2026\n\nSlept on it");
});

test("gone without knowing since when closes without an end, never with today", () => {
	const props = fm({ checkin: "2026-11-12", ended: "2020" });
	const input = { update: "gone", severity: null, text: "Long over", ended: null } as const;
	applyUpdate(props, input, "2026-11-30");
	assert.deepEqual([props.status, "ended" in props, props.checkin], ["resolved", false, undefined]);
	assert.equal(showPeriod(complaint("a", props), "2026-12-28"), "8 Nov 2026, end not known");
	const logged = parseUpdate({ date: "2026-11-30", time: null, text: updateText(input) });
	assert.deepEqual([logged.update, logged.line, logged.text], ["gone", "Gone · end not known", "Long over"]);
});

test("an end before the start or in the future is refused and changes nothing about the status", () => {
	for (const ended of [undefined, "", "2026-11-01", "2026-12-05", "2026-1"]) {
		const props = fm();
		assert.throws(() => applyUpdate(props, { update: "gone", severity: null, text: "", ended }, "2026-11-30"));
		assert.equal(props.status, "active");
	}
});

test("a chronic complaint is calm or flares up, but never closes", () => {
	const props = fm({ course: "chronic", status: "active" });
	assert.throws(() => applyUpdate(props, { update: "gone", severity: null, text: "" }, "2026-12-01"), /chronic/);
	applyUpdate(props, { update: "calm", severity: 1, text: "" }, "2026-12-01");
	assert.equal(props.status, "calm");
	assert.deepEqual(answersFor(complaint("a", props)), ["flare", "note"]);
	applyUpdate(props, { update: "flare", severity: 5, text: "" }, "2026-12-20");
	assert.deepEqual([props.status, props.checkin], ["active", "2026-12-23"]);
	assert.equal(toComplaint("", fm({ course: "chronic", status: "resolved" }))?.status, "calm");
});

test("a note leaves the status and the next question alone", () => {
	const props = fm({ status: "resolved", ended: "2026-11-22" });
	applyUpdate(props, { update: "note", severity: null, text: "x" }, "2026-12-01");
	assert.deepEqual([props.status, props.ended], ["resolved", "2026-11-22"]);
});

test("the questions come sooner when it is bad and slow down after six weeks", () => {
	assert.equal(nextCheckin("worse", 5, "2026-12-01", "2026-12-04"), "2026-12-06");
	assert.equal(nextCheckin("better", 3, "2026-12-01", "2026-12-04"), "2026-12-09");
	assert.equal(nextCheckin("better", 8, "2026-12-01", "2026-12-04"), "2026-12-06");
	assert.equal(nextCheckin("same", 3, "2026-09-01", "2026-12-04"), "2026-12-18");
	const list = [complaint("a", { checkin: "2026-12-03" }), complaint("b", { checkin: "2026-12-01" }), complaint("c", { checkin: "2026-12-09" }), complaint("d", { checkin: "2026-12-01", status: "resolved" })];
	assert.deepEqual(dueCheckins(list, "2026-12-04").map((c) => c.path), ["b", "a"]);
});

test("episodes of one complaint form a group; open ones come first", () => {
	const groups = groupComplaints([
		complaint("ear1", { complaint: "Blocked ear", status: "resolved", started: "2023-03", ended: "2023-06" }),
		complaint("ear2", { complaint: "Blocked ear", status: "resolved", started: "2024-06" }),
		complaint("skin", { complaint: "Eczema", course: "chronic", status: "calm", started: "2015" }),
		complaint("neck"),
	]);
	assert.deepEqual(groups.map((g) => [g.name, g.course, g.episodes.length]), [["Neck pain", "one-time", 1], ["Eczema", "chronic", 1], ["Blocked ear", "recurring", 2]]);
	assert.equal(groups[2].episodes[0].path, "ear2");
	assert.equal(episodeDays(groups[2].episodes[0], "2026-12-01"), null);
	assert.equal(showPeriod(groups[2].episodes[0], "2026-12-01"), "Jun 2024, end not known");
});

test("a bubble reads back as the update that wrote it; typed text is a note", () => {
	const line = updateText({ update: "worse", severity: 6, text: "Radiates to the arm" });
	assert.deepEqual(parseUpdate({ date: "2026-11-10", time: "08:00", text: line }), { date: "2026-11-10", time: "08:00", update: "worse", line: "Worse · 6/10", severity: 6, text: "Radiates to the arm" });
	assert.equal(parseUpdate({ date: "2026-11-10", time: null, text: "Just text" }).text, "Just text");
});

test("an adult is certainly eighteen, also with only a year of birth; no date counts as adult", () => {
	assert.deepEqual(["2008-12-28", "2008-12-29", "2008", "2007", "2019", ""].map((born) => isAdult(born, "2026-12-28")), [true, false, false, true, false, true]);
});

test("measurements keep only numbers; a decimal comma counts", () => {
	assert.deepEqual(toMeasurement("m", { date: "2026-12-01", time: "07:10", weight: "90,6", waist: "wide", pushups: 17 })?.values, { weight: 90.6, pushups: 17 });
	assert.equal(toMeasurement("m", { weight: 90 }), null);
});

test("preventive changes from the Headache Diary become periods", () => {
	const change = (path: string, date: string, kind: string, dose = "") => ({ path, fm: { date, change: kind, medication: "Example", dose } });
	const meds = medicationFromRegimen([change("c", "2026-06-01", "stop"), change("a", "2026-01-01", "start", "50 mg"), change("b", "2026-02-01", "dose", "100 mg"), change("d", "2026-08-01", "start", "25 mg")], "Sam");
	assert.deepEqual(meds.map((m) => [m.started, m.ended, m.dose, m.external]), [["2026-01-01", "2026-06-01", "100 mg", true], ["2026-08-01", "", "25 mg", true]]);
});

test("headaches: this month against the one before", () => {
	const days = [{ date: "2026-12-20", pain: "severe" }, { date: "2026-12-21", pain: "none" }, { date: "2026-12-22", pain: "" }, { date: "2026-11-10", pain: "present" }];
	assert.deepEqual(headacheSummary(days, "2026-12-28"), { logged: 3, headache: 1, severe: 1, previous: 1, previousLogged: 1, last: "2026-12-20" });
	assert.equal(headacheSummary([], "2026-12-28"), null);
});
