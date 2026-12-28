import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { mergeRows, parseCsv, readAllRows, readRows, readTrackerFiles, writeRows } from "../src/trackers.ts";
import { average, bmi, buildSeries, thin, valueAt, waistToHeight, type DataRow } from "../src/series.ts";
import { readZip } from "../src/zip.ts";
import { toMeasurement } from "../src/model.ts";

/** A small zip, written by hand so the reader is tested on bytes. */
function zip(files: Record<string, string>, method = 8): ArrayBuffer {
	const local: Buffer[] = [];
	const central: Buffer[] = [];
	let offset = 0;
	for (const [name, text] of Object.entries(files)) {
		const raw = Buffer.from(text);
		const data = method === 8 ? deflateRawSync(raw) : raw;
		const n = Buffer.from(name);
		const head = Buffer.alloc(30);
		head.writeUInt32LE(0x04034b50, 0);
		head.writeUInt16LE(method, 8);
		head.writeUInt16LE(n.length, 26);
		const dir = Buffer.alloc(46);
		dir.writeUInt32LE(0x02014b50, 0);
		dir.writeUInt16LE(method, 10);
		dir.writeUInt32LE(data.length, 20);
		dir.writeUInt32LE(raw.length, 24);
		dir.writeUInt16LE(n.length, 28);
		dir.writeUInt32LE(offset, 42);
		local.push(head, n, data);
		central.push(dir, n);
		offset += 30 + n.length + data.length;
	}
	const dir = Buffer.concat(central);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(Object.keys(files).length, 10);
	end.writeUInt32LE(offset, 16);
	const all = Buffer.concat([...local, dir, end]);
	return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}

const OURA = {
	"App Data/dailyactivity.csv": 'id;active_calories;contributors;day;score;steps\na;246;{"stay_active": 94};2026-01-02;91;8214\nb;100;{};2026-01-03;;0\n',
	"App Data/sleepmodel.csv":
		'id;average_hrv;day;lowest_heart_rate;readiness;total_sleep_duration;type\na;38;2026-01-02;52;{"score": 77, "temperature_deviation": 0.2};25200;long_sleep\nb;20;2026-01-02;60;;3600;sleep\nc;;2026-01-03;;null;28800;long_sleep\n',
	"App Data/dailysleep.csv": "id;contributors;day;score\na;{};2026-01-02;80\n",
	"App Data/temperature.csv": "timestamp;skin_temp\n2026-01-02T00:00:00Z;35\n",
};

test("an Oura zip gives one value per day and metric, nights only", async () => {
	const { found, skipped } = await readTrackerFiles(readZip(zip(OURA)));
	assert.equal(found.length, 1);
	assert.equal(found[0].source, "oura");
	assert.deepEqual(found[0].files.length, 3);
	const text = writeRows(found[0].rows);
	assert.match(text, /2026-01-02,steps,8214\n/);
	assert.match(text, /2026-01-02,sleep_hours,7\n/);
	assert.match(text, /2026-01-02,readiness,77\n/);
	assert.match(text, /2026-01-02,sleep_score,80\n/);
	assert.match(text, /2026-01-03,sleep_hours,8\n/);
	assert.ok(!text.includes("2026-01-03,hrv"));
	assert.equal(skipped, 0);
	assert.deepEqual(readRows(text), found[0].rows);
});

test("a Withings zip: percentages from masses, the first weight of the day, height in cm", async () => {
	const files = {
		"weight.csv": 'Date,"Weight (kg)","Fat mass (kg)","Bone mass (kg)","Muscle mass (kg)","Hydration (kg)",Comments\n"2026-01-02 21:00:00",91,,,,,\n"2026-01-02 07:00:00",90,18,,63,45,"a ""good"" day"\n"2026-01-04 07:00:00",9000,,,,,\n',
		"bp.csv": 'Date,"Heart rate",Systolic,Diastolic,Comments\n"2026-01-02 09:01:12",55,129,74,\n',
		"height.csv": 'Date,"Height (m)",Comments\n"2025-01-01 12:36:05",1.84,\n',
		"account.csv": "email\nsomeone@example.com\n",
	};
	for (const method of [0, 8]) {
		const unpacked = readZip(zip(files, method)).map((f) => (f.name === "account.csv" ? { ...f, text: () => Promise.reject(new Error("opened")) } : f));
		const { found, skipped } = await readTrackerFiles(unpacked);
		const at = (metric: string) => found[0].rows.find((r) => r.metric === metric)?.value;
		assert.deepEqual([at("weight"), at("body_fat"), at("muscle"), at("height"), at("systolic"), at("pulse")], [90, 20, 70, 184, 129, 55]);
		assert.equal(skipped, 1);
		assert.ok(!found[0].files.includes("account.csv"));
	}
});

