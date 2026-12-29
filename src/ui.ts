// Small building blocks shared by the dialogs and the view.
import { Notice, setIcon } from "obsidian";
import { addDays, dateKey, isPartialDate, relativeDay, showDate } from "./model.ts";

/** A row of buttons of which one is chosen. */
export function chips<T extends string>(parent: HTMLElement, options: { value: T; label: string }[], selected: T | null, label: string, onPick: (value: T) => void): void {
	const row = parent.createDiv({ cls: "an-chips", attr: { role: "group", "aria-label": label } });
	const buttons = options.map(({ value, label: text }) => {
		const button = row.createEl("button", { cls: "an-chip", text, attr: { type: "button", "aria-pressed": String(value === selected) } });
		button.addEventListener("click", () => {
			for (const b of buttons) b.setAttribute("aria-pressed", String(b === button));
			onPick(value);
		});
		return button;
	});
}

/** A labelled block in a dialog. */
export function field(parent: HTMLElement, label: string, help = ""): HTMLElement {
	const el = parent.createDiv({ cls: "an-field" });
	el.createDiv({ cls: "an-field-label", text: label });
	if (help) el.createDiv({ cls: "an-field-help", text: help });
	return el;
}

export function textInput(parent: HTMLElement, value: string, placeholder: string, label: string, onInput: (value: string) => void): HTMLInputElement {
	const input = parent.createEl("input", { type: "text", cls: "an-input", placeholder, value, attr: { "aria-label": label } });
	input.addEventListener("input", () => onInput(input.value.trim()));
	return input;
}

export function textArea(parent: HTMLElement, placeholder: string, label: string, onInput: (value: string) => void): HTMLTextAreaElement {
	const area = parent.createEl("textarea", { cls: "an-input", placeholder, attr: { rows: "3", "aria-label": label } });
	area.addEventListener("input", () => onInput(area.value));
	return area;
}

export function iconButton(parent: HTMLElement, icon: string, label: string, onClick: (event: MouseEvent) => void): HTMLButtonElement {
	const button = parent.createEl("button", { cls: ["clickable-icon", "an-icon-button"], attr: { type: "button", "aria-label": label } });
	setIcon(button, icon);
	button.addEventListener("click", onClick);
	return button;
}

export function button(parent: HTMLElement, text: string, options: { cta?: boolean; icon?: string }, onClick: () => void): HTMLButtonElement {
	const el = parent.createEl("button", { cls: options.cta ? ["mod-cta", "an-button"] : "an-button", attr: { type: "button" } });
	if (options.icon) setIcon(el.createSpan({ cls: "an-button-icon", attr: { "aria-hidden": "true" } }), options.icon);
	el.createSpan({ text });
	el.addEventListener("click", onClick);
	return el;
}

/** A message with one thing to do about it. */
export function actionNotice(text: string, label: string, run: () => void): Notice {
	const body = createFragment();
	const el = body.createDiv({ cls: "an-notice" });
	el.createDiv({ text });
	button(el, label, {}, run);
	return new Notice(body, 10000);
}

/** 0 to 10 as a row of buttons; tapping the chosen one clears it. */
export function severityPicker(parent: HTMLElement, value: number | null, onPick: (value: number | null) => void): void {
	const row = parent.createDiv({ cls: "an-severity", attr: { role: "group", "aria-label": "How bad, 0 to 10" } });
	let current = value;
	const buttons = Array.from({ length: 11 }, (_, n) => {
		const el = row.createEl("button", { text: String(n), cls: `is-level-${n < 4 ? "low" : n < 7 ? "mid" : "high"}`, attr: { type: "button" } });
		el.addEventListener("click", () => {
			current = current === n ? null : n;
			mark();
			onPick(current);
		});
		return el;
	});
	const mark = () => buttons.forEach((b, n) => b.setAttribute("aria-pressed", String(n === current)));
	mark();
	const ends = parent.createDiv({ cls: "an-severity-ends" });
	ends.createSpan({ text: "No trouble" });
	ends.createSpan({ text: "Unbearable" });
}

/** A date with quick picks; `partial` also takes only a month or a year, `unknown` adds the answer that nobody knows. */
export function dateField(parent: HTMLElement, value: string, quick: number[], partial: boolean, onChange: (value: string) => void, unknown?: { chosen: boolean; onChange: (chosen: boolean) => void }): void {
	const el = parent.createDiv({ cls: "an-date" });
	const today = dateKey(new Date());
	let current = value;
	let loose = current !== "" && current.length < 10;
	let nobodyKnows = unknown?.chosen ?? false;
	const set = (next: string, isUnknown = false) => {
		current = next;
		nobodyKnows = isUnknown;
		onChange(next);
		unknown?.onChange(isUnknown);
	};
	const draw = () => {
		el.empty();
		if (quick.length) {
			const picks = quick.map((n) => addDays(today, -n));
			const row = el.createDiv({ cls: "an-chips" });
			for (const day of picks) {
				const name = relativeDay(day, today);
				const chip = row.createEl("button", { cls: "an-chip", text: name.charAt(0).toUpperCase() + name.slice(1), attr: { type: "button", "aria-pressed": String(day === current) } });
				chip.addEventListener("click", () => {
					loose = false;
					set(day);
					draw();
				});
			}
			if (unknown) {
				const chip = row.createEl("button", { cls: "an-chip", text: "Don't know", attr: { type: "button", "aria-pressed": String(nobodyKnows) } });
				chip.addEventListener("click", () => {
					loose = false;
					set("", !nobodyKnows);
					draw();
				});
			}
		}
		const line = el.createDiv({ cls: "an-date-line" });
		if (loose) {
			const input = line.createEl("input", { type: "text", cls: "an-input", placeholder: "2024-06 or 2019", value: current, attr: { "aria-label": "Month or year", inputmode: "numeric" } });
			const said = line.createSpan({ cls: "an-date-said", text: isPartialDate(current) ? showDate(current) : "" });
			input.addEventListener("input", () => {
				set(input.value.trim());
				said.setText(isPartialDate(current) ? showDate(current) : "");
			});
		} else {
			const input = line.createEl("input", { type: "date", cls: "an-input", value: current, attr: { "aria-label": "Date", max: today } });
			input.addEventListener("change", () => {
				set(input.value);
				draw();
			});
		}
		if (partial) {
			const toggle = line.createEl("button", { cls: "an-link", text: loose ? "Pick a day" : "Only the month or year", attr: { type: "button" } });
			toggle.addEventListener("click", () => {
				loose = !loose;
				set(loose ? current.slice(0, 7) : current.length === 10 ? current : "");
				draw();
			});
		}
	};
	draw();
}

export function fail(what: string, error: unknown): void {
	console.error(`Anamnesis: ${what}`, error);
	new Notice(`${what}: ${error instanceof Error ? error.message : String(error)}`, 8000);
}
