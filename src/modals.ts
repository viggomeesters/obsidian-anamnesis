import { Modal, Notice, setIcon, type App } from "obsidian";
import type Anamnesis from "./main.ts";
import {
	answersFor, COURSE_HELP, COURSE_LABEL, COURSES, count, dateKey, firstDay, isAdult, isDay, isPartialDate, lastDay, nextCheckin, readNumber, samePerson, showDate, UPDATE_INFO,
	type Complaint, type Course, type Measurement, type Medication, type Person, type Update,
} from "./model.ts";
import { FITNESS_TESTS, inRange, METRICS, metric, type MetricKey } from "./metrics.ts";
import { actionNotice, button, chips, dateField, fail, field, severityPicker, textArea, textInput } from "./ui.ts";
import { readTrackerFiles, SOURCE_LABEL, type Found } from "./trackers.ts";
import { MAX_FILE, readZip, type SourceFile } from "./zip.ts";

/** A dialog with a form: one save button, saving once, and staying open when saving fails. */
abstract class FormModal extends Modal {
	protected busy = false;
	/** Saves the form as it is drawn now. */
	private submit: () => void = () => undefined;

	constructor(
		app: App,
		protected readonly plugin: Anamnesis,
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("an-modal");
		this.scope.register(["Mod"], "Enter", () => {
			this.submit();
			return false;
		});
		this.draw();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	protected abstract draw(): void;

	/** Cancel was chosen, unlike a dialog that is closed some other way. */
	protected discard(): void {}

	protected footer(label: string, save: () => Promise<string | null>): void {
		const row = this.contentEl.createDiv({ cls: "an-footer" });
		button(row, "Cancel", {}, () => {
			this.discard();
			this.close();
		});
		const submit = button(row, label, { cta: true }, () => void run());
		const run = async () => {
			if (this.busy) return;
			this.busy = true;
			submit.disabled = true;
			try {
				const problem = await save();
				if (problem) new Notice(problem);
				else this.close();
			} catch (error) {
				fail("Could not save", error);
			} finally {
				this.busy = false;
				submit.disabled = false;
			}
		};
		this.submit = () => void run();
	}

	/** Nothing to save as the dialog is drawn now. */
	protected noFooter(): void {
		this.submit = () => undefined;
	}

	/** Which person it is for; only asked when there are more. */
	protected personField(current: string, onPick: (name: string) => void, among = this.plugin.store.people()): void {
		const people = among;
		if (people.length < 2) return;
		chips(field(this.contentEl, "Who"), people.map((p) => ({ value: p.name, label: p.name })), current, "Who", onPick);
	}
}

export class PersonModal extends FormModal {
	private readonly person: Omit<Person, "path"> & { path?: string };
	private height = "";
	/** The name before this dialog. */
	private readonly known: string;

	constructor(app: App, plugin: Anamnesis, person?: Person) {
		super(app, plugin);
		this.known = person?.name ?? "";
		this.person = person ? { ...person } : { name: "", born: "", sex: "", main: plugin.store.people().length === 0 };
	}

	protected draw(): void {
		const { contentEl, person } = this;
		this.setTitle(person.path ? `Details of ${person.name}` : "Add a person");
		textInput(field(contentEl, "Name"), person.name, "Name", "Name", (v) => (person.name = v));
		dateField(field(contentEl, "Date of birth", "For the age, which matters when complaints are read together."), person.born, [], false, (v) => (person.born = v));
		chips(field(contentEl, "Sex"), [{ value: "male", label: "Male" }, { value: "female", label: "Female" }], person.sex || null, "Sex", (v) => (person.sex = v));
		if (!person.path) textInput(field(contentEl, "Height in cm", "Optional; it is saved as a first measurement."), "", "", "Height in cm", (v) => (this.height = v));
		this.footer("Save", async () => {
			if (!person.name) return "Fill in a name.";
			if (person.born && person.born > dateKey(new Date())) return "The date of birth lies in the future.";
			const height = this.height ? readNumber(this.height) : null;
			if (this.height && (height === null || !inRange("height", height))) return "The height is a number in centimetres, such as 180.";
			const { headachePerson } = this.plugin.settings;
			await this.plugin.store.savePerson(person);
			if (this.known && samePerson(headachePerson, this.known)) await this.plugin.saveSettings({ headachePerson: person.name });
			if (height !== null) await this.plugin.store.addMeasurement(person.name, dateKey(new Date()), "", { height }, "");
			this.plugin.choosePerson(person.name);
			return null;
		});
	}
}

const AREAS = ["Head", "Eyes", "Ears", "Nose", "Mouth", "Neck", "Shoulder", "Arm", "Hand", "Chest", "Back", "Belly", "Groin", "Hip", "Leg", "Knee", "Foot", "Skin", "Whole body"];

/** A new complaint, or the details of an existing one. */
export class ComplaintModal extends FormModal {
	private person: string;
	private name: string;
	private course: Course;
	private area: string;
	private started: string;
	private severity: number | null = null;
	private text = "";
	private managedIn: string;

