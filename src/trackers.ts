// Turns the export of a tracker into rows of date, metric and value. Files are
// recognized by name and by their columns; everything else in an export (raw
// heart rate, account details, serial numbers) is not opened.
import { inRange, isMetric, metric as metricOf, type MetricKey } from "./metrics.ts";
import { isDay, readNumber } from "./model.ts";
import type { DataRow } from "./series.ts";
import type { SourceFile } from "./zip.ts";

export type Source = "oura" | "withings" | "other";
export const SOURCE_LABEL: Record<Source, string> = { oura: "Oura", withings: "Withings", other: "Other data" };

/** The delimiter of a CSV: the one its first line has most of. */
function delimiterOf(text: string): string {
	const first = text.slice(0, text.indexOf("\n") === -1 ? undefined : text.indexOf("\n"));
	return first.split(";").length > first.split(",").length ? ";" : ",";
}

/** Set on a record whose line has more cells than the header: part of it would be lost. */
const SURPLUS = "\n";

/**
 * The cells of a CSV, line by line. A field counts as quoted only when it starts
 * with a quote: Oura writes bare JSON with quotes inside it.
 */
function parseCells(input: string): string[][] {
	const text = input.replace(/^\ufeff/, "");
	const delimiter = delimiterOf(text);
	const rows: string[][] = [];
	let row: string[] = [];
	let i = 0;
	while (i < text.length) {
		let field = "";
		if (text[i] === '"') {
			i++;
			for (;;) {
				const quote = text.indexOf('"', i);
				if (quote === -1) {
					field += text.slice(i);
					i = text.length;
					break;
				}
				field += text.slice(i, quote);
				i = quote + 1;
				if (text[i] !== '"') break;
				field += '"';
				i++;
			}
		}
		let end = i;
		while (end < text.length && text[end] !== delimiter && text[end] !== "\n") end++;
		field += text.slice(i, end).replace(/\r$/, "");
		row.push(field);
		i = end + 1;
		if (end >= text.length || text[end] === "\n") {
			if (row.length > 1 || row[0] !== "") rows.push(row);
			row = [];
		}
	}
	if (row.length) rows.push(row);
	return rows;
}

/** The rows of a CSV as records by the names in its first line. */
export function parseCsv(input: string): Record<string, string>[] {
	const rows = parseCells(input);
	const header = (rows.shift() ?? []).map((h) => h.trim());
	return rows.map((cells) => Object.fromEntries([...header.map((h, n) => [h, cells[n] ?? ""]), ...(cells.length > header.length ? [[SURPLUS, "1"]] : [])]) as Record<string, string>);
}

/** A number as people and programs write it, also with a decimal comma. NaN when there is none, Infinity when it cannot be read. */
const num = (text: string | undefined): number => (!text?.trim() || /^(null|none|nan)$/i.test(text.trim()) ? NaN : readNumber(text) ?? Infinity);

/** The same for a known metric: "8,214" steps is not 8.2. */
const numFor = (key: MetricKey, text: string | undefined): number => (metricOf(key).decimals === 0 && /^\s*\d{1,3}(,\d{3})+\s*$/.test(text ?? "") ? Infinity : num(text));

function jsonField(text: string | undefined, key: string): number {
	try {
		const value: unknown = (JSON.parse(text ?? "") as Record<string, unknown> | null)?.[key];
		return typeof value === "number" ? value : NaN;
	} catch {
		return NaN;
	}
}

interface Reader {
	source: Source;
	name: RegExp;
	/** Columns the file must have; a file with the name but not the columns is something else. */
	columns: string[];
	read(record: Record<string, string>, put: (date: string, key: MetricKey, value: number) => void): void;
}

/** The name with a prefix allowed: `export-dailysleep.csv`, `App Data/dailysleep.csv`. */
const file = (name: string) => new RegExp(`(^|[^a-z0-9])${name}\\.csv$`, "i");

