import { ItemView, Menu, setIcon, type WorkspaceLeaf } from "obsidian";
import type Anamnesis from "./main.ts";
import { chartEnd, lineChart, sparkline, type Band } from "./charts.ts";
import { insights, type Insight } from "./insights.ts";
import { ComplaintModal, findPerson, ImportModal, MeasureModal, MedicationModal, PersonModal, UpdateModal } from "./modals.ts";
import {
	addDays, answersFor, dateKey, daysBetween, dueCheckins, episodeDays, firstDay, groupComplaints, inUse, isAdult, lastDay, relativeDay, samePerson, showAge, showDate, showDuration, showPeriod, UPDATE_INFO,
	type Complaint, type ComplaintGroup, type LoggedUpdate, type Medication, type Person,
} from "./model.ts";
import { FITNESS_TESTS, metric, METRICS, showMetric, type MetricKey } from "./metrics.ts";
import { measurementLine } from "./records.ts";
import { average, bmi, latest, valueAt, waistToHeight, type Point, type SeriesMap } from "./series.ts";
import { SOURCE_LABEL } from "./trackers.ts";
import { button, chips, fail, iconButton } from "./ui.ts";

export const VIEW = "anamnesis";
/** Headache Diary's dashboard, opened from the migraine card. */
const HEADACHE_VIEW = "headache-diary-dashboard";