	constructor(app: App, plugin: Anamnesis, person: string, private readonly complaint?: Complaint, name = "") {
		super(app, plugin);
		this.person = person;
		this.name = complaint?.name ?? name;
		this.course = complaint?.course ?? "one-time";
		this.area = complaint?.area ?? "";
		this.started = complaint?.started ?? dateKey(new Date());
		this.managedIn = complaint?.managedIn ?? "";
		if (name) this.prefill(name);
	}

	/** A complaint known from before: the same area, and by now a recurring one. */
	private prefill(name: string): boolean {
		const earlier = this.plugin.store.complaints(this.person).find((c) => c.name.toLowerCase() === name.toLowerCase());
		if (!earlier) return false;
		this.area ||= earlier.area;
		this.course = earlier.course === "chronic" ? "chronic" : "recurring";
		return true;
	}

	protected draw(): void {
		const { contentEl } = this;
		contentEl.empty();
		this.setTitle(this.complaint ? "Details of the complaint" : "New complaint");
		if (!this.complaint) this.personField(this.person, (v) => (this.person = v));
		const what = field(contentEl, "What is it");
		const input = textInput(what, this.name, "Neck pain", "What is it", (v) => (this.name = v));
		const known = [...new Set(this.plugin.store.complaints(this.person).map((c) => c.name))].sort();
		const list = what.createEl("datalist", { attr: { id: "an-known-complaints" } });
		for (const name of known) list.createEl("option", { value: name });
		input.setAttribute("list", "an-known-complaints");
		if (!this.complaint) {
			input.addEventListener("change", () => {
				if (!this.prefill(this.name)) return;
				// Changed in place: a new drawing would swallow the click that left this field.
				kind.findAll(".an-chip").forEach((chip, i) => chip.setAttribute("aria-pressed", String(COURSES[i] === this.course)));
				help.setText(COURSE_HELP[this.course]);
				area.value = this.area;
			});
		}
		const kind = field(contentEl, "What kind");
		const help = createDiv({ cls: "an-field-help", text: COURSE_HELP[this.course] });
		chips(kind, COURSES.map((c) => ({ value: c, label: COURSE_LABEL[c] })), this.course, "What kind", (v) => {
			this.course = v;
			help.setText(COURSE_HELP[v]);
		});
		kind.appendChild(help);
		dateField(field(contentEl, "Since when"), this.started, this.complaint ? [] : [0, 1, 2, 7], true, (v) => (this.started = v));
		if (!this.complaint) severityPicker(field(contentEl, "How bad is it now"), this.severity, (v) => (this.severity = v));
		const area = textInput(field(contentEl, "Where"), this.area, "Optional", "Where", (v) => (this.area = v));
		const areas = contentEl.createEl("datalist", { attr: { id: "an-areas" } });
		for (const a of AREAS) areas.createEl("option", { value: a });
		area.setAttribute("list", "an-areas");
		if (!this.complaint) {
			const note = textArea(field(contentEl, "Note"), "What you notice, what you think caused it, what you take for it", "Note", (v) => (this.text = v));
			note.value = this.text;
		} else textInput(field(contentEl, "Kept somewhere else", "The name of the note or plugin with the full story, if there is one."), this.managedIn, "Headache Diary", "Kept somewhere else", (v) => (this.managedIn = v));

		this.footer(this.complaint ? "Save" : "Log complaint", async () => {
			const today = dateKey(new Date());
			if (!this.name) return "Fill in what it is.";
			if (!isPartialDate(this.started)) return "Fill in since when: a day, a month (2024-06) or a year (2019).";
			if (firstDay(this.started) > today) return "The start lies in the future.";
			const base = { name: this.name, course: this.course, area: this.area, started: this.started, managedIn: this.managedIn };
			if (this.complaint) {
				if (this.complaint.ended && firstDay(this.started) > lastDay(this.complaint.ended)) return "The start lies after the end.";
				await this.plugin.store.editComplaint(this.complaint, base);
				return null;
			}
			const open = this.plugin.store.complaints(this.person).find((c) => c.status !== "resolved" && c.name.toLowerCase() === this.name.toLowerCase());
			if (open) {
				new Notice(`${open.name} is already here. Add an update instead.`);
				this.close();
				new UpdateModal(this.app, this.plugin, open, undefined, this.severity, this.text).open();
				return null;
			}
			await this.plugin.store.addComplaint({ person: this.person, ...base, severity: this.severity, text: this.text, checkin: nextCheckin("started", this.severity, this.course === "chronic" ? today : this.started, today) });
			new Notice(`Logged ${this.name}.`);
			return null;
		});
		if (!this.name) input.focus();
	}
}

/** What was filled in when the dialog was closed without saving. */
export interface Draft {
	update: Update;
	severity: number | null;
	text: string;
	ended: string;
	endUnknown: boolean;
}

/** How is it going: one tap on the answer, details when wanted. */
export class UpdateModal extends FormModal {
	private update: Update;
	/** Never filled in beforehand: a date nobody chose would be saved as the truth. */
	private ended = "";
	private endUnknown = false;
	private readonly restored: boolean;
	/** Saved or cancelled: nothing to keep. */
	private settled = false;

