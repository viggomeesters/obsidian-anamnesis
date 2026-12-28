// The line chart and the sparkline, as plain SVG. Colours come from classes in
// styles.css; this file only sets geometry.
import { addDays, daysBetween, showDate } from "./model.ts";
import { thin, type Point } from "./series.ts";

export interface Band {
	from: string;
	to: string;
	label: string;
}

/** A round step that gives about `count` steps over `span`. */
export function niceStep(span: number, count = 4): number {
	if (span <= 0) return 1;
	const rough = span / count;
	const power = Math.pow(10, Math.floor(Math.log10(rough)));
	const unit = rough / power;
	return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power;
}

export interface ChartOptions {
	label: string;
	show: (value: number) => string;
	/** A second line, such as the lower blood pressure. */
	second?: { points: Point[]; label: string };
	/** Periods with a complaint, shaded behind the line. */
	bands?: Band[];
	from: string;
	to: string;
}

/** Days without a value before the line is broken, so a gap in the data looks like one. */
const gapFor = (points: { date: string }[]) => {
	const steps = points.slice(1).map((p, i) => daysBetween(points[i].date, p.date)).sort((a, b) => a - b);
	return Math.max(45, (steps[Math.floor(steps.length / 2)] ?? 0) * 6);
};

/** One that covers most of the chart tells nothing by its shade; the tooltip still names it. */
export const isShaded = (band: { from: string; to: string }, from: string, to: string) => {
	if (band.to < from || band.from > to) return false;
	return daysBetween(band.from < from ? from : band.from, band.to > to ? to : band.to) <= daysBetween(from, to) / 2;
};

/** Where the charts end: today, or the last value when nothing came in for a month. */
export const chartEnd = (last: string, today: string) => (daysBetween(last, today) > 31 ? last : today);

