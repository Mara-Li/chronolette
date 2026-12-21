import { CronJob } from "cron";
import * as Djs from "discord.js";
import { WeatherDescribe } from "weather-describe";
import type { EClient } from "@/client";
import { normalizeLocale } from "@/duration";
import { WeatherJobs } from "@/interface";
import { ln } from "@/localization";
import { drawGuildWeather, isRandomMode } from "@/randomWeather";
import { processTemplateChannels } from "./channels";
export function setWeather(guild: Djs.Guild, client: EClient) {
	if (!client.settings.has(guild.id)) return;
	const settings = client.settings.get(guild.id);
	const weather = settings?.templates.weather;
	if (!weather) return;
	// stop any existing job first: the cron may have been removed
	if (WeatherJobs.has(guild.id)) {
		const existingJob = WeatherJobs.get(guild.id);
		existingJob?.stop();
		WeatherJobs.delete(guild.id);
	}

	const cron = weather.cron;
	if (!cron || weather.stopped) return;

	const stableZone = settings.settings?.zone || "utc";

	const job = CronJob.from({
		cronTime: cron,
		onTick: async () => {
			const liveSettings = client.settings.get(guild.id);
			// Here we could call a function to update the weather
			const liveCounter = liveSettings?.templates.weather;
			if (!liveCounter) return;
			if (isRandomMode(liveCounter)) {
				const drawn = drawGuildWeather(
					client,
					guild,
					liveCounter,
					ln(liveSettings?.settings?.language ?? Djs.Locale.EnglishUS)
				);
				if (drawn) client.settings.set(guild.id, drawn, "templates.weather.currentValue");
				// Empty list: the weather drawn before must not stay displayed
				else if (liveCounter.currentValue)
					client.settings.delete(guild.id, "templates.weather.currentValue");
				else return;
				await processTemplateChannels(
					guild,
					client,
					liveSettings?.renameChannels,
					liveSettings?.textChannels,
					"weather"
				);
				return;
			}
			let locale = liveSettings?.settings?.language || "en-US";
			locale = normalizeLocale(locale);
			if (locale !== "en" && locale !== "fr") locale = "en";

			const wyd = new WeatherDescribe({
				lang: locale as "fr" | "en",
				timezone: stableZone,
			});
			try {
				const weatherInfo = await wyd.byCity(liveCounter.location);
				if (!weatherInfo) return;
				// The job may have been removed or paused during the lookup: its value would
				// bring back the cache that was cleared
				const current = client.settings.get(guild.id)?.templates.weather;
				if (WeatherJobs.get(guild.id) !== job || !current?.cron || current.stopped)
					return;
				if (current.location !== liveCounter.location || isRandomMode(current)) return;
				liveCounter.currentValue = {
					emoji: weatherInfo.emoji,
					long: weatherInfo.text.long,
					short: weatherInfo.text.short,
				};
				client.settings.set(
					guild.id,
					liveCounter.currentValue,
					"templates.weather.currentValue"
				);
				await processTemplateChannels(
					guild,
					client,
					liveSettings?.renameChannels,
					liveSettings?.textChannels,
					"weather"
				);
			} catch (e) {
				return;
			}
		},
		start: true,
		timeZone: stableZone, // <- timezone used by the CronJob itself
	});
	WeatherJobs.set(guild.id, job);
}