	constructor(app: App, plugin: Anamnesis, private readonly complaint: Complaint, update?: Update, private severity: number | null = null, private text = "") {
		super(app, plugin);
		const draft = plugin.drafts.get(complaint.path);
		const kept = draft && [...answersFor(complaint), "note"].includes(draft.update) ? draft.update : undefined;
		this.update = update ?? kept ?? (complaint.status === "active" ? "same" : answersFor(complaint)[0]);
		this.restored = !!draft;
		if (!draft) return;
		this.severity ??= draft.severity;
		this.ended = draft.ended;
		this.endUnknown = draft.endUnknown;
		const known = !text || draft.text === text || draft.text.endsWith(`\n\n${text}`);
		this.text = known ? draft.text : `${draft.text}\n\n${text}`;
	}

	onOpen(): void {
		// On a small screen it would lie over the buttons.
		this.plugin.unsaved?.hide();
		super.onOpen();
	}

	private settle(): void {
		this.settled = true;
		this.plugin.drafts.delete(this.complaint.path);
	}

	protected discard(): void {
		if (!this.busy) this.settle();
	}

	/** Stays open while it is being saved: only then is it known whether the text is safe. */
	close(): void {
		if (!this.busy || this.settled) super.close();
	}

	onClose(): void {
		super.onClose();
		if (this.settled) return;
		const { complaint, plugin, update, severity, text, ended, endUnknown } = this;
		if (!text.trim()) {
			plugin.drafts.delete(complaint.path);
			return;
		}
		const draft: Draft = { update, severity, text, ended, endUnknown };
		plugin.drafts.set(complaint.path, draft);
		plugin.unsaved?.hide();
		plugin.unsaved = actionNotice(`Not saved yet. Your text about ${complaint.name} is kept until you close Obsidian.`, "Continue", () => {
			// By now it may have been saved, renamed or changed.
			const path = [...plugin.drafts].find(([, d]) => d === draft)?.[0];
			const now = plugin.store.complaints().find((c) => c.path === path);
			if (now) new UpdateModal(this.app, plugin, now).open();
			else new Notice("There is nothing left to save here.");
		});
	}

