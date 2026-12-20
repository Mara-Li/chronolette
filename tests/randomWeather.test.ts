import { MersenneTwister19937, Random } from "random-js";
import { describe, expect, it } from "vitest";
import type { RandomWeatherEntry } from "../src/interfaces";
import { drawWeather, mergePools, sameWeather } from "../src/randomWeather";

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