export function lineChart(parent: HTMLElement, all: Point[], options: ChartOptions): void {
	const inside = (list: Point[]) => thin(list.filter((p) => p.date >= options.from && p.date <= options.to));
	const points = inside(all);
	const second = options.second ? inside(options.second.points) : [];
	const wrap = parent.createDiv({ cls: "an-chart" });
	if (!points.length) {
		wrap.createDiv({ cls: "an-empty-line", text: "No values in this period." });
		return;
	}
	const width = 480;
	const height = 190;
	const left = 48;
	const right = 14;
	const top = 12;
	const bottom = 26;
	const values = [...points, ...second].map((p) => p.value);
	const low = Math.min(...values);
	const high = Math.max(...values);
	const pad = (high - low) * 0.1 || Math.max(1, Math.abs(high) * 0.02);
	const step = niceStep(high - low + 2 * pad);
	const min = Math.floor((low - pad) / step) * step;
	const max = Math.ceil((high + pad) / step) * step;
	const span = Math.max(1, daysBetween(options.from, options.to));
	const x = (date: string) => left + ((width - left - right) * daysBetween(options.from, date)) / span;
	const y = (v: number) => top + (height - top - bottom) * (1 - (v - min) / (max - min));
	const svg = wrap.createSvg("svg", { attr: { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": `${options.label}: ${options.show(points[0].value)} on ${showDate(points[0].date)}, ${options.show(points[points.length - 1].value)} on ${showDate(points[points.length - 1].date)}` } });

	const grid = svg.createSvg("g", { cls: "an-axis" });
	// As many decimals as the step itself has: 2.5 needs one, 0.25 two.
	const decimals = [0, 1, 2].find((n) => Math.abs(step * 10 ** n - Math.round(step * 10 ** n)) < 1e-6) ?? 3;
	for (let v = min; v <= max + step / 1000; v += step) {
		grid.createSvg("line", { attr: { x1: left, x2: width - right, y1: y(v), y2: y(v) } });
		grid.createSvg("text", { attr: { x: left - 8, y: y(v) + 4, "text-anchor": "end" } }).textContent = v.toLocaleString("en-US", { maximumFractionDigits: decimals });
	}
	for (const band of options.bands ?? []) {
		if (!isShaded(band, options.from, options.to)) continue;
		const a = x(band.from < options.from ? options.from : band.from);
		const b = x(band.to > options.to ? options.to : band.to);
		svg.createSvg("rect", { cls: "an-band", attr: { x: a, y: top, width: Math.max(2, b - a), height: height - top - bottom } });
	}
	for (const tick of ticks(options.from, options.to)) {
		svg.createSvg("text", { cls: "an-tick", attr: { x: Math.min(width - right - 12, Math.max(left + 8, x(tick.date))), y: height - 8, "text-anchor": "middle" } }).textContent = tick.label;
	}
	const draw = (list: typeof points, cls: string) => {
		if (!list.length) return;
		const gap = gapFor(list);
		const g = svg.createSvg("g", { cls: ["an-line", cls] });
		const d = list.map((p, i) => `${i && daysBetween(list[i - 1].date, p.date) <= gap ? "L" : "M"}${x(p.date).toFixed(1)} ${y(p.value).toFixed(1)}`).join(" ");
		g.createSvg("path", { attr: { d } });
		// Dots where they tell something: few points, or one standing alone between gaps.
		list.forEach((p, i) => {
			const alone = (i === 0 || daysBetween(list[i - 1].date, p.date) > gap) && (i === list.length - 1 || daysBetween(p.date, list[i + 1].date) > gap);
			if (list.length <= 40 || alone || i === list.length - 1) g.createSvg("circle", { attr: { cx: x(p.date), cy: y(p.value), r: 2.5 } });
		});
	};
	draw(second, "is-second");
	draw(points, "is-main");

	const cursor = svg.createSvg("line", { cls: "an-cursor", attr: { x1: 0, x2: 0, y1: top, y2: height - bottom } });
	const tip = wrap.createDiv({ cls: "an-tip" });
	const move = (event: PointerEvent) => {
		const box = svg.getBoundingClientRect();
		const at = ((event.clientX - box.left) / box.width) * width;
		const near = points.reduce((best, p) => (Math.abs(x(p.date) - at) < Math.abs(x(best.date) - at) ? p : best), points[0]);
		const day = near.date;
		cursor.setAttribute("x1", String(x(day)));
		cursor.setAttribute("x2", String(x(day)));
		tip.empty();
		tip.createDiv({ cls: "an-tip-date", text: near.to === day ? showDate(day) : `${showDate(day)} – ${showDate(near.to)}, average` });
		const pair = second.find((p) => p.date === day);
		tip.createDiv({ cls: "an-tip-value", text: pair ? `${Math.round(near.value)}/${options.show(pair.value)}` : options.show(near.value) });
		for (const band of (options.bands ?? []).filter((b) => b.from <= near.to && b.to >= day).slice(0, 4)) tip.createDiv({ cls: "an-tip-band", text: band.label });
		const px = (x(day) / width) * box.width;
		tip.setCssProps({ "--an-x": `${px}px` });
		tip.toggleClass("is-left", px > box.width / 2);
		wrap.addClass("is-hover");
	};
	svg.addEventListener("pointermove", move);
	svg.addEventListener("pointerdown", move);
	svg.addEventListener("pointerleave", () => wrap.removeClass("is-hover"));
}

/** Up to six dates to name under a chart, on round months or years. */
export function ticks(from: string, to: string): { date: string; label: string }[] {
	const days = Math.max(1, daysBetween(from, to));
	if (days <= 60) {
		const step = Math.max(1, Math.ceil(days / 5));
		return Array.from({ length: Math.floor(days / step) + 1 }, (_, i) => addDays(from, i * step)).map((date) => ({ date, label: showDate(date).replace(/ \d{4}$/, "") }));
	}
	const months = days / 30.44;
	const step = [1, 2, 3, 6, 12, 24, 60].find((s) => months / s <= 7) ?? 120;
	const out: { date: string; label: string }[] = [];
	let year = Number(from.slice(0, 4));
	let month = 1;
	for (;;) {
		const date = `${year}-${String(month).padStart(2, "0")}-01`;
		if (date > to) return out;
		if (date >= from) out.push({ date, label: step >= 12 ? String(year) : month === 1 ? String(year) : showDate(date.slice(0, 7)).slice(0, 3) });
		month += step;
		while (month > 12) {
			month -= 12;
			year++;
		}
	}
}

/** A small line without axes, for a tile. */
export function sparkline(parent: HTMLElement, all: Point[]): void {
	const points = thin(all, 40);
	if (points.length < 2) return;
	const width = 100;
	const height = 28;
	const first = points[0].date;
	const span = Math.max(1, daysBetween(first, points[points.length - 1].date));
	const values = points.map((p) => p.value);
	const low = Math.min(...values);
	const range = Math.max(...values) - low || 1;
	const d = points.map((p, i) => `${i ? "L" : "M"}${((daysBetween(first, p.date) / span) * width).toFixed(1)} ${(height - 3 - ((p.value - low) / range) * (height - 6)).toFixed(1)}`).join(" ");
	parent.createSvg("svg", { cls: "an-spark", attr: { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none", "aria-hidden": "true" } }).createSvg("path", { attr: { d } });
}