	protected draw(): void {
		const { contentEl, complaint } = this;
		contentEl.empty();
		const gone = this.update === "gone";
		this.setTitle(`How is it: ${complaint.name}`);
		if (this.restored) contentEl.createEl("p", { cls: "an-field-help", text: "This is what you typed before and did not save. Cancel throws it away." });
		const row = contentEl.createDiv({ cls: "an-answers" });
		for (const answer of [...new Set<Update>([...answersFor(complaint), "note"])]) {
			const info = UPDATE_INFO[answer];
			const el = row.createEl("button", { cls: ["an-answer", `an-tone-${info.tone}`], attr: { type: "button", "aria-pressed": String(answer === this.update) } });
			setIcon(el.createSpan({ cls: "an-answer-icon", attr: { "aria-hidden": "true" } }), info.icon);
			el.createSpan({ text: info.label });
			el.addEventListener("click", () => {
				this.update = answer;
				this.draw();
			});
		}
		if (gone) dateField(field(contentEl, "Since when is it gone", "A guess is fine."), this.ended, [0, 1, 3, 7, 14], true, (v) => (this.ended = v), { chosen: this.endUnknown, onChange: (v) => (this.endUnknown = v) });
		else if (this.update !== "note") severityPicker(field(contentEl, "How bad is it now", complaint.severity === null ? "" : `Last time ${complaint.severity}/10.`), this.severity, (v) => (this.severity = v));
		const area = textArea(field(contentEl, "Note"), gone ? "What helped, if you know" : "Optional", "Note", (v) => (this.text = v));
		area.value = this.text;
		this.footer("Save", async () => {
			if (this.update === "note" && !this.text.trim()) return "Type a note first.";
			if (gone && !this.ended && !this.endUnknown) return "Choose since when it is gone, or \"Don't know\".";
			// What is typed or tapped from here on would not be in it.
			contentEl.inert = true;
			try {
				await this.plugin.store.update(complaint.path, { update: this.update, severity: this.severity, text: this.text, ended: gone ? (this.endUnknown ? null : this.ended) : undefined });
			} finally {
				contentEl.inert = false;
			}
			this.settle();
			this.plugin.saved(complaint, this.update);
			return null;
		});
	}
}

const BODY_KEYS: MetricKey[] = ["weight", "waist", "systolic", "diastolic", "pulse", "temperature", "height", "body_fat", "vo2max"];
const FITNESS_KEYS: MetricKey[] = FITNESS_TESTS.flatMap((t) => (t.key === "waist_height" ? (["waist"] as const) : [t.key]));

export class MeasureModal extends FormModal {
	private person: string;
	private date: string;
	private note = "";
	private readonly typed = new Map<MetricKey, string>();

	constructor(app: App, plugin: Anamnesis, person: string, private readonly fitness: boolean, private readonly measurement?: Measurement) {
		super(app, plugin);
		this.person = person;
		this.date = measurement?.date ?? dateKey(new Date());
		for (const [key, value] of Object.entries(measurement?.values ?? {})) this.typed.set(key as MetricKey, String(value));
	}

	protected draw(): void {
		const { contentEl } = this;
		this.setTitle(this.measurement ? "Correct a measurement" : this.fitness ? "Fitness test" : "Add a measurement");
		if (this.fitness && !this.measurement) contentEl.createEl("p", { cls: "an-field-help", text: "Seven short tests, twice a year. Skip what you cannot do today." });
		const people = this.plugin.store.people().filter((p) => !this.fitness || isAdult(p.born, dateKey(new Date())));
		if (!this.measurement) this.personField(this.person, (v) => (this.person = v), people);
		dateField(field(contentEl, "When"), this.date, this.measurement ? [] : [0, 1], false, (v) => (this.date = v));
		const keys = this.measurement ? METRICS.filter((m) => m.manual || this.typed.has(m.key)).map((m) => m.key) : this.fitness ? FITNESS_KEYS : BODY_KEYS;
		const grid = contentEl.createDiv({ cls: this.fitness ? "an-tests" : "an-inputs" });
		for (const key of keys) {
			const m = metric(key);
			const row = grid.createEl("label", { cls: "an-input-row" });
			const words = row.createDiv({ cls: "an-input-words" });
			words.createDiv({ text: m.label });
			const how = this.fitness ? FITNESS_TESTS.find((t) => t.key === key || (key === "waist" && t.key === "waist_height"))?.how : "";
			if (how) words.createDiv({ cls: "an-field-help", text: how });
			const box = row.createDiv({ cls: "an-input-box" });
			const input = box.createEl("input", { type: "text", value: this.typed.get(key) ?? "", attr: { inputmode: key === "sit_reach" ? "text" : "decimal", "aria-label": m.label } });
			input.addEventListener("input", () => this.typed.set(key, input.value.trim()));
			box.createSpan({ text: m.unit });
		}
		textArea(field(contentEl, "Note"), "Optional", "Note", (v) => (this.note = v));
		this.footer("Save", async () => {
			if (!isDay(this.date)) return "Pick a day.";
			if (this.date > dateKey(new Date())) return "The day lies in the future.";
			const values: Partial<Record<MetricKey, number>> = {};
			for (const [key, text] of this.typed) {
				if (!text) continue;
				const value = readNumber(text);
				const m = metric(key);
				if (value === null || !inRange(key, value)) return `${m.label}: fill in a number between ${m.min} and ${m.max}.`;
				values[key] = value;
			}
			if (!Object.keys(values).length) return "Fill in at least one value.";
			if ((values.systolic === undefined) !== (values.diastolic === undefined)) return "Blood pressure needs both numbers.";
			if (values.systolic !== undefined && values.diastolic !== undefined && values.systolic <= values.diastolic) return "The upper blood pressure is higher than the lower one.";
			if (this.measurement) await this.plugin.store.editMeasurement(this.measurement, this.date, values, keys, this.note);
			else {
				const now = new Date();
				const time = this.date === dateKey(now) ? `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` : "";
				await this.plugin.store.addMeasurement(this.person, this.date, time, values, this.note);
				new Notice("Saved.");
			}
			return null;
		});
	}
}

export class MedicationModal extends FormModal {
	private readonly med: Omit<Medication, "path" | "external"> & { path?: string };

