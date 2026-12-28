import { test } from "node:test";
import assert from "node:assert/strict";
import { chartEnd, isShaded } from "../src/charts.ts";

test("a complaint that fills most of the chart is not shaded, a short one is", () => {
	assert.ok(isShaded({ from: "2026-03-01", to: "2026-03-20" }, "2026-01-01", "2026-12-31"));
	assert.ok(!isShaded({ from: "2024-01-01", to: "2026-12-31" }, "2026-01-01", "2026-12-31"));
	assert.ok(isShaded({ from: "2024-01-01", to: "2026-01-20" }, "2026-01-01", "2026-12-31"));
	assert.ok(!isShaded({ from: "2024-01-01", to: "2024-02-01" }, "2026-01-01", "2026-12-31"));
});

test("charts end today, or at the last value when the data stopped", () => {
	assert.equal(chartEnd("2026-12-10", "2026-12-28"), "2026-12-28");
	assert.equal(chartEnd("2026-02-01", "2026-12-28"), "2026-02-01");
});
