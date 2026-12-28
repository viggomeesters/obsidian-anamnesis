// "Worth a look": plain facts put next to each other, counted from the
// records. Never a cause, a diagnosis or a risk; the reader (and a doctor)
// decides what it means.
import { addDays, daysBetween, firstDay, inUse, isDay, showDate, showDuration, type Complaint, type Medication } from "./model.ts";
import { average, latest, type SeriesMap } from "./series.ts";
import { showMetric } from "./metrics.ts";

export interface Insight {
	icon: string;
	title: string;
	detail: string;
	/** Records it rests on. */
	paths: string[];
}

export interface InsightInput {
	complaints: Complaint[];
	medication: Medication[];
	series: SeriesMap;
	today: string;
	adult: boolean;
}

export function insights({ complaints, medication, series, today, adult }: InsightInput): Insight[] {
	const out: Insight[] = [];
	const yearAgo = addDays(today, -365);

	// The same complaint again and again.
	const byName = new Map<string, Complaint[]>();
	for (const c of complaints) if (c.course !== "chronic" && firstDay(c.started) >= yearAgo) byName.set(c.name.toLowerCase(), [...(byName.get(c.name.toLowerCase()) ?? []), c]);
	for (const list of byName.values())
		if (list.length >= 3)
			out.push({ icon: "repeat", title: `${list[0].name}: ${list.length} times in a year`, detail: `Started ${list.map((c) => c.started).sort().map(showDate).join(", ")}.`, paths: list.map((c) => c.path) });

	// Something that does not pass.
	for (const c of complaints) {
		if (c.course === "chronic" || c.status !== "active" || !isDay(c.started)) continue;
		const days = daysBetween(c.started, today);
		if (days >= 42) out.push({ icon: "hourglass", title: `${c.name} has lasted ${showDuration(days)}`, detail: `Open since ${showDate(c.started)}; last update ${showDate(c.updated)}.`, paths: [c.path] });
	}

	// Several new complaints close together.
	const recent = complaints.filter((c) => c.course !== "chronic" && isDay(c.started) && c.started >= addDays(today, -60) && c.started <= today);
	const names = [...new Set(recent.map((c) => c.name))];
	if (names.length >= 3) out.push({ icon: "layers", title: `${names.length} different complaints in two months`, detail: `${names.join(", ")}.`, paths: recent.map((c) => c.path) });

	// A complaint that began soon after a change of medication.
	for (const m of medication) {
		if (!isDay(m.started) || m.started < yearAgo) continue;
		for (const c of complaints) {
			if (c.course === "chronic" || !isDay(c.started)) continue;
			const gap = daysBetween(m.started, c.started);
			if (gap >= 0 && gap <= 30)
				out.push({ icon: "pill", title: `${c.name} started ${gap === 0 ? "the same day as" : `${showDuration(gap)} after`} ${m.name}`, detail: `${m.name} since ${showDate(m.started)}${inUse(m, today) ? "" : `, stopped ${showDate(m.ended)}`}. Close in time does not mean one caused the other.`, paths: [c.path, m.path] });
		}
	}

	// Weight: five percent within half a year, from averages so one odd day does not count.
	const weight = series.get("weight");
	const last = latest(weight);
	if (adult && last && daysBetween(last.date, today) <= 60) {
		const now = average(weight, addDays(last.date, -13), last.date);
		const before = average(weight, addDays(last.date, -196), addDays(last.date, -154));
		if (now && before) {
			const change = (now.value - before.value) / before.value;
			if (Math.abs(change) >= 0.05)
				out.push({ icon: "scale", title: `Weight ${change < 0 ? "down" : "up"} ${Math.abs(change * 100).toFixed(0)}% in half a year`, detail: `From about ${showMetric("weight", before.value)} to ${showMetric("weight", now.value)}.`, paths: [] });
		}
	}

	// Recovery against the person's own normal.
	for (const [key, label] of [["resting_hr", "Lowest heart rate at night"], ["hrv", "Heart rate variability"], ["sleep_hours", "Sleep"]] as const) {
		const points = series.get(key);
		const end = latest(points);
		if (!end || daysBetween(end.date, today) > 14) continue;
		const now = average(points, addDays(end.date, -13), end.date);
		const usual = average(points, addDays(end.date, -104), addDays(end.date, -14));
		if (!now || !usual || now.days < 7 || usual.days < 30) continue;
		const change = (now.value - usual.value) / usual.value;
		if (Math.abs(change) >= (key === "hrv" ? 0.2 : 0.1))
			out.push({ icon: "activity", title: `${label} ${change > 0 ? "higher" : "lower"} than usual`, detail: `${showMetric(key, now.value)} over two weeks, against ${showMetric(key, usual.value)} in the three months before.`, paths: [] });
	}
	return out;
}
