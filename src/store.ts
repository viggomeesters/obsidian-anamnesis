// Reading and writing the records in the vault. Records are found by their
// `category`; new ones go into the plugin's own dossier.
import { type App, FileSystemAdapter, getFrontMatterInfo, normalizePath, parseYaml, TFile } from "obsidian";
import { addBubble, DEFAULT_STYLE, PROFILE_PATH, readBubbles, styleFromProfile, type ActivityStyle } from "./activity.ts";
import {
	applyUpdate, CATEGORY, dateKey, headacheSummary, kindOf, medicationFromRegimen, parseUpdate, readText, samePerson, showDate, toComplaint, toMeasurement, toMedication, toPerson, updateText,
	type Complaint, type Frontmatter, type HeadacheSummary, type LoggedUpdate, type Measurement, type Medication, type Person, type RecordKind, type UpdateInput,
} from "./model.ts";
import { complaintRecord, measurementLine, measurementRecord, packageName, readContext, recordText, slugify, type ComplaintInput, type NewRecord } from "./records.ts";
import type { MetricKey } from "./metrics.ts";
import { buildSeries, type DataRow, type SeriesMap } from "./series.ts";
import { mergeRows, readAllRows, readRows, SOURCE_LABEL, writeRows, type Found, type Source } from "./trackers.ts";

/** The dossier the plugin makes when none is set. */
export const DOSSIER = "anamnesis";
const DOSSIER_TITLE = "Anamnesis";

/** Headache Diary's own categories; read here, written only there. */
const HEADACHE_DAY = "headache-day";
const HEADACHE_REGIMEN = "headache-regimen";

export interface StoreSettings {
	folder: string;
	headachePerson: string;
}

export interface TrackerFile {
	path: string;
	person: string;
	source: Source;
	data: string;
	first: string;
	last: string;
	imported: string;
}

