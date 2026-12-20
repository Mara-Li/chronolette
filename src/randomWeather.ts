import type * as Djs from "discord.js";
import type { TFunction } from "i18next";
import type { EClient } from "./client";
import type { RandomWeatherEntry, WeatherT, WeatherValue } from "./interfaces";
import { RANDOM_WEATHER_PRESET } from "./interfaces/constant";

/**
 * The prefab list, translated with the given translation function.
 */
export function presetPool(ul: TFunction): RandomWeatherEntry[] {
	return RANDOM_WEATHER_PRESET.map(({ key, emoji, weight }) => ({
		emoji,
		// biome-ignore lint/suspicious/noExplicitAny: dynamic i18n keys
		short: ul(`randomWeather.preset.${key}.short` as any),
		// biome-ignore lint/suspicious/noExplicitAny: dynamic i18n keys
		long: ul(`randomWeather.preset.${key}.long` as any),
		weight,
	}));
}

/**
 * The list actually used for the draw: the custom pool, or the preset when it is empty.
 */
export function activePool(weather: WeatherT | undefined, ul: TFunction) {
	if (weather?.pool && weather.pool.length > 0) return weather.pool;
	return presetPool(ul);
}

export function isRandomMode(weather?: WeatherT) {
	return weather?.mode === "random";
}

export function sameWeather(a?: WeatherValue, b?: WeatherValue) {
	if (!a || !b) return false;
	return a.emoji === b.emoji && a.short === b.short && a.long === b.long;
}

/**
 * Weighted random draw.
 * @param previous last drawn value, excluded when `noRepeat` is true and another entry exists
 * @param rng random generator in [0, 1), injectable for tests
 */
export function drawWeather(
	pool: RandomWeatherEntry[],
	previous?: WeatherValue,
	noRepeat = false,
	rng: () => number = Math.random
): WeatherValue | undefined {
	let candidates = pool.filter((entry) => weightOf(entry) > 0);
	if (noRepeat && previous && candidates.length > 1) {
		const filtered = candidates.filter((entry) => !sameWeather(entry, previous));
		if (filtered.length > 0) candidates = filtered;
	}
	if (candidates.length === 0) return undefined;
	const total = candidates.reduce((sum, entry) => sum + weightOf(entry), 0);
	let roll = rng() * total;
	for (const entry of candidates) {
		roll -= weightOf(entry);
		if (roll < 0) return toValue(entry);
	}
	// floating point safety net
	return toValue(candidates[candidates.length - 1]!);
}

/**
 * Draw a random weather for the guild and remember it for the `noRepeat` option.
 */
export function drawGuildWeather(
	client: EClient,
	guild: Djs.Guild,
	weather: WeatherT,
	ul: TFunction
): WeatherValue | undefined {
	const drawn = drawWeather(
		activePool(weather, ul),
		weather.currentValue ?? weather.lastDraw,
		weather.noRepeat
	);
	if (drawn) client.settings.set(guild.id, drawn, "templates.weather.lastDraw");
	return drawn;
}

/**
 * Add entries to a pool, skipping duplicates and stopping at `max`.
 * @returns the merged pool and the number of entries that were skipped because of the limit
 */
export function mergePools(
	pool: RandomWeatherEntry[],
	toAdd: RandomWeatherEntry[],
	max: number
): { pool: RandomWeatherEntry[]; added: number; overflow: number } {
	const result = [...pool];
	let added = 0;
	let overflow = 0;
	for (const entry of toAdd) {
		if (result.some((existing) => sameWeather(existing, entry))) continue;
		if (result.length >= max) {
			overflow++;
			continue;
		}
		result.push(entry);
		added++;
	}
	return { pool: result, added, overflow };
}

function weightOf(entry: RandomWeatherEntry) {
	return entry.weight ?? 1;
}

function toValue(entry: RandomWeatherEntry): WeatherValue {
	return { emoji: entry.emoji, short: entry.short, long: entry.long };
}