const READERS: Reader[] = [
	{
		source: "oura",
		name: file("daily_?activity"),
		columns: ["day", "steps", "active_calories"],
		read(r, put) {
			put(r.day, "steps", num(r.steps));
			put(r.day, "activity_score", num(r.score));
			put(r.day, "active_calories", num(r.active_calories));
		},
	},
	{
		source: "oura",
		name: file("sleep_?model"),
		columns: ["day", "type", "total_sleep_duration"],
		read(r, put) {
			// The night only: naps and rest have their own rows.
			if (r.type !== "long_sleep") return;
			put(r.day, "sleep_hours", num(r.total_sleep_duration) / 3600);
			put(r.day, "resting_hr", num(r.lowest_heart_rate));
			put(r.day, "hrv", num(r.average_hrv));
			put(r.day, "readiness", jsonField(r.readiness, "score"));
			put(r.day, "temp_deviation", jsonField(r.readiness, "temperature_deviation"));
		},
	},
	{ source: "oura", name: file("daily_?sleep"), columns: ["day", "score"], read: (r, put) => put(r.day, "sleep_score", num(r.score)) },
	{ source: "oura", name: file("daily_?readiness"), columns: ["day", "score"], read: (r, put) => put(r.day, "readiness", num(r.score)) },
	{ source: "oura", name: file("daily_?spo2?"), columns: ["day", "spo2_percentage"], read: (r, put) => put(r.day, "spo2", jsonField(r.spo2_percentage, "average")) },
	{ source: "oura", name: file("daily_?cardiovascular_?age"), columns: ["day", "vascular_age"], read: (r, put) => put(r.day, "vascular_age", num(r.vascular_age)) },
	{ source: "oura", name: file("vo2?_?(max)?"), columns: ["day", "vo2_max"], read: (r, put) => put(r.day, "vo2max", num(r.vo2_max)) },
	{
		source: "withings",
		name: file("weight"),
		columns: ["Date", "Weight (kg)"],
		read(r, put) {
			const weight = num(r["Weight (kg)"]);
			put(r.Date, "weight", weight);
			put(r.Date, "body_fat", (num(r["Fat mass (kg)"]) / weight) * 100);
			put(r.Date, "muscle", (num(r["Muscle mass (kg)"]) / weight) * 100);
			put(r.Date, "water", (num(r["Hydration (kg)"]) / weight) * 100);
		},
	},
	{
		source: "withings",
		name: file("bp"),
		columns: ["Date", "Systolic", "Diastolic"],
		read(r, put) {
			put(r.Date, "systolic", num(r.Systolic));
			put(r.Date, "diastolic", num(r.Diastolic));
			put(r.Date, "pulse", num(r["Heart rate"]));
		},
	},
	{ source: "withings", name: file("height"), columns: ["Date", "Height (m)"], read: (r, put) => put(r.Date, "height", num(r["Height (m)"]) * 100) },
	{ source: "withings", name: file("aggregates_steps"), columns: ["date", "value"], read: (r, put) => put(r.date, "steps", num(r.value)) },
	{
		source: "withings",
		name: file("sleep"),
		columns: ["to", "light (s)", "deep (s)", "rem (s)"],
		read: (r, put) => put(r.to, "sleep_hours", (num(r["light (s)"]) + num(r["deep (s)"]) + num(r["rem (s)"])) / 3600),
	},
	{
		source: "withings",
		name: file("other"),
		columns: ["type", "date", "value"],
		read(r, put) {
			const key = ({ FAT_PERCENT: "body_fat", MUSCLE_PERCENT: "muscle", WATER_PERCENT: "water" } as Record<string, MetricKey | undefined>)[r.type];
			if (key) put(r.date, key, num(r.value));
		},
	},
	{
		source: "other",
		name: /\.csv$/i,
		columns: ["date", "metric", "value"],
		read(r, put) {
			if (isMetric(r.metric)) put(r.date, r.metric, r[SURPLUS] ? Infinity : numFor(r.metric, r.value));
		},
	},
];

export interface Found {
	source: Source;
	rows: DataRow[];
	/** The files the rows came from. */
	files: string[];
}

