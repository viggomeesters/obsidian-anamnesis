import { Notice, Platform, Plugin, setIcon } from "obsidian";
import { BriefModal, ComplaintModal, findPerson, ImportModal, MeasureModal, MedicationModal, PersonModal, UpdateModal, type Draft } from "./modals.ts";
import { answersFor, dateKey, dueCheckins, isAdult, samePerson, showPeriod, UPDATE_INFO, type Complaint, type Person, type Update } from "./model.ts";
import { AnamnesisSettingTab, normalizeSettings, type Settings } from "./settings.ts";
import { Store } from "./store.ts";
import { AnamnesisView, VIEW } from "./view.ts";
import { insights } from "./insights.ts";
import { briefText } from "./brief.ts";
import { actionNotice, fail } from "./ui.ts";

const ASKED = "anamnesis-asked";
/** More questions at once would only be clicked away, and cover a phone. */
const maxQuestions = () => (Platform.isPhone ? 1 : 3);

const stateOf = (c: Complaint) => [c.status, c.updated, c.trend, c.checkin, c.severity].join("|");

export default class Anamnesis extends Plugin {
	settings: Settings = normalizeSettings(null);
	store!: Store;
	/** Answers that were typed and not saved, by complaint. */
	readonly drafts = new Map<string, Draft>();
	/** The message that offers to go on with one. */
	unsaved: Notice | null = null;
	/** The questions on screen, by complaint, with what was known when they were asked. */
	private readonly questions = new Map<string, { notice: Notice; el: HTMLElement; person: string; state: string; byCommand: boolean }>();

