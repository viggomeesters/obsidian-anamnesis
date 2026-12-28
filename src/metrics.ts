// Every value the plugin knows, by its property name. The same names are used
// in measurement notes and in the data files of trackers.

export type MetricGroup = "body" | "fitness" | "recovery" | "activity";

export interface Metric {
	key: string;
	label: string;
	unit: string;
	decimals: number;
	group: MetricGroup;
	/** Which way is better; null when that depends. */
	better: "up" | "down" | null;
	/** Values outside this range are typing or export errors. */
	min: number;
	max: number;
	/** Typed in by hand (true) or only read from a tracker. */
	manual: boolean;
}

const def = <K extends string>(key: K, label: string, unit: string, decimals: number, group: MetricGroup, better: Metric["better"], min: number, max: number, manual = true) =>
	({ key, label, unit, decimals, group, better, min, max, manual }) as Metric & { key: K };

export const METRICS = [
	def("weight", "Weight", "kg", 1, "body", null, 1, 400),
	def("height", "Height", "cm", 1, "body", null, 30, 250),
	def("waist", "Waist", "cm", 1, "body", null, 20, 250),
	def("systolic", "Blood pressure, upper", "mmHg", 0, "body", "down", 50, 260),
	def("diastolic", "Blood pressure, lower", "mmHg", 0, "body", "down", 30, 180),
	def("pulse", "Pulse", "bpm", 0, "body", null, 25, 230),
	def("temperature", "Temperature", "°C", 1, "body", null, 30, 44),
	def("body_fat", "Body fat", "%", 1, "body", null, 2, 70),
	def("muscle", "Muscle mass", "%", 1, "body", null, 10, 98, false),
	def("water", "Body water", "%", 1, "body", null, 20, 80, false),
	def("pushups", "Push-ups", "", 0, "fitness", "up", 0, 300),
	def("sit_rise", "Sit and rise", "/10", 1, "fitness", "up", 0, 10),
	def("sit_reach", "Sit and reach", "cm", 0, "fitness", "up", -60, 60),
	def("balance_sec", "Balance, eyes closed", "s", 0, "fitness", "up", 0, 3600),
	def("reaction_ms", "Reaction time", "ms", 0, "fitness", "down", 80, 2000),
	def("grip", "Grip strength", "kg", 1, "fitness", "up", 0, 120),
	def("vo2max", "VO₂ max", "", 1, "fitness", "up", 10, 95),
	def("sleep_hours", "Sleep", "h", 1, "recovery", null, 0, 24, false),
	def("sleep_score", "Sleep score", "", 0, "recovery", "up", 1, 100, false),
	def("readiness", "Readiness", "", 0, "recovery", "up", 1, 100, false),
	def("hrv", "Heart rate variability", "ms", 0, "recovery", "up", 1, 300, false),
	def("resting_hr", "Lowest heart rate at night", "bpm", 0, "recovery", "down", 25, 150, false),
	def("temp_deviation", "Skin temperature, deviation", "°C", 2, "recovery", null, -10, 10, false),
	def("spo2", "Blood oxygen", "%", 1, "recovery", "up", 60, 100, false),
	def("vascular_age", "Vascular age", "years", 0, "recovery", "down", 10, 110, false),
	def("steps", "Steps", "", 0, "activity", "up", 0, 150000, false),
	def("activity_score", "Activity score", "", 0, "activity", "up", 1, 100, false),
	def("active_calories", "Active calories", "kcal", 0, "activity", null, 0, 15000, false),
];

export type MetricKey = (typeof METRICS)[number]["key"];

const BY_KEY = new Map<string, (typeof METRICS)[number]>(METRICS.map((m) => [m.key, m]));

export function metric(key: MetricKey): Metric {
	const found = BY_KEY.get(key);
	if (!found) throw new Error(`Unknown metric: ${key}`);
	return found;
}

export function isMetric(key: string): key is MetricKey {
	return BY_KEY.has(key);
}

export function inRange(key: MetricKey, value: number): boolean {
	const m = metric(key);
	return Number.isFinite(value) && value >= m.min && value <= m.max;
}

/** `90.6 kg`, `9/10`, `8,214`. */
export function showValue(m: Pick<Metric, "unit" | "decimals">, value: number): string {
	const text = value.toLocaleString("en-US", { maximumFractionDigits: m.decimals });
	return m.unit ? (m.unit === "/10" || m.unit === "%" ? `${text}${m.unit}` : `${text} ${m.unit}`) : text;
}

export function showMetric(key: MetricKey, value: number): string {
	return showValue(metric(key), value);
}

/** The seven tests of the Blueprint fitness battery, in the order you do them. Waist to height is worked out. */
export const FITNESS_TESTS: { key: MetricKey | "waist_height"; how: string }[] = [
	{ key: "pushups", how: "As many as you can in one go, chest to the ground." },
	{ key: "sit_rise", how: "Sit on the floor and stand up again. Start at 10; take off 1 for every hand, arm or knee you lean on." },
	{ key: "sit_reach", how: "Legs straight, reach past your toes. At the toes is 0, before them is minus." },
	{ key: "balance_sec", how: "One leg, eyes closed. Do both legs and keep the weaker one." },
	{ key: "reaction_ms", how: "The average of five tries in an online reaction test." },
	{ key: "grip", how: "The best of three with a grip meter, your strongest hand." },
	{ key: "waist_height", how: "Waist at the navel, divided by your height. Below 0.50 is the usual aim." },
];