	constructor(app: App, plugin: Anamnesis, person: string, med?: Medication) {
		super(app, plugin);
		this.med = med ? { ...med } : { person, name: "", dose: "", started: dateKey(new Date()), ended: "", reason: "" };
	}

	protected draw(): void {
		const { contentEl, med } = this;
		this.setTitle(med.path ? med.name : "Add medication");
		if (!med.path) this.personField(med.person, (v) => (med.person = v));
		textInput(field(contentEl, "Name"), med.name, "Name", "Name", (v) => (med.name = v));
		textInput(field(contentEl, "Dose"), med.dose, "50 mg, once a day", "Dose", (v) => (med.dose = v));
		const reason = textInput(field(contentEl, "What for"), med.reason, "Optional", "What for", (v) => (med.reason = v));
		const list = contentEl.createEl("datalist", { attr: { id: "an-reasons" } });
		for (const name of new Set(this.plugin.store.complaints(med.person).map((c) => c.name))) list.createEl("option", { value: name });
		reason.setAttribute("list", "an-reasons");
		dateField(field(contentEl, "Since when"), med.started, med.path ? [] : [0, 1], true, (v) => (med.started = v));
		dateField(field(contentEl, "Stopped", "Leave empty while you use it."), med.ended, med.path ? [0, 1, 7] : [], true, (v) => (med.ended = v));
		this.footer("Save", async () => {
			if (!med.name) return "Fill in a name.";
			if (!isPartialDate(med.started)) return "Fill in since when: a day, a month (2024-06) or a year (2019).";
			if (firstDay(med.started) > dateKey(new Date())) return "The start lies in the future.";
			if (med.ended && !isPartialDate(med.ended)) return "The stop date is not a date.";
			if (med.ended && lastDay(med.ended) < firstDay(med.started)) return "The stop date lies before the start.";
			await this.plugin.store.saveMedication(med);
			return null;
		});
	}
}

/** Upload the export of a tracker, see what is in it, then add it. */
export class ImportModal extends FormModal {
	private found: Found[] = [];
	private message = "";
	private reading = false;

	constructor(app: App, plugin: Anamnesis, private person: string) {
		super(app, plugin);
	}

