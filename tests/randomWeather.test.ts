import { MersenneTwister19937, Random } from "random-js";
import { describe, expect, it } from "vitest";
import { buildRandomWeatherPanel } from "../src/commands/template/randomWeather";
import type { RandomWeatherEntry } from "../src/interfaces";
import i18next from "../src/localization/init";
import {
	activePool,
	drawWeather,
	localizePreset,
	mergePools,
	presetPool,
	sameWeather,
} from "../src/randomWeather";

const sun: RandomWeatherEntry = { emoji: "☀️", short: "Sunny", long: "Sunny all day" };
const rain: RandomWeatherEntry = { emoji: "🌧️", short: "Rain", long: "Rain all day" };
const snow: RandomWeatherEntry = { emoji: "🌨️", short: "Snow", long: "Snow all day" };

/** Draw many times with a fixed seed and count the results by short text */
function countDraws(pool: RandomWeatherEntry[], previous?: RandomWeatherEntry) {
	const rng = new Random(MersenneTwister19937.seed(42));
	const counts: Record<string, number> = {};
	for (let i = 0; i < DRAWS; i++) {
		const short = drawWeather(pool, previous, !!previous, rng)!.short;
		counts[short] = (counts[short] ?? 0) + 1;
	}
	return counts;
}

const DRAWS = 10_000;

describe("drawWeather", () => {
	it("returns undefined for an empty pool", () => {
		expect(drawWeather([])).toBeUndefined();
	});

	it("respects the weights", () => {
		const pool = [
			{ ...sun, weight: 1 },
			{ ...rain, weight: 3 },
		];
		const counts = countDraws(pool);
		expect(counts.Sunny! / DRAWS).toBeCloseTo(0.25, 1);
		expect(counts.Rain! / DRAWS).toBeCloseTo(0.75, 1);
	});

	it("defaults the weight to 1", () => {
		const counts = countDraws([sun, rain]);
		expect(counts.Sunny! / DRAWS).toBeCloseTo(0.5, 1);
		expect(counts.Rain! / DRAWS).toBeCloseTo(0.5, 1);
	});

	it("excludes the previous value with noRepeat", () => {
		const counts = countDraws([sun, rain, snow], sun);
		expect(Object.keys(counts).sort()).toEqual(["Rain", "Snow"]);
	});

	it("keeps the only entry even with noRepeat", () => {
		expect(drawWeather([sun], sun, true)?.short).toBe("Sunny");
	});

	it("does not return the weight", () => {
		expect(drawWeather([{ ...sun, weight: 2 }])).toEqual({
			emoji: sun.emoji,
			short: sun.short,
			long: sun.long,
		});
	});
});

describe("mergePools", () => {
	it("skips duplicates", () => {
		const result = mergePools([sun], [sun, rain], 25);
		expect(result.pool).toHaveLength(2);
		expect(result.added).toBe(1);
		expect(result.overflow).toBe(0);
	});

	it("stops at the limit", () => {
		const result = mergePools([sun], [rain, snow], 2);
		expect(result.pool).toHaveLength(2);
		expect(result.added).toBe(1);
		expect(result.overflow).toBe(1);
	});
});

describe("sameWeather", () => {
	it("compares emoji and texts", () => {
		expect(sameWeather(sun, { ...sun, weight: 5 })).toBe(true);
		expect(sameWeather(sun, rain)).toBe(false);
		expect(sameWeather(sun, undefined)).toBe(false);
	});
});

describe("activePool", () => {
	// biome-ignore lint/suspicious/noExplicitAny: stub of the translation function
	const ul = ((key: string) => key) as any;
	const base = { location: "London", computeAtStart: true };

	it("uses the prefab list without a custom list", () => {
		expect(activePool(base, ul).length).toBeGreaterThan(0);
	});

	it("keeps a cleared list empty", () => {
		expect(activePool({ ...base, pool: [] }, ul)).toEqual([]);
	});

	it("uses the custom list", () => {
		expect(activePool({ ...base, pool: [sun] }, ul)).toEqual([sun]);
	});
});

describe("buildRandomWeatherPanel", () => {
	// biome-ignore lint/suspicious/noExplicitAny: stub of the translation function
	const ul = ((key: string) => key) as any;
	const base = { location: "London", computeAtStart: true };

	it("builds the panel of a cleared list", () => {
		expect(() => buildRandomWeatherPanel({ ...base, pool: [] }, ul)).not.toThrow();
	});

	it("builds the panel of the prefab and of a custom list", () => {
		expect(() => buildRandomWeatherPanel(base, ul)).not.toThrow();
		expect(() =>
			buildRandomWeatherPanel({ ...base, pool: [sun, rain] }, ul)
		).not.toThrow();
	});
});

describe("localizePreset", () => {
	const en = i18next.getFixedT("en");
	const fr = i18next.getFixedT("fr");

	it("translates a prefab entry saved in another language", () => {
		const [first] = presetPool(en);
		expect(localizePreset({ ...first!, weight: 3 }, fr)).toEqual({
			...presetPool(fr)[0],
			weight: 3,
		});
	});

	it("keeps a custom entry as is", () => {
		expect(localizePreset(sun, fr)).toBe(sun);
	});

	it("keeps a custom entry typed as a prefab text of another language", () => {
		const { preset: _, ...typed } = presetPool(en)[0]!;
		expect(localizePreset(typed, fr)).toBe(typed);
	});

	it("keeps the prefab key of a drawn entry", () => {
		const rng = new Random(MersenneTwister19937.seed(1));
		expect(drawWeather(presetPool(en), undefined, false, rng)?.preset).toBeDefined();
	});

	it("gives a saved prefab pool in the current language", () => {
		const pool = activePool({ location: "", pool: presetPool(en) } as never, fr);
		expect(pool).toEqual(presetPool(fr));
	});
});
