// The domain rules: people, complaints, measurements and medication as read
// from the properties of their notes. No Obsidian in here, so Node tests it.
import { inRange, METRICS, type MetricKey } from "./metrics.ts";

export type Frontmatter = Record<string, unknown>;

/** The `category` that marks a note as one of this plugin's records; never its folder. */
export const CATEGORY = {
	person: "health-person",
	complaint: "health-complaint",
	measurement: "health-measurement",
	medication: "health-medication",
	tracker: "health-tracker",
} as const;
export type RecordKind = keyof typeof CATEGORY;

export function kindOf(fm: Frontmatter | null | undefined): RecordKind | null {
	const category = fm?.category;
	return (Object.keys(CATEGORY) as RecordKind[]).find((k) => CATEGORY[k] === category) ?? null;
}

// ---------- Dates ----------

/** YYYY-MM-DD of a local date. */
export function dateKey(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A real calendar day in YYYY-MM-DD. */
export function isDay(text: string): boolean {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
	if (!m) return false;
	const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
	return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** A day, or only a month (YYYY-MM) or a year (YYYY): what someone still knows about the past. */
export function isPartialDate(text: string): boolean {
	return isDay(text) || /^(1[89]|2\d)\d{2}(-(0[1-9]|1[0-2]))?$/.test(text);
}

/** The first day a partial date can mean. */
export function firstDay(date: string): string {
	return date.length === 4 ? `${date}-01-01` : date.length === 7 ? `${date}-01` : date;
}

/** The last day a partial date can mean. */
export function lastDay(date: string): string {
	if (date.length === 4) return `${date}-12-31`;
	if (date.length !== 7) return date;
	const [y, m] = date.split("-").map(Number);
	return `${date}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

const DAY_MS = 86400000;
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);

export function addDays(day: string, count: number): string {
	return new Date(utc(day) + count * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b`. */
export function daysBetween(a: string, b: string): number {
	return Math.round((utc(b) - utc(a)) / DAY_MS);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `3 Dec 2026`, `Dec 2026` or `2026`. */
export function showDate(date: string): string {
	const [y, m, d] = date.split("-").map(Number);
	if (!m) return String(y);
	return d ? `${d} ${MONTHS[m - 1]} ${y}` : `${MONTHS[m - 1]} ${y}`;
}

/** `1 day`, `1,200 days`: a number with its word. */
export const count = (n: number, unit: string): string => `${n.toLocaleString("en-US")} ${unit}${n === 1 ? "" : "s"}`;

/** `3 days`, `5 weeks`, `4 months`, `2 years`. */
export function showDuration(days: number): string {
	const n = Math.max(0, days);
	if (n < 14) return count(n, "day");
	if (n < 70) return count(Math.round(n / 7), "week");
	if (n < 700) return count(Math.round(n / 30.44), "month");
	return count(Math.round(n / 365.25), "year");
}

/** `today`, `yesterday`, `5 days ago`, `in 3 days`. */
export function relativeDay(day: string, today: string): string {
	const n = daysBetween(day, today);
	if (n === 0) return "today";
	if (n === 1) return "yesterday";
	if (n === -1) return "tomorrow";
	return n > 0 ? `${showDuration(n)} ago` : `in ${showDuration(-n)}`;
}

// ---------- Reading properties ----------

export function readText(value: unknown): string {
	return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

/** A number, also written as text with a comma; null when it is none. */
export function readNumber(value: unknown): number | null {
	if (typeof value === "number") return Number.isFinite(value) ? value : null;
	if (typeof value !== "string" || !/^\s*-?\d+(?:[.,]\d+)?\s*$/.test(value)) return null;
	return Number(value.trim().replace(",", "."));
}

/** A partial date; YAML reads a bare year as a number, so that counts too. */
function readDate(value: unknown): string {
	const text = readText(value).slice(0, 10);
	return isPartialDate(text) ? text : "";
}

const pick = <T extends string>(options: readonly T[], value: unknown, fallback: T): T => options.find((o) => o === value) ?? fallback;

// ---------- People ----------

export interface Person {
	path: string;
	name: string;
	born: string;
	sex: "" | "male" | "female";
	/** Shown first and used when nobody is chosen. */
	main: boolean;
}

export function toPerson(path: string, fm: Frontmatter): Person | null {
	const name = readText(fm.person);
	if (!name) return null;
	return { path, name, born: readDate(fm.born), sex: pick(["", "male", "female"] as const, fm.sex, ""), main: fm.main === true };
}

/** Whole years on `day`; null without a full birth date. */
export function ageOn(born: string, day: string): number | null {
	if (!isDay(born) || born > day) return null;
	const years = Number(day.slice(0, 4)) - Number(born.slice(0, 4));
	return day.slice(5) < born.slice(5) ? years - 1 : years;
}

/** `33 years`, or months for a child under two. */
/** Eighteen or older; a date of birth that is not known counts as an adult. */
export function isAdult(born: string, today: string): boolean {
	return !born || lastDay(born) <= `${Number(today.slice(0, 4)) - 18}${today.slice(4)}`;
}

export function showAge(born: string, day: string): string {
	const age = ageOn(born, day);
	if (age === null) return "";
	if (age >= 2) return `${age} years`;
	const months = (Number(day.slice(0, 4)) - Number(born.slice(0, 4))) * 12 + Number(day.slice(5, 7)) - Number(born.slice(5, 7)) - (day.slice(8) < born.slice(8) ? 1 : 0);
	return `${months} month${months === 1 ? "" : "s"}`;
}

export const samePerson = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// ---------- Complaints ----------

/** One-time: over is over. Recurring: every time is its own episode. Chronic: never closes, but is calm or flares up. */
export const COURSES = ["one-time", "recurring", "chronic"] as const;
export type Course = (typeof COURSES)[number];
export const COURSE_LABEL: Record<Course, string> = { "one-time": "One-time", recurring: "Recurring", chronic: "Chronic" };
export const COURSE_HELP: Record<Course, string> = {
	"one-time": "A cut, a fracture, an infection. It ends once.",
	recurring: "Back pain, a blocked ear. Every time becomes its own episode.",
	chronic: "Eczema, asthma. Never closes; it is calm or flares up.",
};

export const STATUSES = ["active", "calm", "resolved"] as const;
export type Status = (typeof STATUSES)[number];

export interface Complaint {
	path: string;
	person: string;
	/** What it is called; episodes of the same recurring complaint share it. */
	name: string;
	course: Course;
	status: Status;
	area: string;
	started: string;
	ended: string;
	/** 0 to 10, the latest one given. */
	severity: number | null;
	/** The day to ask again; empty for no question. */
	checkin: string;
	/** The day of the latest update. */
	updated: string;
	trend: Update | "";
	/** Managed elsewhere: what to open for it, as a note link or a plugin view. */
	managedIn: string;
}

export function toComplaint(path: string, fm: Frontmatter): Complaint | null {
	const name = readText(fm.complaint);
	const started = readDate(fm.started) || readDate(fm.event_date);
	if (!name || !started) return null;
	const course = pick(COURSES, fm.course, "one-time");
	const ended = readDate(fm.ended);
	let status = pick(STATUSES, fm.status, ended ? "resolved" : "active");
	// A chronic complaint never closes, and only a chronic one is calm.
	if (course === "chronic" && status === "resolved") status = "calm";
	if (course !== "chronic" && status === "calm") status = "resolved";
	const severity = readNumber(fm.severity);
	return {
		path,
		person: readText(fm.person),
		name,
		course,
		status,
		area: readText(fm.area),
		started,
		ended: status === "resolved" ? ended : "",
		severity: severity !== null && severity >= 0 && severity <= 10 ? severity : null,
		checkin: status === "active" && isDay(readText(fm.checkin)) ? readText(fm.checkin) : "",
		updated: readDate(fm.updated) || started,
		trend: UPDATES.find((u) => u === fm.trend) ?? "",
		managedIn: readText(fm.managed_in),
	};
}

export const UPDATES = ["started", "better", "same", "worse", "gone", "calm", "flare", "note"] as const;
export type Update = (typeof UPDATES)[number];
export const UPDATE_INFO: Record<Update, { emoji: string; label: string; icon: string; tone: string }> = {
	started: { emoji: "🔴", label: "Started", icon: "circle-dot", tone: "red" },
	better: { emoji: "🟢", label: "Better", icon: "trending-down", tone: "green" },
	same: { emoji: "🟡", label: "Same", icon: "minus", tone: "yellow" },
	worse: { emoji: "🟠", label: "Worse", icon: "trending-up", tone: "orange" },
	gone: { emoji: "✅", label: "Gone", icon: "check", tone: "green" },
	calm: { emoji: "✅", label: "Calm", icon: "check", tone: "green" },
	flare: { emoji: "🔴", label: "Flaring up", icon: "flame", tone: "red" },
	note: { emoji: "📝", label: "Note", icon: "pencil", tone: "muted" },
};

/** The answers a check-in offers. */
export function answersFor(c: Pick<Complaint, "course" | "status">): Update[] {
	if (c.course !== "chronic") return c.status === "resolved" ? ["note"] : ["gone", "better", "same", "worse"];
	return c.status === "calm" ? ["flare", "note"] : ["calm", "better", "same", "worse"];
}

/**
 * The next day to ask: soon after "worse" or a severe start, later when it
 * improves, and at a slow pace once a complaint has lasted longer than six
 * weeks, so an old complaint does not nag.
 */
export function nextCheckin(update: Update, severity: number | null, started: string, today: string): string {
	const severe = severity !== null && severity >= 7;
	let days = update === "worse" ? 2 : update === "better" ? 5 : update === "same" ? 4 : 3;
	if (severe) days = Math.min(days, 2);
	if (daysBetween(firstDay(started), today) > 42) days = severe ? 7 : 14;
	return addDays(today, days);
}

export interface UpdateInput {
	update: Update;
	severity: number | null;
	text: string;
	/** For "gone": the day it was over, which may lie before today; null when nobody knows. */
	ended?: string | null;
}

/** Applies an update to the properties of a complaint note. */
export function applyUpdate(fm: Frontmatter, input: UpdateInput, today: string): void {
	const now = toComplaint("", fm);
	if (!now) throw new Error("This note is not a complaint.");
	const { update } = input;
	if (update === "gone" && now.course === "chronic") throw new Error("A chronic complaint does not close; mark it calm.");
	if (input.severity !== null) fm.severity = input.severity;
	fm.updated = today;
	if (update === "note") return;
	fm.trend = update;
	if (update === "gone") {
		if (input.ended === null) delete fm.ended;
		else {
			const ended = input.ended ?? "";
			if (!isPartialDate(ended)) throw new Error("Fill in since when it is gone: a day, a month (2024-06) or a year (2019).");
			if (firstDay(ended) > today) throw new Error("The end date lies in the future.");
			if (lastDay(ended) < firstDay(now.started)) throw new Error("The end date lies before the start.");
			fm.ended = ended;
		}
		fm.status = "resolved";
		fm.severity = 0;
		delete fm.checkin;
	} else if (update === "calm") {
		fm.status = "calm";
		delete fm.checkin;
	} else {
		fm.status = "active";
		delete fm.ended;
		const severity = readNumber(fm.severity);
		// A flare is a new start for the pace of the questions.
		fm.checkin = nextCheckin(update, severity, now.course === "chronic" ? today : now.started, today);
	}
}

/** Complaints to ask about today, the longest waiting first. */
export function dueCheckins(complaints: Complaint[], today: string): Complaint[] {
	return complaints.filter((c) => c.status === "active" && c.checkin !== "" && c.checkin <= today).sort((a, b) => a.checkin.localeCompare(b.checkin));
}

/** `🟠 Worse · 6/10`: the first line of an update's bubble. */
export function updateLine(input: UpdateInput): string {
	const info = UPDATE_INFO[input.update];
	const parts = [`${info.emoji} ${info.label}`];
	if (input.update === "gone") parts.push(input.ended ? `since ${showDate(input.ended)}` : "end not known");
	else if (input.severity !== null) parts.push(`${input.severity}/10`);
	return parts.join(" · ");
}

export function updateText(input: UpdateInput): string {
	const text = input.text.trim();
	return text ? `${updateLine(input)}\n\n${text}` : updateLine(input);
}

export interface LoggedUpdate {
	date: string;
	time: string | null;
	update: Update;
	line: string;
	severity: number | null;
	text: string;
}

/** An Activity bubble as an update; a bubble typed by hand is a note. */
export function parseUpdate(bubble: { date: string | null; time: string | null; text: string }): LoggedUpdate {
	const lines = bubble.text.split("\n");
	const update = UPDATES.find((u) => lines[0].startsWith(`${UPDATE_INFO[u].emoji} ${UPDATE_INFO[u].label}`));
	const severity = update ? /· (\d+)\/10/.exec(lines[0]) : null;
	return {
		date: bubble.date ?? "",
		time: bubble.time,
		update: update ?? "note",
		line: update ? lines[0].slice(UPDATE_INFO[update].emoji.length + 1) : "",
		severity: severity ? Number(severity[1]) : null,
		text: (update ? lines.slice(1) : lines).join("\n").trim(),
	};
}

export interface ComplaintGroup {
	name: string;
	course: Course;
	/** Newest first. */
	episodes: Complaint[];
	open: Complaint | null;
}

/** Episodes of the same complaint of one person together, open groups first, then the most recent. */
export function groupComplaints(complaints: Complaint[]): ComplaintGroup[] {
	const groups = new Map<string, Complaint[]>();
	for (const c of complaints) {
		const key = c.name.toLowerCase();
		groups.set(key, [...(groups.get(key) ?? []), c]);
	}
	const out: ComplaintGroup[] = [...groups.values()].map((list) => {
		const episodes = [...list].sort((a, b) => firstDay(b.started).localeCompare(firstDay(a.started)));
		const course = episodes.some((e) => e.course === "chronic") ? "chronic" : episodes.length > 1 ? "recurring" : episodes[0].course;
		return { name: episodes[0].name, course, episodes, open: episodes.find((e) => e.status === "active") ?? null };
	});
	const rank = (g: ComplaintGroup) => (g.open ? 0 : g.course === "chronic" ? 1 : 2);
	return out.sort((a, b) => rank(a) - rank(b) || firstDay(b.episodes[0].started).localeCompare(firstDay(a.episodes[0].started)));
}

/** How long an episode lasted, or has lasted so far; null when the end is not known. */
export function episodeDays(c: Complaint, today: string): number | null {
	if (c.status === "resolved") return c.ended ? Math.max(0, daysBetween(firstDay(c.started), lastDay(c.ended) > today ? today : lastDay(c.ended))) : null;
	return daysBetween(firstDay(c.started), today);
}

/** The period in words, never more exact than what is known. */
export function showPeriod(c: Complaint, today: string): string {
	if (c.status === "resolved") {
		if (!c.ended) return `${showDate(c.started)}, end not known`;
		if (c.ended === c.started) return showDate(c.started);
		const days = isDay(c.started) && isDay(c.ended) ? ` · ${showDuration(daysBetween(c.started, c.ended))}` : "";
		return `${showDate(c.started)} – ${showDate(c.ended)}${days}`;
	}
	if (c.course === "chronic") return `since ${showDate(c.started)}`;
	return isDay(c.started) ? `since ${showDate(c.started)} · ${showDuration(daysBetween(c.started, today))}` : `since ${showDate(c.started)}`;
}

// ---------- Measurements ----------

export interface Measurement {
	path: string;
	person: string;
	date: string;
	time: string;
	values: Partial<Record<MetricKey, number>>;
}

export function toMeasurement(path: string, fm: Frontmatter): Measurement | null {
	const date = readDate(fm.date) || readDate(fm.event_date);
	if (!isDay(date)) return null;
	const values: Partial<Record<MetricKey, number>> = {};
	for (const m of METRICS) {
		const value = readNumber(fm[m.key]);
		if (value !== null && inRange(m.key, value)) values[m.key] = value;
	}
	const time = readText(fm.time);
	return { path, person: readText(fm.person), date, time: /^\d{2}:\d{2}$/.test(time) ? time : "", values };
}

// ---------- Medication ----------

export interface Medication {
	path: string;
	person: string;
	name: string;
	dose: string;
	started: string;
	ended: string;
	reason: string;
	/** Read from the Headache Diary; changed there. */
	external: boolean;
}

export function toMedication(path: string, fm: Frontmatter): Medication | null {
	const name = readText(fm.medication);
	const started = readDate(fm.started);
	if (!name || !started) return null;
	return { path, person: readText(fm.person), name, dose: readText(fm.dose), started, ended: readDate(fm.ended), reason: readText(fm.reason), external: false };
}

export function inUse(m: Medication, today: string): boolean {
	return firstDay(m.started) <= today && (!m.ended || firstDay(m.ended) > today);
}

/** Headache Diary's preventive changes (start, dose, stop) as periods of medication. */
export function medicationFromRegimen(changes: { path: string; fm: Frontmatter }[], person: string): Medication[] {
	const sorted = changes
		.map(({ path, fm }) => ({ path, fm, date: readDate(fm.date) || readDate(fm.event_date) }))
		.filter((c) => c.date && readText(c.fm.medication))
		.sort((a, b) => a.date.localeCompare(b.date));
	const open = new Map<string, Medication>();
	const out: Medication[] = [];
	for (const { path, fm, date } of sorted) {
		const name = readText(fm.medication);
		const key = name.toLowerCase();
		const known = open.get(key);
		if (fm.change === "stop") {
			if (known) known.ended = date;
			open.delete(key);
		} else if (known) {
			known.dose = readText(fm.dose) || known.dose;
		} else {
			const med: Medication = { path, person, name, dose: readText(fm.dose), started: date, ended: "", reason: "Migraine", external: true };
			open.set(key, med);
			out.push(med);
		}
	}
	return out;
}

// ---------- Headache Diary ----------

export interface HeadacheSummary {
	/** Days logged in the last 30 days. */
	logged: number;
	headache: number;
	severe: number;
	/** The 30 days before that, for comparison. */
	previous: number;
	previousLogged: number;
	last: string;
}

/** The last 30 days of the Headache Diary; null when it has no days at all. */
export function headacheSummary(days: { date: string; pain: string }[], today: string): HeadacheSummary | null {
	if (!days.length) return null;
	const isPain = (d: { pain: string }) => d.pain !== "" && d.pain !== "none";
	const from = addDays(today, -29);
	const before = addDays(today, -59);
	const recent = days.filter((d) => d.date >= from && d.date <= today);
	const earlier = days.filter((d) => d.date >= before && d.date < from);
	const pains = days.filter((d) => isPain(d) && d.date <= today).map((d) => d.date).sort();
	return {
		logged: recent.length,
		headache: recent.filter(isPain).length,
		severe: recent.filter((d) => d.pain === "severe").length,
		previous: earlier.filter(isPain).length,
		previousLogged: earlier.length,
		last: pains[pains.length - 1] ?? "",
	};
}
