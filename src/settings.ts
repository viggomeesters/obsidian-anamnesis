import { PluginSettingTab, Setting, type App, type SettingDefinitionItem } from "obsidian";
import type Anamnesis from "./main.ts";

export interface Settings {
	/** The dossier folder; empty until the first record is written. */
	folder: string;
	/** Ask about open complaints when the vault opens. */
	ask: boolean;
	/** Whose Headache Diary it is; empty for the main person. */
	headachePerson: string;
	/** The person last looked at. */
	person: string;
}

export function normalizeSettings(data: unknown): Settings {
	const raw = (data && typeof data === "object" ? data : {}) as Partial<Record<keyof Settings, unknown>>;
	const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
	return { folder: text(raw.folder).replace(/^\/+|\/+$/g, ""), ask: raw.ask !== false, headachePerson: text(raw.headachePerson), person: text(raw.person) };
}

const FOLDER_DESC = "Where new records go. Leave it empty and the first record makes an Anamnesis folder. Records that exist stay where they are and are always found.";
const ASK_DESC = "When you open the vault, ask how an open complaint is going if it is time to. At most once a day per complaint.";
const HEADACHE_DESC = "If you use the Headache Diary plugin with Bubble Vault: whose diary it is. Its headache days and preventive medication are shown with that person. Empty means the main person.";

/** From Obsidian 1.13 the tab comes from getSettingDefinitions(); before that, from display(). */
export class AnamnesisSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: Anamnesis) {
		super(app, plugin);
	}

	private rows(): { name: string; desc: string; render: (s: Setting) => void }[] {
		const { plugin } = this;
		return [
			{ name: "Folder", desc: FOLDER_DESC, render: (s) => void s.addText((t) => t.setPlaceholder("Automatic").setValue(plugin.settings.folder).onChange((v) => plugin.saveSettings({ folder: v.trim().replace(/^\/+|\/+$/g, "") }))) },
			{ name: "Ask how it is going", desc: ASK_DESC, render: (s) => void s.addToggle((t) => t.setValue(plugin.settings.ask).onChange((ask) => plugin.saveSettings({ ask }))) },
			{ name: "Headache Diary belongs to", desc: HEADACHE_DESC, render: (s) => void s.addText((t) => t.setPlaceholder("Main person").setValue(plugin.settings.headachePerson).onChange((v) => plugin.saveSettings({ headachePerson: v.trim() }))) },
		];
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.rows();
	}

	display(): void {
		this.containerEl.empty();
		for (const row of this.rows()) row.render(new Setting(this.containerEl).setName(row.name).setDesc(row.desc));
	}
}