	async onload(): Promise<void> {
		this.settings = normalizeSettings(await this.loadData());
		this.store = new Store(this.app, () => this.settings, (folder) => this.saveSettings({ folder }));
		this.registerView(VIEW, (leaf) => new AnamnesisView(leaf, this));
		this.addRibbonIcon("heart-pulse", "Open Anamnesis", () => void this.openView());
		this.addSettingTab(new AnamnesisSettingTab(this.app, this));

		const forPerson = (open: (person: string) => void) => () => {
			const person = this.currentPerson();
			if (person) open(person.name);
			else new PersonModal(this.app, this).open();
		};
		this.addCommand({ id: "open", name: "Open", callback: () => void this.openView() });
		this.addCommand({ id: "log-complaint", name: "Log a complaint", callback: forPerson((p) => new ComplaintModal(this.app, this, p).open()) });
		this.addCommand({ id: "check-in", name: "Ask how it is going now", callback: () => this.askNow() });
		this.addCommand({ id: "add-measurement", name: "Add a measurement", callback: forPerson((p) => new MeasureModal(this.app, this, p, false).open()) });
		this.addCommand({ id: "fitness-test", name: "Do the fitness test", callback: () => this.openFitnessTest() });
		this.addCommand({ id: "add-medication", name: "Add medication", callback: forPerson((p) => new MedicationModal(this.app, this, p).open()) });
		this.addCommand({ id: "import", name: "Import tracker data", callback: forPerson((p) => new ImportModal(this.app, this, p).open()) });
		this.addCommand({ id: "brief", name: "Make a health brief", callback: forPerson((p) => void this.openBrief(p)) });

		this.registerEvent(this.app.metadataCache.on("changed", (file, _data, cache) => this.store.changed(file.path, cache.frontmatter)));
		this.registerEvent(this.app.vault.on("modify", (file) => this.store.touched(file.path)));
		this.registerEvent(this.app.vault.on("delete", (file) => this.store.changed(file.path, undefined)));
		this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
			const draft = this.drafts.get(oldPath);
			if (draft) this.drafts.set(file.path, draft);
			this.drafts.delete(oldPath);
			this.store.moved(file.path, oldPath);
		}));
		// The first time every note is known, also after a start with a cold cache.
		let resolved = false;
		this.registerEvent(
			this.app.metadataCache.on("resolved", () => {
				if (resolved) return;
				resolved = true;
				this.store.reset();
				this.askDue();
			}),
		);
		this.register(this.store.onChange(() => this.hideAnswered()));
		this.registerEvent(this.app.workspace.on("layout-change", () => this.hideInView()));
		this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.hideInView()));
		this.app.workspace.onLayoutReady(() => {
			this.registerEvent(this.app.vault.on("create", (file) => this.store.touched(file.path)));
			void this.store.loadStyle().then(() => this.askDue(), (error) => fail("Could not read the Bubble Vault profile", error));
		});
		// A device that stays on for days asks again on a new day.
		this.registerInterval(window.setInterval(() => this.askDue(), 60 * 60 * 1000));
	}

	onunload(): void {
		this.unsaved?.hide();
		for (const { notice } of this.questions.values()) notice.hide();
		this.store.unload();
	}

	async saveSettings(change: Partial<Settings>): Promise<void> {
		Object.assign(this.settings, change);
		await this.saveData(this.settings);
		this.store.notify();
	}

	async onExternalSettingsChange(): Promise<void> {
		this.settings = normalizeSettings(await this.loadData());
		this.store.notify();
	}

	currentPerson(): Person | undefined {
		return findPerson(this.store.people(), this.settings.person);
	}

	choosePerson(name: string): void {
		if (name === this.settings.person) return;
		void this.saveSettings({ person: name });
		this.hideInView();
	}

	async openView(): Promise<AnamnesisView | null> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(VIEW)[0] ?? workspace.getLeaf("tab");
		await leaf.setViewState({ type: VIEW, active: true });
		await workspace.revealLeaf(leaf);
		return leaf.view instanceof AnamnesisView ? leaf.view : null;
	}

	/** Says what was saved, and where the complaint is now. */
	saved(c: Complaint, update: Update): void {
		const what = update === "gone" ? `${c.name} is closed. You find it under Complaints, in the list Earlier.` : update === "note" ? `Note on ${c.name} saved.` : `${c.name}: ${UPDATE_INFO[update].label.toLowerCase()}. Saved.`;
		actionNotice(what, "Open", () => void this.openComplaint(c.path, update === "gone"));
	}

	private async openComplaint(path: string, closed: boolean): Promise<void> {
		const c = this.store.complaints().find((x) => x.path === path);
		if (!c) {
			new Notice("This complaint is no longer here.");
			return;
		}
		this.choosePerson(c.person);
		const view = await this.openView();
		// Just closed: the index may not know it yet.
		view?.show(c, closed || c.status === "resolved");
	}

	private openFitnessTest(): void {
		const today = dateKey(new Date());
		const person = this.currentPerson();
		if (person && isAdult(person.born, today)) new MeasureModal(this.app, this, person.name, true).open();
		else if (person) new Notice("The fitness test is for adults.");
		else new PersonModal(this.app, this).open();
	}

	async openBrief(name: string): Promise<void> {
		try {
			const person = findPerson(this.store.people(), name);
			if (!person) return;
			const today = dateKey(new Date());
			const complaints = this.store.complaints(person.name);
			const medication = this.store.medication(person.name);
			const series = await this.store.series(person.name);
			const log = new Map<string, string[]>();
			for (const c of complaints) {
				const { context, updates } = await this.store.story(c.path);
				const lines = updates.filter((u) => u.text || u.update !== "started").map((u) => `${u.date}: ${[u.line, u.text].filter(Boolean).join(". ")}`);
				log.set(c.path, context ? [context, ...lines] : lines);
			}
			const input = { person, complaints, medication, series, headaches: this.store.headaches(person.name, today), insights: insights({ complaints, medication, series, today, adult: isAdult(person.born, today) }), log, today };
			new BriefModal(this.app, person.name, briefText(input, false), briefText(input, true)).open();
		} catch (error) {
			fail("Could not make the health brief", error);
		}
	}

	// ---------- How is it going ----------

	private asked(today: string): string[] {
		const saved = this.app.loadLocalStorage(ASKED) as { day?: string; paths?: string[] } | null;
		return saved?.day === today && Array.isArray(saved.paths) ? saved.paths : [];
	}

	/** Asks about the complaints that are due and were not asked about today on this device. */
	private askDue(): void {
		if (!this.settings.ask) return;
		const today = dateKey(new Date());
		const asked = this.asked(today);
		// One closed without an answer is no longer on screen.
		for (const [path, { el }] of this.questions) if (!el.isConnected) this.questions.delete(path);
		const due = dueCheckins(this.store.complaints(), today).filter((c) => !asked.includes(c.path) && !this.inView(c.person)).slice(0, Math.max(0, maxQuestions() - this.questions.size));
		if (!due.length) return;
		this.app.saveLocalStorage(ASKED, { day: today, paths: [...asked, ...due.map((c) => c.path)] });
		for (const c of due) this.ask(c);
	}

	/** The overview already asks about the person it shows; a notice would only cover it. */
	private inView(person: string): boolean {
		const current = this.currentPerson();
		return !!current && samePerson(current.name, person) && this.app.workspace.getLeavesOfType(VIEW).some(({ view }) => view instanceof AnamnesisView && view.asks && view.containerEl.isShown());
	}

	hideInView(): void {
		for (const [path, { notice, person, byCommand }] of this.questions) {
			// Asked for by command: those stay until they are answered.
			if (byCommand || !this.inView(person)) continue;
			notice.hide();
			this.questions.delete(path);
		}
	}

	private askNow(): void {
		const open = this.store.complaints().filter((c) => c.status === "active").sort((a, b) => a.updated.localeCompare(b.updated));
		if (!open.length) new Notice("No open complaints.");
		for (const { notice } of this.questions.values()) notice.hide();
		this.questions.clear();
		for (const c of open.slice(0, maxQuestions())) this.ask(c, true);
	}

	/** Takes away a question that was answered in the view or on another device. */
	private hideAnswered(): void {
		const now = new Map(this.store.complaints().map((c) => [c.path, stateOf(c)]));
		for (const [path, { notice, state }] of this.questions) {
			if (now.get(path) === state) continue;
			notice.hide();
			this.questions.delete(path);
		}
	}

	/** The question as a notice with the answers in it: one tap and it is saved. */
	private ask(c: Complaint, byCommand = false): void {
		const today = dateKey(new Date());
		const more = this.store.people().length > 1;
		const body = createFragment();
		const el = body.createDiv({ cls: "an-ask" });
		el.createDiv({ cls: "an-ask-title", text: `How is it: ${c.name}${more ? ` (${c.person})` : ""}?` });
		el.createDiv({ cls: "an-ask-sub", text: [showPeriod(c, today), c.severity === null ? "" : `last ${c.severity}/10`].filter(Boolean).join(" · ") });
		const row = el.createDiv({ cls: "an-ask-row" });
		const notice = new Notice(body, 0);
		this.questions.get(c.path)?.notice.hide();
		this.questions.set(c.path, { notice, el, person: c.person, state: stateOf(c), byCommand });
		const done = () => {
			notice.hide();
			this.questions.delete(c.path);
		};
		for (const answer of answersFor(c)) {
			const info = UPDATE_INFO[answer];
			const button = row.createEl("button", { cls: `an-tone-${info.tone}`, attr: { type: "button" } });
			setIcon(button.createSpan({ attr: { "aria-hidden": "true" } }), info.icon);
			button.createSpan({ text: info.label });
			button.addEventListener("click", (event) => {
				// A tap beside the answers closes the notice; one on an answer must not do more.
				event.stopPropagation();
				done();
				this.answer(c, answer);
			});
		}
	}

	/** Better, same and worse are saved at once, unless there is unsaved text; "gone" first asks since when. */
	answer(c: Complaint, update: Update): void {
		if (update === "gone" || update === "note" || update === "flare" || this.drafts.has(c.path)) {
			new UpdateModal(this.app, this, c, update).open();
			return;
		}
		this.store.update(c.path, { update, severity: null, text: "" }).then(
			() => this.saved(c, update),
			(error) => fail("Could not save", error),
		);
	}
}
