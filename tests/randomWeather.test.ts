import { describe, expect, it } from "vitest";
import type { RandomWeatherEntry } from "../src/interfaces";
import { drawWeather, mergePools, sameWeather } from "../src/randomWeather";

const sun: RandomWeatherEntry = { emoji: "☀️", short: "Sunny", long: "Sunny all day" };
const rain: RandomWeatherEntry = { emoji: "🌧️", short: "Rain", long: "Rain all day" };
const snow: RandomWeatherEntry = { emoji: "🌨️", short: "Snow", long: "Snow all day" };

describe("drawWeather", () => {
	it("returns undefined for an empty pool", () => {
		expect(drawWeather([])).toBeUndefined();
	});

	it("respects the weights", () => {
		const pool = [
			{ ...sun, weight: 1 },
			{ ...rain, weight: 3 },
		];
		// total = 4: [0, 1) -> sun, [1, 4) -> rain
		expect(drawWeather(pool, undefined, false, () => 0.2)?.short).toBe("Sunny");
		expect(drawWeather(pool, undefined, false, () => 0.3)?.short).toBe("Rain");
		expect(drawWeather(pool, undefined, false, () => 0.99)?.short).toBe("Rain");
	});

	it("defaults the weight to 1", () => {
		const pool = [sun, rain];
		expect(drawWeather(pool, undefined, false, () => 0.49)?.short).toBe("Sunny");
		expect(drawWeather(pool, undefined, false, () => 0.5)?.short).toBe("Rain");
	});

	it("excludes the previous value with noRepeat", () => {
		const pool = [sun, rain, snow];
		for (const roll of [0, 0.3, 0.6, 0.99]) {
			expect(drawWeather(pool, sun, true, () => roll)?.short).not.toBe("Sunny");
		}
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