/** The daily values in the files, per source. Unreadable values and values outside a sane range are left out. */
export async function readTrackerFiles(files: SourceFile[]): Promise<{ found: Found[]; skipped: number }> {
	const days = new Map<Source, { values: Map<string, DataRow>; files: string[] }>();
	let skipped = 0;
	for (const f of files) {
		// A CSV of your own is only looked for in a file chosen by itself: a zip can hold account files.
		const readers = READERS.filter((r) => r.name.test(f.name) && (r.source !== "other" || f.loose));
		if (!readers.length || f.name.includes("__MACOSX/")) continue;
		const records = parseCsv(await f.text());
		const reader = records.length ? readers.find((r) => r.columns.every((c) => c in records[0])) : undefined;
		if (!reader) continue;
		let entry = days.get(reader.source);
		if (!entry) days.set(reader.source, (entry = { values: new Map(), files: [] }));
		entry.files.push(f.name);
		const moments = new Map<string, string>();
		for (const record of records) {
			reader.read(record, (when, metric, raw) => {
				if (Number.isNaN(raw)) return;
				const date = when.slice(0, 10);
				const value = Math.round(raw * 100) / 100;
				if (!isDay(date) || !inRange(metric, value)) {
					skipped++;
					return;
				}
				const key = `${date}|${metric}`;
				const seen = moments.get(key);
				// Several on one day: the longest night, else the first of the day (a morning weight).
				const known = entry.values.get(key);
				if (seen !== undefined && (metric === "sleep_hours" ? value <= (known?.value ?? 0) : when >= seen)) return;
				moments.set(key, when);
				entry.values.set(key, { date, metric, value });
			});
		}
	}
	const found = [...days].map(([source, { values, files: names }]) => ({ source, files: names, rows: sortRows([...values.values()]) })).filter((f) => f.rows.length);
	return { found, skipped };
}

function sortRows(rows: DataRow[]): DataRow[] {
	return rows.sort((a, b) => a.date.localeCompare(b.date) || a.metric.localeCompare(b.metric));
}

/** Known rows and new ones; a new value replaces the known one of that day. Nothing known is lost. */
export function mergeRows(known: DataRow[], fresh: DataRow[]): { rows: DataRow[]; added: number; changed: number } {
	const map = new Map(known.map((r) => [`${r.date}|${r.metric}`, r]));
	let added = 0;
	let changed = 0;
	for (const row of fresh) {
		const key = `${row.date}|${row.metric}`;
		const old = map.get(key);
		if (!old) added++;
		else if (old.value !== row.value) changed++;
		map.set(key, row);
	}
	return { rows: sortRows([...map.values()]), added, changed };
}

export function writeRows(rows: DataRow[]): string {
	return `date,metric,value\n${rows.map((r) => `${r.date},${r.metric},${r.value}\n`).join("")}`;
}

const readRow = (r: Record<string, string>): DataRow | null => {
	if (r[SURPLUS] || !isDay(r.date ?? "") || !isMetric(r.metric ?? "")) return null;
	const key = r.metric as MetricKey;
	const value = numFor(key, r.value);
	return inRange(key, value) ? { date: r.date, metric: key, value } : null;
};

/** The rows of a data file the plugin wrote (or that has its columns). */
export function readRows(text: string): DataRow[] {
	return parseCsv(text).flatMap((r) => readRow(r) ?? []);
}

/** The same, for a file that is about to be written again: anything not understood would be lost, so it is refused. */
export function readAllRows(text: string): DataRow[] {
	const header = parseCells(text)[0];
	if (!header) return [];
	const refuse = (line: number, why: string) => new Error(`Line ${line} of the data file ${why}. Correct it first; nothing was changed.`);
	if (header.map((h) => h.trim()).sort().join() !== "date,metric,value") throw refuse(1, "does not name the columns date, metric and value");
	const seen = new Map<string, number>();
	return parseCsv(text).map((r, i) => {
		const row = readRow(r);
		if (!row) throw refuse(i + 2, "is not a date, metric and value that Anamnesis knows");
		const key = `${row.date}|${row.metric}`;
		if (seen.has(key) && seen.get(key) !== row.value) throw refuse(i + 2, "gives a second, different value for the same day");
		seen.set(key, row.value);
		return row;
	});
}
