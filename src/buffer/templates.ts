/** biome-ignore-all lint/suspicious/noExplicitAny: simplification */
import * as Djs from "discord.js";
import { DateTime } from "luxon";
import { WeatherDescribe } from "weather-describe";
import type { EClient } from "@/client";
import {
	type CountT,
	TEMPLATES,
	type TemplateContext,
	type WeatherValue,
} from "@/interface";
import { ln } from "@/localization";
import { drawGuildWeather, isRandomMode, localizePreset } from "@/randomWeather";
import { decimals, getSettings } from "@/utils";

/** Current value of the counter, with its number of decimals */
export function formatCount(count: CountT) {
	const value = count.currentValue ?? count.start ?? 0;
	const digits = decimals(count);
	const factor = 10 ** digits;
	return (Math.round(value * factor) / factor).toFixed(digits);
}

export function processCount(
	client: EClient,
	guild: Djs.Guild,
	text: string,
	start = false,
	templatesRegex = TEMPLATES
) {
	const settings = getSettings(client, guild, Djs.Locale.EnglishUS);
	const template = templatesRegex.count;
	const count = settings.templates.count;
	if (!count || (count.computeAtStart && !start)) return text;
	if (text.match(template)) {
		return text.replaceAll(template, formatCount(count));
	}
	return text;
}

export function processDate(
	client: EClient,
	guild: Djs.Guild,
	text: string,
	start = false,
	templatesRegex = TEMPLATES
) {
	const settings = client.settings.get(guild.id);
	const dateTemplate = settings?.templates.date;
	if (!dateTemplate || (dateTemplate.computeAtStart && !start)) return text;
	const template = templatesRegex.date;
	if (text.match(template)) {
		const dt = DateTime.fromISO(dateTemplate.currentValue, {
			zone: dateTemplate.timezone,
		}).toFormat(dateTemplate.format);
		return text.replace(template, dt);
	}
	return text;
}

/**
 * Replace the city in a weather text, whatever its case: the API capitalizes the name typed by
 * the user. The new name is inserted as is, even with `$&` or `$$`.
 */
export function replaceCity(text: string, location: string, name: string) {
	const escaped = location.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	if (!escaped) return text;
	return text.replace(new RegExp(escaped, "giu"), () => name);
}

export async function processWeather(
	client: EClient,
	guild: Djs.Guild,
	text: string,
	start = false,
	templatesRegex = TEMPLATES,
	context?: TemplateContext
): Promise<string> {
	const weatherTemplate = templatesRegex.weather;
	const weather = client.settings.get(guild.id)?.templates?.weather;
	if (!weather || (weather.computeAtStart && !start)) return text;
	if (
		!text.match(weatherTemplate.emoji) &&
		!text.match(weatherTemplate.short) &&
		!text.match(weatherTemplate.long)
	)
		return text;
	const settings = getSettings(client, guild, Djs.Locale.EnglishUS);
	const lang = settings.settings?.language ?? Djs.Locale.EnglishUS;
	let locale: string = lang as string;
	if (lang === Djs.Locale.EnglishUS || lang === Djs.Locale.EnglishGB) locale = "en";

	let weatherInfoText: WeatherValue | undefined;
	if (weather.currentValue) {
		// A prefab weather drawn before the language changed is given in the current one
		weatherInfoText = isRandomMode(weather)
			? localizePreset(weather.currentValue, ln(lang))
			: weather.currentValue;
	} else if (context?.weather) {
		weatherInfoText = context.weather;
	} else if (isRandomMode(weather)) {
		weatherInfoText = drawGuildWeather(client, guild, weather, ln(lang));
		// With a cron, the first draw is kept until the cron draws again
		if (weather.cron && weatherInfoText)
			client.settings.set(guild.id, weatherInfoText, "templates.weather.currentValue");
	} else {
		const wyd = new WeatherDescribe({
			lang: locale as "fr" | "en",
			timezone: settings.settings?.zone,
		});
		try {
			const weatherInfo = await wyd.byCity(weather.location);
			weatherInfoText = {
				emoji: weatherInfo.emoji,
				long: weatherInfo.text.long,
				short: weatherInfo.text.short,
			};
		} catch (err) {
			// The placeholders are kept: the next update will try again
			console.error(
				`[${guild.id}] Failed to get the weather of ${weather.location}:`,
				err
			);
			return text;
		}
	}
	// The raw weather is shared: renaming it again would give "New New London"
	if (context && weatherInfoText) context.weather = weatherInfoText;
	// Only the real weather names the city: the rest of the text is left as written
	let shown = weatherInfoText;
	const { replaceName, location } = weather;
	if (shown && replaceName && location && !isRandomMode(weather)) {
		const rename = (value: string) => replaceCity(value, location, replaceName);
		shown = { ...shown, long: rename(shown.long), short: rename(shown.short) };
	}
	// Callbacks: a custom weather text is inserted as is, even with `$&` or `$$`
	text = text.replace(weatherTemplate.emoji, () => shown?.emoji ?? "");
	text = text.replace(weatherTemplate.short, () => shown?.short ?? "");
	text = text.replace(weatherTemplate.long, () => shown?.long ?? "");

	return text;
}

export async function processTemplate(
	text: string,
	client: EClient,
	guild: Djs.Guild,
	start = false,
	templatesRegex = TEMPLATES,
	context?: TemplateContext
): Promise<string> {
	function getAllValues(obj: Record<string, any>): any[] {
		return Object.values(obj).flatMap((v) =>
			typeof v === "object" && !(v instanceof RegExp) ? getAllValues(v) : [v]
		);
	}

	const templates: RegExp[] = getAllValues(templatesRegex);
	let result = text;
	for (const tpl of templates) {
		switch (tpl) {
			case templatesRegex.date:
				result = processDate(client, guild, result, start, templatesRegex);
				continue;

			case templatesRegex.count:
				result = processCount(client, guild, result, start, templatesRegex);
				continue;

			case templatesRegex.weather.emoji:
			case templatesRegex.weather.short:
			case templatesRegex.weather.long:
				result = await processWeather(
					client,
					guild,
					result,
					start,
					templatesRegex,
					context
				);
		}
	}

	return result;
}
