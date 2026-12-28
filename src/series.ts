// Values over time: hand-typed measurements and tracker files put together,
// one value per metric per day.
import { addDays, daysBetween, type Measurement } from "./model.ts";
import type { MetricKey } from "./metrics.ts";

export interface Point {
	date: string;
	value: number;
}

export interface DataRow extends Point {
	metric: MetricKey;
}

export type SeriesMap = Map<MetricKey, Point[]>;

/** Which source wins when two trackers know the same day; a hand-typed value always wins. */
const SOURCE_ORDER = ["oura", "withings"];
const rank = (source: string) => {
	const at = SOURCE_ORDER.indexOf(source);
	return at === -1 ? SOURCE_ORDER.length : at;
};

export function buildSeries(measurements: Measurement[], sources: { source: string; rows: DataRow[] }[]): SeriesMap {
	const days = new Map<MetricKey, Map<string, number>>();
	const put = (key: MetricKey, date: string, value: number) => {
		let map = days.get(key);
		if (!map) days.set(key, (map = new Map<string, number>()));
		map.set(date, value);
	};
	// The strongest source is written last.
	for (const { rows } of [...sources].sort((a, b) => rank(b.source) - rank(a.source))) for (const row of rows) put(row.metric, row.date, row.value);
	for (const m of [...measurements].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)))
		for (const [key, value] of Object.entries(m.values) as [MetricKey, number][]) put(key, m.date, value);
	const out: SeriesMap = new Map();
	for (const [key, map] of days) out.set(key, [...map].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date)));
	return out;
}

export function latest(points: Point[] | undefined): Point | null {
	return points?.[points.length - 1] ?? null;
}

/** The last value on or before `day`. */
export function valueAt(points: Point[] | undefined, day: string): Point | null {
	let found: Point | null = null;
	for (const p of points ?? []) {
		if (p.date > day) break;
		found = p;
	}
	return found;
}

/** Waist divided by the height known at that time. */
export function waistToHeight(series: SeriesMap): Point[] {
	const heights = series.get("height");
	return (series.get("waist") ?? []).flatMap((p) => {
		const height = valueAt(heights, p.date) ?? heights?.[0];
		return height ? [{ date: p.date, value: p.value / height.value }] : [];
	});
}

export function bmi(series: SeriesMap): Point[] {
	const heights = series.get("height");
	return (series.get("weight") ?? []).flatMap((p) => {
		const height = valueAt(heights, p.date) ?? heights?.[0];
		return height ? [{ date: p.date, value: p.value / (height.value / 100) ** 2 }] : [];
	});
}

export function average(points: Point[] | undefined, from: string, to: string): { value: number; days: number } | null {
	const inside = (points ?? []).filter((p) => p.date >= from && p.date <= to);
	return inside.length ? { value: inside.reduce((sum, p) => sum + p.value, 0) / inside.length, days: inside.length } : null;
}

export interface ChartPoint extends Point {
	/** The last day the point stands for; equal to `date` for a single day. */
	to: string;
}

/** At most about `max` points: averages over equal blocks of days when there are more. */
export function thin(points: Point[], max = 160): ChartPoint[] {
	if (points.length <= max) return points.map((p) => ({ ...p, to: p.date }));
	const first = points[0].date;
	const size = Math.ceil((daysBetween(first, points[points.length - 1].date) + 1) / max);
	const blocks = new Map<number, Point[]>();
	for (const p of points) {
		const block = Math.floor(daysBetween(first, p.date) / size);
		blocks.set(block, [...(blocks.get(block) ?? []), p]);
	}
	return [...blocks].map(([block, list]) => ({
		date: list[0].date,
		to: size > 1 ? addDays(first, (block + 1) * size - 1) : list[0].date,
		value: list.reduce((sum, p) => sum + p.value, 0) / list.length,
	}));
}
