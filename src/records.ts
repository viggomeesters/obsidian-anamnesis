// The text of a new record: a Bubble Vault event package,
// `<dossier>/YYYYMMDD-<slug>/YYYYMMDD-<slug>.md`, with the event properties,
// navigation buttons, owner block and Activity that Bubble Vault expects, so
// `bvault check` has no findings. No Obsidian in here.
import { addBubble, SOURCE, type ActivityStyle } from "./activity.ts";
import { firstDay, showDate, updateText, CATEGORY, type Course, type RecordKind, type UpdateInput } from "./model.ts";
import { METRICS, showValue, type MetricKey } from "./metrics.ts";

export type FieldValue = string | number | boolean | string[];

/** A property value as YAML; anything that YAML could read as something else is quoted. */
export function yamlValue(value: FieldValue): string {
	if (Array.isArray(value)) return `[${value.map(yamlValue).join(", ")}]`;
	if (typeof value !== "string") return String(value);
	const plain = /^\d{4}-\d{2}-\d{2}$/.test(value) || (/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 ._/()+-]*$/.test(value) && !/\s$/.test(value) && !/^(true|false|null|yes|no|on|off|y|n)$/i.test(value));
	return plain ? value : JSON.stringify(value);
}

/** Lowercase kebab-case, with accents taken off. */
export function slugify(text: string): string {
	const slug = text
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, 60)
		.replace(/^-+|-+$/g, "");
	return slug || "record";
}

export function packageName(date: string, slug: string): string {
	return `${date.replace(/-/g, "")}-${slug}`;
}

/** A `file://` URL for a folder inside the vault, encoded as Bubble Vault does. */
export function finderUrl(base: string, folder: string): string {
	const codes: Record<string, string> = { " ": "%20", "%": "%25", "#": "%23", "?": "%3F", "(": "%28", ")": "%29" };
	return `file://${[...`${base.replace(/\/+$/, "")}/${folder}`].map((c) => codes[c] ?? c).join("")}`;
}

/** Where a record is written and how the vault wants its events to look. */
export interface Place {
	style: ActivityStyle;
	/** The dossier folder. */
	folder: string;
	/** The vault's folder on disk; null on mobile (no Finder button). */
	base: string | null;
	/** The status embed under the owner; empty for none. */
	status: string;
}

export interface NewRecord {
	kind: RecordKind;
	/** The day of the event: the day that matters for the record. */
	date: string;
	/** The day it is written. */
	created: string;
	title: string;
	slug: string;
	fields: Record<string, FieldValue | null | undefined>;
	/** Text under `## Context`, for example where an older record comes from. */
	context?: string;
	bubbles: { date: string; time: string | null; text: string; source?: string }[];
}

export function recordText(place: Place, record: NewRecord): string {
	const { style, folder } = place;
	const name = folder.split("/").pop() ?? folder;
	const owner = `${folder}/${name}`;
	const props: [string, FieldValue][] = [
		["type", "event"],
		["category", CATEGORY[record.kind]],
		["created", record.created],
		["event_date", record.date],
		["source", SOURCE],
		["activity_contract", style.activityContract],
		// The record itself is the place this lives: nothing is left to work into the wiki.
		["wiki_status", "processed"],
		["wiki_processed_on", record.created],
		["wiki_target", `[[${owner}]]`],
	];
	for (const [key, value] of Object.entries(record.fields)) if (value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && !value.length)) props.push([key, value]);
	let out = `---\n${props.map(([k, v]) => `${k}: ${yamlValue(v)}\n`).join("")}cssclasses:\n${style.eventCssclasses.map((c) => `  - ${c}\n`).join("")}---\n\n`;
	out += `# ${record.title.replace(/\s+/g, " ").trim()}\n\n> [!navigation|shortcuts]\n> - [[${owner}|${style.back}]]\n`;
	// The link holds the full path on disk, so it is only written where the vault is set up for it.
	if (style.profile && style.finder && place.base !== null) out += `> - [Finder](${finderUrl(place.base, `${folder}/${packageName(record.date, record.slug)}`)})\n`;
	out += `\n> [!event-owner]\n> **[[${owner}|${name.charAt(0).toUpperCase()}${name.slice(1)}]]**\n`;
	if (place.status) out += `>\n> ![[${place.status}]]\n`;
	if (record.context?.trim()) out += `\n## Context\n\n${record.context.trim()}\n`;
	for (const bubble of record.bubbles) out = addBubble(style, out, bubble);
	return out;
}

/** The text under `## Context` of a record, with links as plain words. */
export function readContext(content: string): string {
	const text = /^## Context[ \t]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(content)?.[1] ?? "";
	return text.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").trim();
}

export interface ComplaintInput {
	person: string;
	name: string;
	course: Course;
	area: string;
	started: string;
	severity: number | null;
	text: string;
	/** The first day to ask how it is going; empty for none. */
	checkin: string;
	managedIn?: string;
}

export function complaintRecord(input: ComplaintInput, today: string, time: string | null): NewRecord {
	const update: UpdateInput = { update: "started", severity: input.severity, text: input.text };
	return {
		kind: "complaint",
		date: firstDay(input.started),
		created: today,
		title: `${input.name}, ${showDate(input.started)}`,
		slug: slugify(input.name),
		fields: {
			person: input.person,
			complaint: input.name,
			course: input.course,
			status: "active",
			area: input.area,
			started: input.started,
			severity: input.severity,
			trend: "started",
			updated: today,
			checkin: input.checkin,
			managed_in: input.managedIn,
		},
		bubbles: [{ date: today, time, text: updateText(update) }],
	};
}

/** `Weight 90.6 kg · Waist 92 cm`: every value in a fixed order. */
export function measurementLine(values: Partial<Record<MetricKey, number>>): string {
	return METRICS.flatMap((m) => {
		const value = values[m.key];
		return value === undefined ? [] : [`${m.label} ${showValue(m, value)}`];
	}).join(" · ");
}

export function measurementRecord(person: string, date: string, time: string, values: Partial<Record<MetricKey, number>>, note: string, today: string, now: string | null): NewRecord {
	const keys = METRICS.filter((m) => values[m.key] !== undefined);
	const fitness = keys.filter((m) => m.group === "fitness").length >= 3;
	const title = fitness ? "Fitness test" : keys.length === 1 ? keys[0].label : "Measurements";
	const text = note.trim();
	return {
		kind: "measurement",
		date,
		created: today,
		title: `${title} ${person}, ${showDate(date)}`,
		slug: slugify(`${title} ${person}`),
		fields: { person, date, time, ...Object.fromEntries(keys.map((m) => [m.key, values[m.key]])) },
		bubbles: [{ date: today, time: now, text: text ? `${measurementLine(values)}\n\n${text}` : measurementLine(values) }],
	};
}
