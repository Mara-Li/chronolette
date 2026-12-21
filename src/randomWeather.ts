import type * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { nodeCrypto, Random } from "random-js";
import type { EClient } from "@/client";
import {
	RANDOM_WEATHER_PRESET,
	type RandomWeatherEntry,
	type WeatherT,
	type WeatherValue,
} from "@/interface";
import { allLn } from "@/localization";

const random = new Random(nodeCrypto);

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

/** The prefab list in every language of the bot, to recognize a saved prefab entry */
let presetTranslations: RandomWeatherEntry[][] | undefined;

/**
 * A prefab entry saved in another language (drawn or copied before the language changed) is
 * given back in the language of `ul`. Any other value is returned as is.
 */
export function localizePreset<T extends WeatherValue>(value: T, ul: TFunction): T {
	presetTranslations ??= allLn().map((l) => presetPool(l));
	const index = RANDOM_WEATHER_PRESET.findIndex((_, i) =>
		presetTranslations!.some((pool) => sameWeather(pool[i], value))
	);
	if (index === -1) return value;
	const { emoji, short, long } = presetPool(ul)[index]!;
	return { ...value, emoji, short, long };
}

/**
 * The list actually used for the draw: the custom pool, or the preset when there is none.
 * An empty custom pool (the list was cleared) draws nothing.
 */
export function activePool(weather: WeatherT | undefined, ul: TFunction) {
	return weather?.pool?.map((entry) => localizePreset(entry, ul)) ?? presetPool(ul);
}

export function isRandomMode(weather?: WeatherT) {
	return weather?.mode === "random";
}

export function sameWeather(a?: WeatherValue, b?: WeatherValue) {
	if (!a || !b) return false;
	return a.emoji === b.emoji && a.short === b.short && a.long === b.long;
}

/**
 * Weighted random draw: each entry is repeated `weight` times (whole number) in the sampled population.
 * @param previous last drawn value, excluded when `noRepeat` is true and another entry exists
 * @param rng random generator, injectable for tests
 */
export function drawWeather(
	pool: RandomWeatherEntry[],
	previous?: WeatherValue,
	noRepeat = false,
	rng: Random = random
): WeatherValue | undefined {
	let candidates = pool.filter((entry) => weightOf(entry) > 0);
	if (noRepeat && previous && candidates.length > 1) {
		const filtered = candidates.filter((entry) => !sameWeather(entry, previous));
		if (filtered.length > 0) candidates = filtered;
	}
	if (candidates.length === 0) return undefined;
	const population = candidates.flatMap((entry) =>
		Array.from({ length: weightOf(entry) }, () => entry)
	);
	const [drawn] = rng.sample(population, 1);
	return drawn && toValue(drawn);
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
	const previous = weather.currentValue ?? weather.lastDraw;
	const drawn = drawWeather(
		activePool(weather, ul),
		previous && localizePreset(previous, ul),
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