const TABS = [
	{ id: "overview", label: "Overview", icon: "layout-dashboard" },
	{ id: "complaints", label: "Complaints", icon: "bandage" },
	{ id: "body", label: "Body", icon: "ruler" },
	{ id: "trackers", label: "Trackers", icon: "watch" },
	{ id: "medication", label: "Medication", icon: "pill" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const RANGES = [{ value: "90", label: "3 months" }, { value: "365", label: "1 year" }, { value: "1095", label: "3 years" }, { value: "all", label: "All" }] as const;
type Range = (typeof RANGES)[number]["value"];

/** The card of the episodes that are over. */
const groupKey = (name: string) => `group:${name.toLowerCase()}`;

/** What one drawing of the view needs, read once. */
interface Data {
	person: Person;
	adult: boolean;
	today: string;
	complaints: Complaint[];
	medication: Medication[];
	series: SeriesMap;
}

export class AnamnesisView extends ItemView {
	private tab: Tab = "overview";
	private range: Range = "365";
	private readonly opened = new Set<string>();
	private showAllMeasurements = false;
	/** The card to scroll to in the next drawing. */
	private target = "";
	private unsubscribe: (() => void) | null = null;
	/** Counts drawings, so a slow one never lands over a newer one. */
	private turn = 0;
	private day = "";

	constructor(leaf: WorkspaceLeaf, private readonly plugin: Anamnesis) {
		super(leaf);
	}

	/** Whether the questions of the person are on this tab. */
	get asks(): boolean {
		return this.tab === "overview";
	}

	getViewType(): string {
		return VIEW;
	}

	getDisplayText(): string {
		return "Anamnesis";
	}

	getIcon(): string {
		return "heart-pulse";
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass("an-root");
		this.unsubscribe = this.plugin.store.onChange(() => void this.render());
		this.registerInterval(
			window.setInterval(() => {
				if (this.day && this.day !== dateKey(new Date())) void this.render();
			}, 60000),
		);
		await this.render();
	}

	onClose(): Promise<void> {
		this.unsubscribe?.();
		this.turn++;
		return Promise.resolve();
	}

	private async render(): Promise<void> {
		const turn = ++this.turn;
		const { store } = this.plugin;
		const today = dateKey(new Date());
		this.day = today;
		this.plugin.hideInView();
		const people = store.people();
		const person = findPerson(people, this.plugin.settings.person);
		let data: Data | null = null;
		if (person) {
			try {
				const series = await store.series(person.name);
				data = { person, adult: isAdult(person.born, today), today, complaints: store.complaints(person.name), medication: store.medication(person.name), series };
			} catch (error) {
				fail("Could not read the records", error);
			}
		}
		if (turn !== this.turn) return;
		const { contentEl } = this;
		const scroll = contentEl.scrollTop;
		contentEl.empty();
		const page = contentEl.createDiv({ cls: "an-page" });
		if (!person) this.welcome(page);
		else if (data) {
			this.header(page, people, data);
			this.tabs(page);
			const body = page.createDiv({ cls: "an-body" });
			if (this.tab === "overview") this.overview(body, data);
			else if (this.tab === "complaints") this.complaints(body, data);
			else if (this.tab === "body") this.bodyTab(body, data);
			else if (this.tab === "trackers") this.trackersTab(body, data);
			else this.medicationTab(body, data);
		}
		contentEl.scrollTop = scroll;
		if (this.target) contentEl.findAll(".an-card").find((el) => el.dataset.key === this.target)?.scrollIntoView({ block: "center" });
		this.target = "";
	}

	/** Opens the card of a complaint. */
	show(c: Complaint, closed: boolean): void {
		this.target = closed ? groupKey(c.name) : c.path;
		this.opened.add(this.target);
		this.tab = "complaints";
		void this.render();
	}

	private welcome(page: HTMLElement): void {
		const el = page.createDiv({ cls: "an-welcome" });
		setIcon(el.createDiv({ cls: "an-welcome-icon", attr: { "aria-hidden": "true" } }), "heart-pulse");
		el.createEl("h2", { text: "Your health, in one place" });
		el.createEl("p", { text: "Log a complaint and Anamnesis asks how it is going until it is over. Add your measurements and tracker data next to it, and see what belongs together." });
		button(el, "Start with yourself", { cta: true }, () => new PersonModal(this.app, this.plugin).open());
	}

	// ---------- Header ----------

	private header(page: HTMLElement, people: Person[], data: Data): void {
		const { person, series, today } = data;
		const head = page.createDiv({ cls: "an-head" });
		const who = head.createDiv({ cls: "an-who" });
		who.createEl("h1", { text: person.name });
		const facts = [showAge(person.born, today)];
		const height = latest(series.get("height"));
		if (height) facts.push(showMetric("height", height.value));
		const weight = latest(series.get("weight"));
		if (weight) facts.push(showMetric("weight", weight.value));
		who.createDiv({ cls: "an-facts", text: facts.filter(Boolean).join(" · ") });
		const actions = head.createDiv({ cls: "an-actions" });
		button(actions, "Log complaint", { cta: true, icon: "plus" }, () => new ComplaintModal(this.app, this.plugin, person.name).open());
		button(actions, "Measure", { icon: "ruler" }, () => new MeasureModal(this.app, this.plugin, person.name, false).open());
		iconButton(actions, "more-horizontal", "More", (event) => {
			const menu = new Menu();
			const add = (title: string, icon: string, run: () => void) => menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(run));
			if (data.adult) add("Fitness test", "dumbbell", () => new MeasureModal(this.app, this.plugin, person.name, true).open());
			add("Add medication", "pill", () => new MedicationModal(this.app, this.plugin, person.name).open());
			add("Import tracker data", "upload", () => new ImportModal(this.app, this.plugin, person.name).open());
			add("Health brief", "file-text", () => void this.plugin.openBrief(person.name));
			menu.addSeparator();
			add(`Details of ${person.name}`, "user", () => new PersonModal(this.app, this.plugin, person).open());
			add("Add a person", "user-plus", () => new PersonModal(this.app, this.plugin).open());
			menu.showAtMouseEvent(event);
		});
		if (people.length > 1) chips(page, people.map((p) => ({ value: p.name, label: p.name })), person.name, "Person", (name) => this.plugin.choosePerson(name));
	}

	private tabs(page: HTMLElement): void {
		const nav = page.createDiv({ cls: "an-tabs", attr: { role: "tablist" } });
		for (const tab of TABS) {
			const el = nav.createEl("button", { cls: "an-tab", attr: { type: "button", role: "tab", "aria-selected": String(tab.id === this.tab) } });
			setIcon(el.createSpan({ cls: "an-tab-icon", attr: { "aria-hidden": "true" } }), tab.icon);
			el.createSpan({ text: tab.label });
			el.addEventListener("click", () => this.go(tab.id));
		}
	}

	private go(tab: Tab): void {
		this.tab = tab;
		this.contentEl.scrollTop = 0;
		void this.render();
	}

	private section(parent: HTMLElement, title: string, action?: { label: string; run: () => void }): HTMLElement {
		const el = parent.createDiv({ cls: "an-section" });
		const head = el.createDiv({ cls: "an-section-head" });
		head.createEl("h2", { text: title });
		if (action) head.createEl("button", { cls: "an-link", text: action.label, attr: { type: "button" } }).addEventListener("click", action.run);
		return el;
	}

	private openNote(path: string): void {
		void this.app.workspace.openLinkText(path, "", "tab");
	}

	// ---------- Overview ----------

	private overview(body: HTMLElement, data: Data): void {
		const { complaints, today, person, series } = data;
		const due = dueCheckins(complaints, today);
		if (due.length) {
			const el = this.section(body, "How is it going?");
			for (const c of due) this.question(el, c, today);
		}
		const open = complaints.filter((c) => c.status === "active" && !due.includes(c)).sort((a, b) => (b.severity ?? 0) - (a.severity ?? 0));
		const now = this.section(body, "Open complaints", { label: "All complaints", run: () => this.go("complaints") });
		if (open.length) for (const c of open) this.complaintCard(now, c, today);
		else now.createDiv({ cls: "an-empty", text: due.length ? "Nothing else open." : "Nothing open. Good." });

		const calm = complaints.filter((c) => c.status === "calm");
		const headaches = this.plugin.store.headaches(person.name, today);
		if (calm.length || headaches) {
			const el = this.section(body, "Always there").createDiv({ cls: "an-grid" });
			if (headaches) {
				const card = el.createEl("button", { cls: "an-tile", attr: { type: "button" } });
				card.createDiv({ cls: "an-tile-label", text: "Headache, last 30 days" });
				card.createDiv({ cls: "an-tile-value", text: `${headaches.headache} day${headaches.headache === 1 ? "" : "s"}` });
				const change = headaches.headache - headaches.previous;
				card.createDiv({ cls: "an-tile-sub", text: `${headaches.severe} severe${headaches.previousLogged ? ` · ${change === 0 ? "same as" : `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} than`} the 30 days before` : ""}` });
				card.createDiv({ cls: "an-tile-link", text: "Open Headache Diary" });
				card.addEventListener("click", () => void this.openHeadacheDiary());
			}
			for (const c of calm) {
				const card = el.createDiv({ cls: "an-tile" });
				card.createDiv({ cls: "an-tile-label", text: c.name });
				card.createDiv({ cls: "an-tile-value is-calm", text: "Calm" });
				card.createDiv({ cls: "an-tile-sub", text: c.managedIn ? `Kept in ${c.managedIn}` : `Last update ${showDate(c.updated)}` });
				card.createEl("button", { cls: "an-link", text: "It flares up", attr: { type: "button" } }).addEventListener("click", () => this.plugin.answer(c, "flare"));
			}
		}

		const tiles: [string, Point[] | undefined, (v: number) => string, number][] = [["Weight", series.get("weight"), (v) => showMetric("weight", v), 365]];
		if (data.adult) tiles.push(["Waist to height", waistToHeight(series), (v) => v.toFixed(2), 730]);
		tiles.push(["Sleep", series.get("sleep_hours"), (v) => showMetric("sleep_hours", v), 90], ["Heart rate variability", series.get("hrv"), (v) => showMetric("hrv", v), 90], ["Lowest heart rate at night", series.get("resting_hr"), (v) => showMetric("resting_hr", v), 90]);
		const known = tiles.filter(([, points]) => points?.length);
		const pressure = latest(series.get("systolic"));
		if (known.length || pressure) {
			const grid = this.section(body, "Body", { label: "All values", run: () => this.go("body") }).createDiv({ cls: "an-grid" });
			for (const [label, points, show, days] of known) this.tile(grid, label, points ?? [], show, days, today);
			const lower = pressure ? valueAt(series.get("diastolic"), pressure.date) : null;
			if (pressure && lower) this.tileText(grid, "Blood pressure", `${Math.round(pressure.value)}/${Math.round(lower.value)}`, showDate(pressure.date));
			} else {
			const el = this.section(body, "Body").createDiv({ cls: "an-empty" });
			el.createDiv({ text: "No values yet. Measure something, or import what your ring, watch or scale knows." });
			button(el, "Import tracker data", { icon: "upload" }, () => new ImportModal(this.app, this.plugin, person.name).open());
		}

		const facts = insights({ complaints, medication: data.medication, series, today, adult: data.adult });
		if (facts.length) {
			const el = this.section(body, "Worth a look", { label: "Health brief", run: () => void this.plugin.openBrief(person.name) });
			for (const fact of facts) this.insight(el, fact);
			el.createDiv({ cls: "an-note", text: "Counted from your own records. Not a diagnosis; ask your doctor what it means." });
		}
	}

	private insight(parent: HTMLElement, fact: Insight): void {
		const el = parent.createDiv({ cls: "an-insight" });
		setIcon(el.createDiv({ cls: "an-insight-icon", attr: { "aria-hidden": "true" } }), fact.icon);
		const words = el.createDiv();
		words.createDiv({ cls: "an-insight-title", text: fact.title });
		words.createDiv({ cls: "an-sub", text: fact.detail });
	}

	private async openHeadacheDiary(): Promise<void> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(HEADACHE_VIEW)[0] ?? workspace.getLeaf("tab");
		await leaf.setViewState({ type: HEADACHE_VIEW, active: true });
		await workspace.revealLeaf(leaf);
	}

	private tile(parent: HTMLElement, label: string, points: Point[], show: (v: number) => string, days: number, today: string): void {
		const last = latest(points);
		if (!last) return;
		const daily = days === 90;
		// A tracker value is a daily one: its week says more than its last night.
		const now = daily ? average(points, addDays(last.date, -6), last.date)?.value ?? last.value : last.value;
		const old = valueAt(points, addDays(last.date, -days));
		const before = daily ? average(points, addDays(last.date, -90), addDays(last.date, -7))?.value : old?.value;
		const card = this.tileText(parent, label, show(now), "");
		const parts = [daily ? `week to ${showDate(last.date)}` : showDate(last.date)];
		if (before !== undefined && show(before) !== show(now)) parts.push(`${show(before)} ${daily ? "before" : `in ${showDate(old?.date.slice(0, 7) ?? "")}`}`);
		card.createDiv({ cls: "an-tile-sub", text: parts.join(" · ") });
		sparkline(card, points.filter((p) => p.date >= addDays(last.date, -Math.max(days, 90)) && p.date <= today));
	}

	private tileText(parent: HTMLElement, label: string, value: string, sub: string): HTMLElement {
		const card = parent.createDiv({ cls: "an-tile" });
		card.createDiv({ cls: "an-tile-label", text: label });
		card.createDiv({ cls: "an-tile-value", text: value });
		if (sub) card.createDiv({ cls: "an-tile-sub", text: sub });
		return card;
	}

	// ---------- Complaints ----------

	private question(parent: HTMLElement, c: Complaint, today: string): void {
		const el = parent.createDiv({ cls: ["an-card", "is-due"] });
		const top = el.createDiv({ cls: "an-card-top" });
		const words = top.createDiv({ cls: "an-card-words" });
		words.createDiv({ cls: "an-card-title", text: c.name });
		words.createDiv({ cls: "an-sub", text: `${showPeriod(c, today)} · last update ${relativeDay(firstDay(c.updated), today)}` });
		this.badge(top, c);
		this.answers(el, c);
	}

	private answers(parent: HTMLElement, c: Complaint): void {
		const row = parent.createDiv({ cls: "an-answers is-small" });
		for (const answer of answersFor(c)) {
			const info = UPDATE_INFO[answer];
			const el = row.createEl("button", { cls: ["an-answer", `an-tone-${info.tone}`], attr: { type: "button" } });
			setIcon(el.createSpan({ cls: "an-answer-icon", attr: { "aria-hidden": "true" } }), info.icon);
			el.createSpan({ text: info.label });
			el.addEventListener("click", () => this.plugin.answer(c, answer));
		}
	}

	private badge(parent: HTMLElement, c: Complaint): void {
		if (c.status === "active" && c.severity !== null) parent.createDiv({ cls: ["an-level", `is-${c.severity < 4 ? "low" : c.severity < 7 ? "mid" : "high"}`], text: `${c.severity}/10`, attr: { "aria-label": `${c.severity} out of 10` } });
		else if (c.status === "active") parent.createDiv({ cls: ["an-level", "is-open"], text: "Open" });
		else if (c.status === "calm") parent.createDiv({ cls: ["an-level", "is-low"], text: "Calm" });
	}

	/** An open or chronic complaint: a line, and its story when tapped. */
	private complaintCard(parent: HTMLElement, c: Complaint, today: string): void {
		const el = parent.createDiv({ cls: "an-card", attr: { "data-key": c.path } });
		const open = this.opened.has(c.path);
		const top = el.createEl("button", { cls: "an-card-top", attr: { type: "button", "aria-expanded": String(open) } });
		const words = top.createDiv({ cls: "an-card-words" });
		words.createDiv({ cls: "an-card-title", text: c.name });
		const trend = c.trend && c.trend !== "started" && c.status === "active" ? UPDATE_INFO[c.trend].label.toLowerCase() : "";
		words.createDiv({ cls: "an-sub", text: [showPeriod(c, today), c.area, trend, c.managedIn ? `kept in ${c.managedIn}` : ""].filter(Boolean).join(" · ") });
		this.badge(top, c);
		setIcon(top.createDiv({ cls: "an-chevron", attr: { "aria-hidden": "true" } }), "chevron-down");
		const detail = el.createDiv({ cls: "an-detail" });
		const fill = () => void this.story(detail, c, today);
		if (open) fill();
		top.addEventListener("click", () => {
			const now = !this.opened.has(c.path);
			if (now) this.opened.add(c.path);
			else this.opened.delete(c.path);
			top.setAttribute("aria-expanded", String(now));
			detail.empty();
			if (now) fill();
		});
	}

	private async story(el: HTMLElement, c: Complaint, today: string): Promise<void> {
		let updates: LoggedUpdate[] = [];
		let context = "";
		try {
			({ updates, context } = await this.plugin.store.story(c.path));
		} catch (error) {
			fail("Could not read the note", error);
		}
		el.empty();
		if (c.status !== "resolved") this.answers(el, c);
		if (context) el.createDiv({ cls: "an-context", text: context });
		const list = el.createDiv({ cls: "an-story" });
		for (const u of [...updates].reverse()) {
			const row = list.createDiv({ cls: ["an-story-row", `an-tone-${UPDATE_INFO[u.update].tone}`] });
			row.createDiv({ cls: "an-story-date", text: u.date ? showDate(u.date) : "" });
			const words = row.createDiv();
			if (u.line) words.createDiv({ cls: "an-story-line", text: u.line });
			if (u.text) words.createDiv({ cls: "an-story-text", text: u.text });
		}
		const foot = el.createDiv({ cls: "an-detail-foot" });
		if (c.checkin) foot.createSpan({ cls: "an-sub", text: `Asks again ${relativeDay(c.checkin, today)}` });
		button(foot, "Add a note", { icon: "pencil" }, () => new UpdateModal(this.app, this.plugin, c, "note").open());
		button(foot, "Edit", { icon: "settings-2" }, () => new ComplaintModal(this.app, this.plugin, c.person, c).open());
		button(foot, "Open note", { icon: "file-text" }, () => this.openNote(c.path));
	}

	private complaints(body: HTMLElement, data: Data): void {
		const { complaints, today, person } = data;
		if (!complaints.length) {
			const el = body.createDiv({ cls: "an-empty" });
			el.createDiv({ text: "No complaints logged yet." });
			button(el, "Log complaint", { cta: true }, () => new ComplaintModal(this.app, this.plugin, person.name).open());
			return;
		}
		const groups = groupComplaints(complaints);
		const open = complaints.filter((c) => c.status === "active").sort((a, b) => (b.severity ?? 0) - (a.severity ?? 0));
		if (open.length) {
			const el = this.section(body, "Open now");
			for (const c of open) this.complaintCard(el, c, today);
		}
		const calm = complaints.filter((c) => c.status === "calm");
		if (calm.length) {
			const el = this.section(body, "Chronic, calm now");
			for (const c of calm) this.complaintCard(el, c, today);
		}
		this.timeline(this.section(body, "Over the years"), groups, today);
		const past = groups.filter((g) => g.episodes.some((e) => e.status === "resolved"));
		if (past.length) {
			const el = this.section(body, "Earlier");
			for (const g of past) this.group(el, g, data);
		}
	}

	/** Complaints that are over, one card per complaint with its episodes. */
	private group(parent: HTMLElement, g: ComplaintGroup, data: Data): void {
		const past = g.episodes.filter((e) => e.status === "resolved");
		const key = groupKey(g.name);
		const el = parent.createDiv({ cls: "an-card", attr: { "data-key": key } });
		const open = this.opened.has(key);
		const top = el.createEl("button", { cls: "an-card-top", attr: { type: "button", "aria-expanded": String(open) } });
		const words = top.createDiv({ cls: "an-card-words" });
		words.createDiv({ cls: "an-card-title", text: g.name });
		words.createDiv({ cls: "an-sub", text: [past.length === 1 ? showPeriod(past[0], data.today) : `${past.length} times, last ${showDate(past[0].started)}`, past[0].area].filter(Boolean).join(" · ") });
		setIcon(top.createDiv({ cls: "an-chevron", attr: { "aria-hidden": "true" } }), "chevron-down");
		const detail = el.createDiv({ cls: "an-detail" });
		const fill = () => {
			for (const c of past) {
				const episode = detail.createDiv({ cls: "an-episode" });
				if (past.length > 1) episode.createDiv({ cls: "an-episode-title", text: showPeriod(c, data.today) });
				void this.story(episode.createDiv(), c, data.today);
			}
			if (!g.open && g.course !== "chronic") button(detail, "It is back", { icon: "rotate-ccw" }, () => new ComplaintModal(this.app, this.plugin, data.person.name, undefined, g.name).open());
		};
		if (open) fill();
		top.addEventListener("click", () => {
			const now = !this.opened.has(key);
			if (now) this.opened.add(key);
			else this.opened.delete(key);
			top.setAttribute("aria-expanded", String(now));
			detail.empty();
			if (now) fill();
		});
	}

	/** One line per complaint, a bar per episode. */
	private timeline(parent: HTMLElement, groups: ComplaintGroup[], today: string): void {
		const starts = groups.flatMap((g) => g.episodes.map((e) => firstDay(e.started)));
		const oldest = starts.reduce((a, b) => (a < b ? a : b));
		// A childhood complaint would squeeze the rest together: ten years at most, older ones start at the edge.
		const limit = addDays(today, -3652);
		const from = `${(oldest < limit ? limit : oldest).slice(0, 4)}-01-01`;
		const total = Math.max(1, daysBetween(from, today));
		const at = (day: string) => (Math.min(total, Math.max(0, daysBetween(from, day))) / total) * 100;
		const el = parent.createDiv({ cls: "an-timeline" });
		const axis = el.createDiv({ cls: ["an-line-row", "is-axis"] });
		axis.createDiv();
		const scale = axis.createDiv({ cls: "an-track" });
		const first = Number(from.slice(0, 4));
		const last = Number(today.slice(0, 4));
		const step = Math.ceil((last - first + 1) / 8);
		for (let year = first; year <= last; year += step) scale.createSpan({ text: String(year) }).setCssProps({ "--an-from": `${at(`${year}-01-01`)}%` });
		for (const g of [...groups].sort((a, b) => b.episodes[0].started.localeCompare(a.episodes[0].started))) {
			const row = el.createDiv({ cls: "an-line-row" });
			row.createDiv({ cls: "an-line-name", text: g.name });
			const track = row.createDiv({ cls: "an-track" });
			for (const e of g.episodes) {
				const start = firstDay(e.started);
				const end = e.status !== "resolved" ? today : e.ended ? lastDay(e.ended) : lastDay(e.started);
				if (end < from) continue;
				const days = episodeDays(e, today);
				track
					.createDiv({ cls: ["an-bar", e.status === "active" ? "is-active" : e.course === "chronic" ? "is-chronic" : "is-past", !e.ended && e.status === "resolved" ? "is-unsure" : ""].filter(Boolean), attr: { "aria-label": `${e.name}: ${showPeriod(e, today)}${days !== null && !(e.started.length === 10) ? ` (about ${showDuration(days)})` : ""}` } })
					.setCssProps({ "--an-from": `${at(start)}%`, "--an-width": `${Math.max(0, at(end) - at(start))}%` });
			}
		}
	}

	// ---------- Body ----------

	private rangePicker(parent: HTMLElement): void {
		chips(parent, [...RANGES], this.range, "Period", (value) => {
			this.range = value;
			void this.render();
		});
	}

	private charts(body: HTMLElement, data: Data, keys: MetricKey[], extra: { label: string; points: Point[]; show: (v: number) => string }[] = []): void {
		const { series, today, complaints } = data;
		const bands: Band[] = complaints
			.filter((c) => c.course !== "chronic" && c.started.length === 10 && (c.status === "active" || c.ended.length === 10))
			.map((c) => ({ from: c.started, to: c.ended || today, label: c.name }));
		const items = [
			...keys.flatMap((key) => (series.get(key)?.length ? [{ key, label: metric(key).label, points: series.get(key) ?? [], show: (v: number) => showMetric(key, v) }] : [])),
			...extra.filter((e) => e.points.length).map((e) => ({ key: null, ...e })),
		];
		if (!items.length) return;
		const newest = items.map((item) => item.points[item.points.length - 1].date).sort().pop() ?? today;
		const end = chartEnd(newest, today);
		if (end !== today && this.range !== "all") body.createDiv({ cls: "an-sub", text: `Up to ${showDate(end)}, the last value.` });
		const grid = body.createDiv({ cls: "an-charts" });
		for (const item of items) {
			const last = item.points[item.points.length - 1];
			const from = this.range === "all" ? item.points[0].date : addDays(end, -Number(this.range));
			const el = grid.createDiv({ cls: "an-chart-card" });
			const head = el.createDiv({ cls: "an-chart-head" });
			const pressure = item.key === "systolic" ? series.get("diastolic") : undefined;
			const label = pressure ? "Blood pressure" : item.label;
			head.createDiv({ cls: "an-chart-title", text: label });
			const lower = pressure ? valueAt(pressure, last.date) : null;
			head.createDiv({ cls: "an-sub", text: `${lower ? `${Math.round(last.value)}/` : ""}${lower ? showMetric("diastolic", lower.value) : item.show(last.value)} · ${showDate(last.date)}` });
			lineChart(el, item.points, { label, show: item.show, from, to: this.range === "all" ? last.date : end, bands, second: pressure ? { points: pressure, label: "Lower" } : undefined });
		}
	}

	private bodyTab(body: HTMLElement, data: Data): void {
		const { series, person } = data;
		const keys = METRICS.filter((m) => m.group === "body" && m.key !== "diastolic" && !(m.key === "height" && data.adult)).map((m) => m.key);
		const has = keys.some((k) => series.get(k)?.length);
		if (data.adult) this.fitness(body, data);
		const el = this.section(body, "Over time", { label: "Add a measurement", run: () => new MeasureModal(this.app, this.plugin, person.name, false).open() });
		if (!has) {
			el.createDiv({ cls: "an-empty", text: "No measurements yet." });
			return;
		}
		this.rangePicker(el);
		this.charts(el, data, keys, data.adult ? [{ label: "BMI", points: bmi(series), show: (v) => v.toFixed(1) }] : []);
		const list = this.plugin.store.measurements(person.name);
		if (!list.length) return;
		const log = this.section(body, "Measured by hand");
		for (const m of this.showAllMeasurements ? list : list.slice(0, 8)) {
			const row = log.createEl("button", { cls: "an-row", attr: { type: "button" } });
			row.createDiv({ cls: "an-row-date", text: showDate(m.date) });
			row.createDiv({ cls: "an-row-text", text: measurementLine(m.values) });
			row.addEventListener("click", (event) => {
				const menu = new Menu();
				menu.addItem((i) => i.setTitle("Correct").setIcon("pencil").onClick(() => new MeasureModal(this.app, this.plugin, person.name, false, m).open()));
				menu.addItem((i) => i.setTitle("Open note").setIcon("file-text").onClick(() => this.openNote(m.path)));
				menu.showAtMouseEvent(event);
			});
		}
		if (list.length > 8 && !this.showAllMeasurements)
			log.createEl("button", { cls: "an-link", text: `Show all ${list.length}`, attr: { type: "button" } }).addEventListener("click", () => {
				this.showAllMeasurements = true;
				void this.render();
			});
	}

	/** The seven tests: the first, the previous and the last result side by side. */
	private fitness(body: HTMLElement, data: Data): void {
		const { series, person, today } = data;
		const run = () => new MeasureModal(this.app, this.plugin, person.name, true).open();
		const ratio = waistToHeight(series);
		const rows = FITNESS_TESTS.map((t) => ({ key: t.key, label: t.key === "waist_height" ? "Waist to height" : metric(t.key).label, points: t.key === "waist_height" ? ratio : series.get(t.key) ?? [], show: (v: number) => (t.key === "waist_height" ? v.toFixed(2) : showMetric(t.key, v)), better: t.key === "waist_height" ? "down" : metric(t.key).better }));
		const el = this.section(body, "Fitness test", { label: "Do the test", run });
		const tested = rows.filter((r) => r.key !== "waist_height").flatMap((r) => (r.points.length ? [r.points[r.points.length - 1].date] : [])).sort();
		const lastTest = tested[tested.length - 1];
		if (!lastTest) {
			const empty = el.createDiv({ cls: "an-empty" });
			empty.createDiv({ text: "Seven short tests that say a lot about how you age: push-ups, standing up without hands, reach, balance, reaction, grip and waist." });
			button(empty, "Do the test", { cta: true }, run);
			return;
		}
		const age = daysBetween(lastTest, today);
		el.createDiv({ cls: age > 183 ? ["an-sub", "is-late"] : "an-sub", text: `Last done ${showDate(lastTest)}, ${relativeDay(lastTest, today)}.${age > 183 ? " Twice a year is the idea: time for a new one." : ""}` });
		const grid = el.createDiv({ cls: "an-grid" });
		for (const row of rows) {
			const last = latest(row.points);
			const before = row.points.length > 1 ? row.points[row.points.length - 2] : null;
			const card = this.tileText(grid, row.label, last ? row.show(last.value) : "–", last ? "" : "Not done yet");
			if (!last) card.addClass("is-missing");
			else if (before) {
				const up = last.value - before.value;
				const good = up !== 0 && (up > 0) === (row.better === "up");
				card.createDiv({ cls: ["an-tile-sub", up === 0 ? "" : good ? "is-good" : "is-worse"].filter(Boolean), text: up === 0 ? `Same as ${showDate(before.date)}` : `${row.show(before.value)} on ${showDate(before.date)}` });
			} else card.createDiv({ cls: "an-tile-sub", text: showDate(last.date) });
		}
	}

	// ---------- Trackers ----------

	private trackersTab(body: HTMLElement, data: Data): void {
		const { person, series, today } = data;
		const run = () => new ImportModal(this.app, this.plugin, person.name).open();
		const files = this.plugin.store.trackers(person.name);
		const el = this.section(body, "Imported", { label: "Import a zip", run });
		if (!files.length) {
			const empty = el.createDiv({ cls: "an-empty" });
			empty.createDiv({ text: "Upload the zip that Oura or Withings gives you. Do it again now and then: new days are added, and days the export changed are updated." });
			button(empty, "Import tracker data", { cta: true, icon: "upload" }, run);
			return;
		}
		for (const f of files) {
			const row = el.createEl("button", { cls: "an-row", attr: { type: "button" } });
			row.createDiv({ cls: "an-row-date", text: SOURCE_LABEL[f.source] });
			row.createDiv({ cls: "an-row-text", text: `${showDate(f.first)} – ${showDate(f.last)} · imported ${relativeDay(f.imported, today)}` });
			row.addEventListener("click", () => this.openNote(f.path));
		}
		for (const [title, group] of [["Sleep and recovery", "recovery"], ["Activity", "activity"]] as const) {
			const keys = METRICS.filter((m) => m.group === group && series.get(m.key)?.length).map((m) => m.key);
			if (!keys.length) continue;
			const section = this.section(body, title);
			if (group === "recovery") {
				this.rangePicker(section);
				section.createDiv({ cls: "an-sub", text: "Shaded: a complaint was open. One that fills most of a chart is only named when you point at it." });
			}
			this.charts(section, data, keys);
		}
	}

	// ---------- Medication ----------

	private medicationTab(body: HTMLElement, data: Data): void {
		const { medication, today, person } = data;
		const run = () => new MedicationModal(this.app, this.plugin, person.name).open();
		const using = medication.filter((m) => inUse(m, today));
		const past = medication.filter((m) => !inUse(m, today));
		const el = this.section(body, "In use", { label: "Add medication", run });
		if (!using.length) el.createDiv({ cls: "an-empty", text: "Nothing in use." });
		for (const m of using) this.medicationRow(el, m, person.name);
		if (past.length) {
			const old = this.section(body, "Earlier");
			for (const m of past) this.medicationRow(old, m, person.name);
		}
		body.createDiv({ cls: "an-note", text: "Medication counts when complaints are read together: a new complaint can be a side effect. Preventive medication from the Headache Diary shows up here by itself." });
	}

	private medicationRow(parent: HTMLElement, m: Medication, person: string): void {
		const row = parent.createEl("button", { cls: "an-card is-plain", attr: { type: "button" } });
		const words = row.createDiv({ cls: "an-card-words" });
		words.createDiv({ cls: "an-card-title", text: [m.name, m.dose].filter(Boolean).join(" ") });
		words.createDiv({ cls: "an-sub", text: [`${showDate(m.started)} – ${m.ended ? showDate(m.ended) : "now"}`, m.reason ? `for ${m.reason.toLowerCase()}` : "", m.external ? "from the Headache Diary" : ""].filter(Boolean).join(" · ") });
		row.addEventListener("click", () => {
			if (m.external) this.openNote(m.path);
			else if (samePerson(m.person, person)) new MedicationModal(this.app, this.plugin, person, m).open();
		});
	}
}