	protected draw(): void {
		const { contentEl } = this;
		contentEl.empty();
		this.setTitle("Import tracker data");
		this.personField(this.person, (v) => {
			this.person = v;
			this.draw();
		});
		const drop = contentEl.createEl("label", { cls: "an-drop" });
		setIcon(drop.createDiv({ cls: "an-drop-icon", attr: { "aria-hidden": "true" } }), "upload");
		drop.createDiv({ cls: "an-drop-title", text: this.reading ? "Reading…" : "Choose the zip of Oura or Withings" });
		drop.createDiv({ cls: "an-field-help", text: "Drop it here or tap to choose. Loose CSV files work too. Everything is read on this device; the zip itself is not kept." });
		const input = drop.createEl("input", { type: "file", cls: "an-file", attr: { multiple: "", accept: ".zip,.csv" } });
		input.addEventListener("change", () => void this.read([...(input.files ?? [])]));
		drop.addEventListener("dragover", (event) => {
			event.preventDefault();
			drop.addClass("is-over");
		});
		drop.addEventListener("dragleave", () => drop.removeClass("is-over"));
		drop.addEventListener("drop", (event) => {
			event.preventDefault();
			void this.read([...(event.dataTransfer?.files ?? [])]);
		});
		if (this.message) contentEl.createDiv({ cls: "an-message", text: this.message });
		for (const found of this.found) this.summary(contentEl.createDiv({ cls: "an-import" }), found);
		if (this.found.length) {
			this.footer("Import", async () => {
				let added = 0;
				for (const found of this.found) added += (await this.plugin.store.importRows(this.person, found)).added;
				new Notice(added ? `Imported ${count(added, "new value")}.` : "Everything in it was already here.");
				return null;
			});
		} else {
			this.noFooter();
			const help = contentEl.createEl("details", { cls: "an-help" });
			help.createEl("summary", { text: "Where do I get the zip?" });
			const list = help.createEl("ul");
			list.createEl("li", { text: "Oura: log in on the Oura website and ask for an export of your data under your account." });
			list.createEl("li", { text: "Withings: in the app, under your profile and settings, download your data." });
			list.createEl("li", { text: "Anything else: a CSV with the columns date, metric and value." });
		}
	}

	private summary(el: HTMLElement, found: Found): void {
		const { rows, source } = found;
		el.createDiv({ cls: "an-import-title", text: SOURCE_LABEL[source] });
		el.createDiv({ text: `${count(new Set(rows.map((r) => r.date)).size, "day")}, ${showDate(rows[0].date)} – ${showDate(rows[rows.length - 1].date)}` });
		el.createDiv({ cls: "an-field-help", text: [...new Set(rows.map((r) => r.metric))].map((k) => metric(k).label).join(", ") });
		const state = el.createDiv({ cls: "an-field-help" });
		void this.plugin.store.previewImport(this.person, found).then(({ added, changed }) => {
			state.setText(added || changed ? `${count(added, "new value")}${changed ? `, ${changed.toLocaleString("en-US")} corrected` : ""}` : "Nothing new: all of this is already here");
		});
	}

	private async read(files: File[]): Promise<void> {
		if (!files.length || this.reading) return;
		this.reading = true;
		this.message = "";
		this.found = [];
		this.draw();
		try {
			const sources: SourceFile[] = [];
			for (const file of files) {
				if (file.size > MAX_FILE * 2) throw new Error(`${file.name} is too large.`);
				if (/\.zip$/i.test(file.name)) sources.push(...readZip(await file.arrayBuffer()));
				else sources.push({ name: file.name, loose: true, text: () => file.text() });
			}
			const { found, skipped } = await readTrackerFiles(sources);
			this.found = found;
			this.message = !found.length ? "No data in here that Anamnesis knows." : skipped ? `${count(skipped, "impossible value")} left out.` : "";
		} catch (error) {
			console.error("Anamnesis: could not read the export", error);
			this.message = error instanceof Error ? error.message : String(error);
		}
		this.reading = false;
		// Closed meanwhile: nothing to draw.
		if (this.containerEl.isConnected) this.draw();
	}
}

/** The health brief: read it, copy it, or keep it as a note. */
export class BriefModal extends Modal {
	constructor(app: App, private readonly name: string, private readonly plain: string, private readonly agent: string) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClasses(["an-modal", "is-wide"]);
		this.setTitle(`Health brief of ${this.name}`);
		this.contentEl.createEl("p", { cls: "an-field-help", text: "Everything recorded, on one page. For a doctor's visit, or for an AI agent that looks for patterns. An agent can be wrong; take what it finds to your doctor. Nothing leaves this device until you paste it somewhere." });
		this.contentEl.createEl("pre", { cls: "an-brief", text: this.plain });
		const row = this.contentEl.createDiv({ cls: "an-footer" });
		const copy = (text: string, done: string) => void navigator.clipboard.writeText(text).then(() => new Notice(done), (error) => fail("Could not copy", error));
		button(row, "Copy for my doctor", { icon: "copy" }, () => copy(this.plain, "Copied."));
		button(row, "Copy for an agent", { icon: "sparkles", cta: true }, () => copy(this.agent, "Copied, with instructions for the agent."));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export function findPerson(people: Person[], name: string): Person | undefined {
	return people.find((p) => samePerson(p.name, name)) ?? people[0];
}