const clock = (now: Date) => `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

export class Store {
	private readonly listeners = new Set<() => void>();
	private timer: number | null = null;
	/** The notes that matter, by path; null until the vault was walked once. */
	private index: Map<string, Frontmatter> | null = null;
	private readonly rows = new Map<string, { mtime: number; rows: DataRow[] }>();
	/** Writes run one after the other, so two quick taps never lose one. */
	private writes: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly app: App,
		private readonly settings: () => StoreSettings,
		private readonly saveFolder: (folder: string) => Promise<void>,
	) {}

	// ---------- Reading ----------

	private wanted(fm: Frontmatter | undefined): boolean {
		return kindOf(fm) !== null || fm?.category === HEADACHE_DAY || fm?.category === HEADACHE_REGIMEN;
	}

	private notes(): Map<string, Frontmatter> {
		if (!this.index) {
			this.index = new Map();
			for (const file of this.app.vault.getMarkdownFiles()) {
				const fm: Frontmatter | undefined = this.app.metadataCache.getFileCache(file)?.frontmatter;
				if (fm && this.wanted(fm)) this.index.set(file.path, fm);
			}
		}
		return this.index;
	}

	/** Called for every changed note; keeps the index right without walking the vault again. */
	changed(path: string, fm: Frontmatter | undefined): void {
		if (!this.index) return;
		const known = this.index.has(path);
		if (fm && this.wanted(fm)) this.index.set(path, fm);
		else if (known) this.index.delete(path);
		else return;
		this.notify();
	}

	/** A data file changed or arrived outside this plugin, for example by a sync. */
	touched(path: string): void {
		if (!this.index || !path.endsWith(".csv")) return;
		if (this.rows.has(path) || this.people().some((p) => this.trackers(p.name).some((t) => t.data === path))) this.notify();
	}

	moved(path: string, oldPath: string): void {
		const fm = this.index?.get(oldPath);
		if (!fm) return;
		this.index?.delete(oldPath);
		this.index?.set(path, fm);
		this.notify();
	}

	/** Everything is read again; for when the metadata cache was rebuilt. */
	reset(): void {
		this.index = null;
		this.notify();
	}

	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	notify(): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => {
			this.timer = null;
			for (const listener of this.listeners) listener();
		}, 120);
	}

	unload(): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
		this.listeners.clear();
	}

	private of<T>(kind: RecordKind, read: (path: string, fm: Frontmatter) => T | null): T[] {
		const out: T[] = [];
		for (const [path, fm] of this.notes()) {
			if (fm.category !== CATEGORY[kind]) continue;
			const item = read(path, fm);
			if (item) out.push(item);
		}
		return out;
	}

	/** Everyone with a record of their own, the main person first. */
	people(): Person[] {
		return this.of("person", toPerson).sort((a, b) => Number(b.main) - Number(a.main) || a.name.localeCompare(b.name));
	}

	complaints(person?: string): Complaint[] {
		return this.of("complaint", toComplaint).filter((c) => person === undefined || samePerson(c.person, person));
	}

	measurements(person: string): Measurement[] {
		return this.of("measurement", toMeasurement).filter((m) => samePerson(m.person, person)).sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`));
	}

	/** Who the Headache Diary belongs to: the setting, else the main person. */
	private headachePerson(): string {
		return this.settings().headachePerson || (this.people()[0]?.name ?? "");
	}

	medication(person: string): Medication[] {
		const own = this.of("medication", toMedication).filter((m) => samePerson(m.person, person));
		const changes = samePerson(person, this.headachePerson()) ? [...this.notes()].filter(([, fm]) => fm.category === HEADACHE_REGIMEN).map(([path, fm]) => ({ path, fm })) : [];
		return [...own, ...medicationFromRegimen(changes, person)].sort((a, b) => b.started.localeCompare(a.started));
	}

	headaches(person: string, today: string): HeadacheSummary | null {
		if (!samePerson(person, this.headachePerson())) return null;
		const days = [...this.notes().values()].filter((fm) => fm.category === HEADACHE_DAY).map((fm) => ({ date: readText(fm.date) || readText(fm.event_date), pain: readText(fm.pain) }));
		return headacheSummary(days, today);
	}

	trackers(person: string): TrackerFile[] {
		return this.of("tracker", (path, fm) => {
			const source = (Object.keys(SOURCE_LABEL) as Source[]).find((s) => s === fm.tracker);
			if (!source) return null;
			const folder = path.slice(0, path.lastIndexOf("/") + 1);
			const data = readText(fm.data) || `${path.slice(folder.length).replace(/\.md$/, "")}.csv`;
			return { path, person: readText(fm.person), source, data: `${folder}${data}`, first: readText(fm.first), last: readText(fm.last), imported: readText(fm.imported) };
		}).filter((t) => samePerson(t.person, person));
	}

	private async dataRows(path: string): Promise<DataRow[]> {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return [];
		const known = this.rows.get(path);
		if (known?.mtime === file.stat.mtime) return known.rows;
		const mtime = file.stat.mtime;
		let rows: DataRow[];
		try {
			rows = readRows(await this.app.vault.cachedRead(file));
		} catch (error) {
			// One data file that cannot be read (not synced yet) must not hide the rest.
			console.error("Anamnesis: could not read", path, error);
			return [];
		}
		this.rows.set(path, { mtime, rows });
		return rows;
	}

	async series(person: string): Promise<SeriesMap> {
		const sources = await Promise.all(this.trackers(person).map(async (t) => ({ source: t.source, rows: await this.dataRows(t.data) })));
		return buildSeries(this.measurements(person), sources);
	}

	/** The background and the updates in a complaint note, oldest first. */
	async story(path: string): Promise<{ context: string; updates: LoggedUpdate[] }> {
		const file = this.app.vault.getFileByPath(path);
		const content = file ? await this.app.vault.cachedRead(file) : "";
		return { context: readContext(content), updates: readBubbles(this.style, content).map(parseUpdate) };
	}

	// ---------- Writing ----------

	style: ActivityStyle = DEFAULT_STYLE;

	async loadStyle(): Promise<void> {
		const { adapter } = this.app.vault;
		this.style = styleFromProfile((await adapter.exists(PROFILE_PATH)) ? await adapter.read(PROFILE_PATH) : null);
	}

	private queue<T>(work: () => Promise<T>): Promise<T> {
		const run = this.writes.then(work);
		this.writes = run.catch(() => undefined);
		return run;
	}

	private async makeFolder(path: string): Promise<void> {
		if (!path || path === "/" || this.app.vault.getAbstractFileByPath(path)) return;
		if (path.includes("/")) await this.makeFolder(path.slice(0, path.lastIndexOf("/")));
		try {
			await this.app.vault.createFolder(path);
		} catch (error) {
			// Made meanwhile by a sync or another device is fine; anything else is not.
			if (!(await this.app.vault.adapter.exists(path))) throw error;
		}
	}

	/** The dossier: the one set, one that is there already, or a new one (made by Bubble Vault when it is installed). */
	private async dossier(): Promise<string> {
		const set = this.settings().folder.trim();
		if (set) return normalizePath(set);
		const known = this.app.vault.getMarkdownFiles().find((f) => f.path === `${DOSSIER}/${DOSSIER}.md` || f.path.endsWith(`/${DOSSIER}/${DOSSIER}.md`));
		let note = known?.path ?? "";
		if (!note) {
			// `app.plugins` is not in the typed API; Bubble Vault documents `getPlugin("bubble-vault").api`.
			const { plugins } = this.app as unknown as { plugins?: { getPlugin?: (id: string) => { api?: { version?: string; createWiki?: (r: { title: string }) => Promise<string> } } | null } };
			const api = plugins?.getPlugin?.("bubble-vault")?.api;
			if (api?.version?.split(".")[0] === "1" && api.createWiki) note = await api.createWiki({ title: DOSSIER_TITLE });
			else {
				await this.makeFolder(DOSSIER);
				note = `${DOSSIER}/${DOSSIER}.md`;
				await this.app.vault.create(note, `# ${DOSSIER_TITLE}\n\nHealth records kept by the Anamnesis plugin: complaints, measurements, medication and tracker data. Every record is a note of its own in this folder.\n`);
			}
		}
		const folder = note.slice(0, note.lastIndexOf("/"));
		await this.saveFolder(folder);
		return folder;
	}

	/** Writes a new record; a second one with the same day and name gets a number. */
	private async create(record: NewRecord, files: (name: string) => Record<string, string> = () => ({})): Promise<TFile> {
		await this.loadStyle();
		const folder = await this.dossier();
		const { adapter } = this.app.vault;
		let slug = record.slug;
		for (let n = 2; await adapter.exists(`${folder}/${packageName(record.date, slug)}`); n++) slug = `${record.slug}-${n}`;
		const name = packageName(record.date, slug);
		await this.makeFolder(`${folder}/${name}`);
		for (const [file, content] of Object.entries(files(name))) await this.app.vault.create(`${folder}/${name}/${file}`, content);
		const status = this.style.eventStatus || (this.style.profile && this.app.vault.getFiles().some((f) => f.name === "vault-event-status.base") ? "vault-event-status.base#Wiki status" : "");
		const base = adapter instanceof FileSystemAdapter ? adapter.getBasePath() : null;
		const extra = record.kind === "tracker" ? { data: `${name}.csv` } : {};
		return this.app.vault.create(`${folder}/${name}/${name}.md`, recordText({ style: this.style, folder, base, status }, { ...record, slug, fields: { ...record.fields, ...extra } }));
	}

	private file(path: string): TFile {
		const file = this.app.vault.getFileByPath(path);
		if (!file) throw new Error(`${path} is gone.`);
		return file;
	}

	/** Changes the properties and adds one entry to the Activity of a record. */
	private async edit(path: string, change: (fm: Frontmatter) => void, text: string): Promise<void> {
		await this.loadStyle();
		const file = this.file(path);
		const now = new Date();
		const bubble = { date: dateKey(now), time: clock(now), text };
		// Tried on a copy first: a note that cannot take the entry must not change halfway.
		const content = await this.app.vault.read(file);
		if (text) addBubble(this.style, content, bubble);
		const info = getFrontMatterInfo(content);
		const parsed: unknown = info.exists ? parseYaml(info.frontmatter) : {};
		change({ ...(parsed as Frontmatter) });
		await this.app.fileManager.processFrontMatter(file, change);
		if (text) await this.app.vault.process(file, (current) => addBubble(this.style, current, bubble));
	}

	savePerson(person: Omit<Person, "path"> & { path?: string }): Promise<void> {
		return this.queue(async () => {
			const today = dateKey(new Date());
			const fields = { person: person.name, born: person.born, sex: person.sex, main: person.main };
			if (this.people().some((p) => p.path !== person.path && samePerson(p.name, person.name))) throw new Error(`${person.name} is already here.`);
			if (person.path) {
				const old = this.people().find((p) => p.path === person.path);
				// The records name the person: they follow a new name first, so a failure halfway can be tried again.
				if (old && old.name !== person.name)
					for (const [path, fm] of [...this.notes()])
						if (kindOf(fm) && path !== person.path && samePerson(readText(fm.person), old.name)) await this.edit(path, (f) => void (f.person = person.name), "");
				await this.edit(person.path, (fm) => {
					for (const [key, value] of Object.entries(fields)) {
						if (value === "" || value === false) delete fm[key];
						else fm[key] = value;
					}
				}, "Details changed");
				return;
			}
			await this.create({ kind: "person", date: today, created: today, title: person.name, slug: slugify(`person ${person.name}`), fields: { ...fields, main: person.main || null }, bubbles: [{ date: today, time: clock(new Date()), text: `Records of ${person.name} start here.` }] });
		});
	}

	addComplaint(input: ComplaintInput): Promise<TFile> {
		return this.queue(() => this.create(complaintRecord(input, dateKey(new Date()), clock(new Date()))));
	}

	/** The details of a complaint, without an update on how it is going. */
	editComplaint(c: Complaint, input: Pick<ComplaintInput, "name" | "course" | "area" | "started" | "managedIn">): Promise<void> {
		return this.queue(() =>
			this.edit(c.path, (fm) => {
				fm.complaint = input.name;
				fm.course = input.course;
				fm.started = input.started;
				if (input.area) fm.area = input.area;
				else delete fm.area;
				if (input.managedIn) fm.managed_in = input.managedIn;
				else delete fm.managed_in;
				if (input.course === "chronic" && fm.status === "resolved") {
					fm.status = "calm";
					delete fm.ended;
				} else if (input.course !== "chronic" && fm.status === "calm") fm.status = "resolved";
			}, "Details changed"),
		);
	}

	update(path: string, input: UpdateInput): Promise<void> {
		return this.queue(() => this.edit(path, (fm) => applyUpdate(fm, input, dateKey(new Date())), updateText(input)));
	}

	addMeasurement(person: string, date: string, time: string, values: Partial<Record<MetricKey, number>>, note: string): Promise<TFile> {
		const now = new Date();
		return this.queue(() => this.create(measurementRecord(person, date, time, values, note, dateKey(now), clock(now))));
	}

	editMeasurement(m: Measurement, date: string, values: Partial<Record<MetricKey, number>>, keys: MetricKey[], note: string): Promise<void> {
		return this.queue(() =>
			this.edit(m.path, (fm) => {
				fm.date = date;
				for (const key of keys) {
					const value = values[key];
					// A value that could not be shown in the dialog was not emptied there either.
					if (value !== undefined) fm[key] = value;
					else if (m.values[key] !== undefined) delete fm[key];
				}
			}, `Corrected: ${measurementLine(values)}${note.trim() ? `\n\n${note.trim()}` : ""}`),
		);
	}

	saveMedication(input: Omit<Medication, "path" | "external"> & { path?: string }): Promise<void> {
		return this.queue(async () => {
			const today = dateKey(new Date());
			const fields: Record<string, string> = { medication: input.name, dose: input.dose, started: input.started, ended: input.ended, reason: input.reason };
			const line = `💊 ${input.name}${input.dose ? ` ${input.dose}` : ""} · ${input.ended ? `stopped ${showDate(input.ended)}` : `since ${showDate(input.started)}`}`;
			if (input.path) {
				await this.edit(input.path, (fm) => {
					for (const [key, value] of Object.entries(fields)) {
						if (value) fm[key] = value;
						else delete fm[key];
					}
				}, line);
				return;
			}
			const date = input.started.length === 10 ? input.started : input.started.length === 7 ? `${input.started}-01` : `${input.started}-01-01`;
			await this.create({ kind: "medication", date, created: today, title: `${input.name}, ${showDate(input.started)}`, slug: slugify(input.name), fields: { person: input.person, ...fields }, bubbles: [{ date: today, time: clock(new Date()), text: line }] });
		});
	}

	/** What an import would do to the data of a person, without writing. */
	async previewImport(person: string, found: Found): Promise<{ added: number; changed: number }> {
		const known = this.trackers(person).find((t) => t.source === found.source);
		const { added, changed } = mergeRows(known ? await this.dataRows(known.data) : [], found.rows);
		return { added, changed };
	}

	/** Adds the days of an export to the one data file of that tracker and person. */
	importRows(person: string, found: Found): Promise<{ added: number; changed: number }> {
		return this.queue(async () => {
			const now = new Date();
			const today = dateKey(now);
			const label = SOURCE_LABEL[found.source];
			const known = this.trackers(person).find((t) => t.source === found.source);
			const csv = known ? this.app.vault.getFileByPath(known.data) : null;
			if (known && !csv) throw new Error(`The data file ${known.data} is missing. Put it back or remove its note first.`);
			let merged = mergeRows([], found.rows);
			// Merged while writing, so a sync in between is not overwritten.
			if (csv) await this.app.vault.process(csv, (text) => {
				merged = mergeRows(readAllRows(text), found.rows);
				return merged.added || merged.changed ? writeRows(merged.rows) : text;
			});
			const { rows, added, changed } = merged;
			const fields = { first: rows[0].date, last: rows[rows.length - 1].date, days: new Set(rows.map((r) => r.date)).size, metrics: [...new Set(rows.map((r) => r.metric))].sort(), imported: today };
			const line = `📥 ${label} export read · ${added.toLocaleString("en-US")} new values${changed ? `, ${changed.toLocaleString("en-US")} corrected` : ""} · ${showDate(fields.first)} – ${showDate(fields.last)}`;
			if (known && csv) {
				await this.edit(known.path, (fm) => void Object.assign(fm, fields), line);
			} else {
				await this.create(
					{ kind: "tracker", date: today, created: today, title: `${label} data ${person}`, slug: slugify(`${found.source} ${person}`), fields: { person, tracker: found.source, ...fields }, bubbles: [{ date: today, time: clock(now), text: line }] },
					(name) => ({ [`${name}.csv`]: writeRows(rows) }),
				);
			}
			this.notify();
			return { added, changed };
		});
	}
}
