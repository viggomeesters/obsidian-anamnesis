// The health brief: everything about one person on one page, for a doctor's
// visit or for an AI agent that looks for patterns. Facts with dates and note
// names, so every line can be traced back.
import {
	addDays,
	COURSE_LABEL,
	groupComplaints,
	inUse,
	showAge,
	showDate,
	showPeriod,
	type Complaint,
	type HeadacheSummary,
	type Medication,
	type Person,
	isAdult,
} from "./model.ts";
import { average, latest, valueAt, waistToHeight, type SeriesMap } from "./series.ts";
import { METRICS, showMetric } from "./metrics.ts";
import type { Insight } from "./insights.ts";

export interface BriefInput {
	person: Person;
	complaints: Complaint[];
	medication: Medication[];
	series: SeriesMap;
	headaches: HeadacheSummary | null;
	insights: Insight[];
	/** The background and notes under each complaint, newest last, by path. */
	log: Map<string, string[]>;
	today: string;
}

export const AGENT_INSTRUCTIONS = `You are reading one person's own health records. Look for patterns across complaints, measurements and medication: things that come back, that follow each other, or that changed together.

- Name the dates and records behind every pattern. Say what is missing or uncertain.
- Consider side effects and interactions of the medication, and the person's age and sex.
- Give possible explanations from common to rare, as things to ask a doctor. Do not give a diagnosis, and do not advise starting, stopping or changing medication.
- If something here can be urgent, say that first and say how soon to call a doctor.
- End with at most five questions for the doctor and what is worth recording from now on.`;

const link = (path: string) => `[[${path.split("/").pop()?.replace(/\.md$/, "") ?? path}]]`;
const cell = (text: string) => text.replace(/\|/g, "/").replace(/\s*\n\s*/g, " ");

export function briefText(input: BriefInput, forAgent: boolean): string {
	const { person, complaints, medication, series, today } = input;
	const lines: string[] = [];
	if (forAgent) lines.push(AGENT_INSTRUCTIONS, "");
	lines.push(`# Health brief ${person.name}, ${showDate(today)}`, "");
	const facts = [showAge(person.born, today), person.sex];
	for (const key of ["height", "weight"] as const) {
		const value = latest(series.get(key));
		if (value) facts.push(`${showMetric(key, value.value)}${key === "weight" ? ` on ${showDate(value.date)}` : ""}`);
	}
	lines.push(facts.filter(Boolean).join(" · ") || "No basic details recorded.", "");

	const groups = groupComplaints(complaints);
	const write = (title: string, list: Complaint[]) => {
		if (!list.length) return;
		lines.push(`## ${title}`, "");
		for (const c of list) {
			const details = [COURSE_LABEL[c.course].toLowerCase(), showPeriod(c, today), c.area, c.severity !== null && c.status === "active" ? `last ${c.severity}/10` : "", c.managedIn ? `details in ${c.managedIn}` : ""];
			lines.push(`- **${c.name}**: ${details.filter(Boolean).join(", ")} (${link(c.path)})`);
			for (const entry of input.log.get(c.path) ?? []) lines.push(`  - ${cell(entry)}`);
		}
		lines.push("");
	};
	write("Open now", complaints.filter((c) => c.status === "active"));
	write("Chronic, calm now", complaints.filter((c) => c.status === "calm"));
	write("Earlier", groups.flatMap((g) => g.episodes).filter((c) => c.status === "resolved"));

	const using = medication.filter((m) => inUse(m, today));
	const past = medication.filter((m) => !inUse(m, today));
	if (medication.length) {
		lines.push("## Medication", "");
		for (const m of [...using, ...past])
			lines.push(`- ${m.name}${m.dose ? ` ${m.dose}` : ""}: ${showDate(m.started)} – ${m.ended ? showDate(m.ended) : "now"}${m.reason ? `, for ${m.reason.toLowerCase()}` : ""}`);
		lines.push("");
	}

	const rows = METRICS.flatMap((m) => {
		const points = series.get(m.key);
		const last = latest(points);
		if (!last) return [];
		const ago = (days: number) => {
			const p = valueAt(points, addDays(last.date, -days));
			return p ? `${showMetric(m.key, p.value)} (${p.date})` : "";
		};
		const mean = average(points, addDays(last.date, -29), last.date);
		return [`| ${m.label} | ${showMetric(m.key, last.value)} | ${last.date} | ${mean && mean.days >= 5 ? showMetric(m.key, mean.value) : ""} | ${ago(182)} | ${ago(365)} |`];
	});
	const ratio = isAdult(person.born, today) ? latest(waistToHeight(series)) : null;
	if (ratio) rows.push(`| Waist to height | ${ratio.value.toFixed(2)} | ${ratio.date} | | | |`);
	if (rows.length) lines.push("## Measurements", "", "| What | Last | Date | 30-day average | Half a year earlier | A year earlier |", "|---|---|---|---|---|---|", ...rows, "");

	const h = input.headaches;
	if (h) lines.push("## Headaches, from the Headache Diary", "", `- Last 30 days: ${h.headache} headache days, ${h.severe} severe, ${h.logged} days logged.`, `- The 30 days before: ${h.previous} headache days, ${h.previousLogged} days logged.`, "");
	if (input.insights.length) lines.push("## Counted from the records", "", ...input.insights.map((i) => `- ${i.title}. ${i.detail}`), "");
	return `${lines.join("\n").trimEnd()}\n`;
}