test("a damaged or foreign file is refused, an unknown zip finds nothing", async () => {
	assert.throws(() => readZip(new TextEncoder().encode("not a zip at all, really not").buffer), /not a zip/);
	const cut = zip(OURA).slice(200);
	await assert.rejects(async () => readTrackerFiles(readZip(cut)));
	assert.deepEqual((await readTrackerFiles(readZip(zip({ "photo.txt": "x" })))).found, []);
});

test("CSV: quotes, CRLF, bare JSON and an empty file", () => {
	assert.deepEqual(parseCsv('a,b\r\n"x, y","line\nbreak"\r\n'), [{ a: "x, y", b: "line\nbreak" }]);
	assert.deepEqual(parseCsv('a;b\n1;{"k": "v"}\n'), [{ a: "1", b: '{"k": "v"}' }]);
	assert.deepEqual(parseCsv(""), []);
});

test("a CSV of your own: decimal commas count, unreadable values are reported", async () => {
	const own = { name: "own.csv", loose: true, text: () => Promise.resolve("date;metric;value\n2026-03-14;weight;82,4\n2026-03-15;weight;heavy\n") };
	const { found, skipped } = await readTrackerFiles([own]);
	assert.deepEqual([found[0].rows, skipped], [[{ date: "2026-03-14", metric: "weight", value: 82.4 }], 1]);
});

test("a data file with a line that is not understood is not written again", () => {
	assert.equal(readAllRows("date,metric,value\n2026-03-14,steps,5\n").length, 1);
	assert.deepEqual(readAllRows(""), []);
	for (const line of ["14-03-2026,steps,5", "2026-03-14,mood,5", "2026-03-14,steps,"]) assert.throws(() => readAllRows(`date,metric,value\n${line}\n`), /Line 2/);
	for (const line of ["2026-03-14,weight,80,5", '2026-03-14,steps,"8,214"']) assert.throws(() => readAllRows(`date,metric,value\n${line}\n`), /Line 2/);
	for (const text of ["date,metric,value,note\n2026-03-14,steps,5,x\n", "2026-03-14,steps,5\n"]) assert.throws(() => readAllRows(text), /Line 1/);
	assert.throws(() => readAllRows("date,metric,value\n2026-03-14,steps,5\n2026-03-14,steps,6\n"), /Line 3/);
});

test("importing again adds and corrects, and never drops a known day", () => {
	const row = (date: string, value: number): DataRow => ({ date, metric: "steps", value });
	const merged = mergeRows([row("2026-01-01", 1), row("2026-01-02", 2)], [row("2026-01-02", 3), row("2026-01-03", 4)]);
	assert.deepEqual(merged, { rows: [row("2026-01-01", 1), row("2026-01-02", 3), row("2026-01-03", 4)], added: 1, changed: 1 });
	assert.deepEqual(mergeRows(merged.rows, merged.rows).added, 0);
});

test("a typed value wins over a tracker, Oura over Withings", () => {
	const typed = toMeasurement("m", { date: "2026-01-02", weight: 90, waist: 92, height: 184 });
	assert.ok(typed);
	const series = buildSeries([typed], [
		{ source: "oura", rows: [{ date: "2026-01-02", metric: "steps", value: 10 }] },
		{ source: "withings", rows: [{ date: "2026-01-02", metric: "steps", value: 20 }, { date: "2026-01-02", metric: "weight", value: 80 }, { date: "2026-01-01", metric: "weight", value: 91 }] },
	]);
	assert.deepEqual(series.get("weight"), [{ date: "2026-01-01", value: 91 }, { date: "2026-01-02", value: 90 }]);
	assert.equal(series.get("steps")?.[0].value, 10);
	assert.equal(waistToHeight(series)[0].value, 0.5);
	assert.equal(bmi(series)[1].value.toFixed(1), "26.6");
	assert.equal(valueAt(series.get("weight"), "2026-01-01")?.value, 91);
	assert.equal(average(series.get("weight"), "2026-01-01", "2026-01-02")?.value, 90.5);
});

test("long series are averaged per block, short ones stay as they are", () => {
	const points = Array.from({ length: 1000 }, (_, i) => ({ date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), value: i }));
	const out = thin(points);
	assert.ok(out.length <= 160);
	assert.equal(out[0].value, 3);
	assert.equal(thin(points.slice(0, 5)).length, 5);
});

test("what cannot be read in an import is counted, never guessed", async () => {
	const loose = { name: "own.csv", loose: true, text: async () => 'date,metric,value\n2026-01-01,weight,80,5\n2026-01-02,steps,"8,214"\n2026-01-03,weight,"80,5"\n' };
	const own = await readTrackerFiles([loose]);
	assert.equal(own.skipped, 2);
	assert.deepEqual(own.found[0].rows, [{ date: "2026-01-03", metric: "weight", value: 80.5 }]);
	const scale = await readTrackerFiles(readZip(zip({ "weight.csv": 'Date,"Weight (kg)","Fat mass (kg)"\n2026-01-01 08:00:00,abc,\n2026-01-02 08:00:00,80,\n' })));
	assert.equal(scale.skipped, 1);
	assert.equal(scale.found[0].rows.length, 1);
});
