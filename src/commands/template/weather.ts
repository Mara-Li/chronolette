import { isValidCron } from "cron-validator";
import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { WeatherDescribe } from "weather-describe";
import type { EClient } from "@/client";
import { setWeather } from "@/cron";
import { normalizeLocale } from "@/duration";
import type { WeatherMode, WeatherT } from "@/interface";
import { t } from "@/localization";
import { logVariable, variableReply } from "@/logs";
import { defaultTemplate } from "@/utils";
import { displayVariables } from "./panel";

async function set(
	client: EClient,
	interaction: Djs.ChatInputCommandInteraction,
	ul: TFunction,
	locale: string
) {
	if (!interaction.guild) return;
	const options = interaction.options as Djs.CommandInteractionOptionResolver;
	const location = options.getString(t("weather.location"));
	const computeAtStart = options.getBoolean(t("template.compute.name"));
	const cron = options.getString(t("common.cron"));
	const mode = options.getString(t("template.weather.mode.name")) as WeatherMode | null;
	const replaceName = options.getString(t("template.weather.replaceName.name"), false);
	const oldSettings = client.settings.get(interaction.guild.id)?.templates?.weather;
	const temp = defaultTemplate();

	const weather: WeatherT = {
		...oldSettings,
		location: location || oldSettings?.location || temp.weather.location,
		computeAtStart:
			computeAtStart ?? oldSettings?.computeAtStart ?? temp.weather.computeAtStart,
		cron: oldSettings?.cron || temp.weather.cron,
		mode: mode ?? oldSettings?.mode ?? "real",
		replaceName: replaceName ?? undefined,
	};

	// The saved value is the one of the previous city
	if (weather.location !== oldSettings?.location) weather.currentValue = undefined;

	if (cron && cron !== "/") {
		if (isValidCron(cron)) weather.cron = cron;
		else {
			return interaction.reply({
				content: ul("error.invalid_cron"),
				flags: Djs.MessageFlags.Ephemeral,
			});
		}
	} else if (cron === "/") {
		weather.cron = undefined;
		weather.currentValue = undefined;
	}

	//verify if the city exists (not needed for the random mode)
	try {
		let found = true;
		if (weather.mode !== "random") {
			const wyd = new WeatherDescribe({
				lang: normalizeLocale(locale) as "fr" | "en",
				timezone: client.settings.get(interaction.guild.id)?.settings?.zone,
			});
			found = !!(await wyd.byCity(weather.location))?.current;
		}
		// An unknown city is never saved
		if (!found) throw new Error(`City not found: ${weather.location}`);
		// Read again after the lookup: what the command doesn't set keeps its current value, as
		// another manager may have changed it meanwhile, like removing the cron or pausing it
		const live = client.settings.get(interaction.guild.id)?.templates?.weather;
		const saved: WeatherT = {
			...live,
			location: location || live?.location || weather.location,
			computeAtStart: computeAtStart ?? live?.computeAtStart ?? weather.computeAtStart,
			cron: cron ? weather.cron : live?.cron,
			mode: mode ?? live?.mode ?? weather.mode,
			replaceName: replaceName ?? live?.replaceName ?? weather.replaceName,
		};
		const modeChanged = (saved.mode ?? "real") !== (live?.mode ?? "real");
		// The cached value is only kept for the city it was computed for, and for its mode
		if (cron === "/" || saved.location !== live?.location || modeChanged)
			delete saved.currentValue;
		if (modeChanged) delete saved.lastDraw;
		client.settings.set(interaction.guild.id, saved, "templates.weather");
		void logVariable(
			client,
			interaction.guild,
			interaction.user.id,
			"weather",
			live,
			saved
		);
		if (cron) setWeather(interaction.guild, client);
		return interaction.reply(
			variableReply(ul, live, saved) ??
				ul("template.weather.success", {
					saved,
					compute: saved.computeAtStart ? "✓" : "✕",
					cron: saved.cron ? saved.cron : "✕",
					replaceName: saved.replaceName || "✕",
				})
		);
	} catch (e) {
		console.error(e);
		// The success reply itself may have failed: never answer twice
		if (interaction.replied || interaction.deferred) return;
		return interaction.reply({
			content: ul("weather.locationNotFound", {
				location,
			}),
			flags: Djs.MessageFlags.Ephemeral,
		});
	}
}

export function weather(
	client: EClient,
	interaction: Djs.ChatInputCommandInteraction,
	ul: TFunction,
	locale: string
) {
	if (!interaction.guild) return;
	const options = interaction.options;
	const location = options.getString(t("weather.location"));
	const computeAtStart = options.getBoolean(t("template.compute.name"));
	const cron = options.getString(t("common.cron"));
	const mode = options.getString(t("template.weather.mode.name"));
	const replaceName = options.getString(t("template.weather.replaceName.name"));
	if (!location && computeAtStart == null && !cron && !mode && !replaceName)
		return displayVariables(interaction, client);

	return set(client, interaction, ul, locale);
}
