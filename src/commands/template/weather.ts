import { isValidCron } from "cron-validator";
import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { WeatherDescribe } from "weather-describe";
import type { EClient } from "@/client";
import { setWeather } from "@/cron";
import { normalizeLocale } from "@/duration";
import type { WeatherT } from "@/interface";
import { TEMPLATES } from "@/interface/constant";
import { t } from "@/localization";
import { logVariable } from "@/logs";
import { defaultTemplate, getSettings } from "@/utils";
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
	const oldSettings = client.settings.get(interaction.guild.id)?.templates?.weather;
	const temp = defaultTemplate();

	const weather: WeatherT = {
		...oldSettings,
		location: location || oldSettings?.location || temp.weather.location,
		computeAtStart:
			computeAtStart ?? oldSettings?.computeAtStart ?? temp.weather.computeAtStart,
		cron: oldSettings?.cron || temp.weather.cron,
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

	//verify if the city exists
	try {
		const wyd = new WeatherDescribe({
			lang: normalizeLocale(locale) as "fr" | "en",
			timezone: client.settings.get(interaction.guild.id)?.settings?.zone,
		});
		const weatherText = await wyd.byCity(weather.location);
		// Read again after the lookup: what the command doesn't set keeps its current value, as
		// another manager may have changed it meanwhile, like removing the cron or pausing it
		const live = client.settings.get(interaction.guild.id)?.templates?.weather;
		const saved: WeatherT = {
			...live,
			location: location || live?.location || weather.location,
			computeAtStart: computeAtStart ?? live?.computeAtStart ?? weather.computeAtStart,
			cron: cron ? weather.cron : live?.cron,
		};
		// The cached value is only kept for the city it was computed for
		if (cron === "/" || saved.location !== live?.location) delete saved.currentValue;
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
		if (weatherText.current) return interaction.reply(ul("common.success"));
		return interaction.reply({
			content: ul("weather.locationNotFound", {
				location,
			}),
			flags: Djs.MessageFlags.Ephemeral,
		});
	} catch (e) {
		console.error(e);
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
	if (!location && computeAtStart == null && !cron)
		return displayVariables(interaction, client);

	return set(client, interaction, ul, locale);
}

export async function processTemplate(
	client: EClient,
	guild: Djs.Guild,
	text: string,
	start = false,
	templatesRegex = TEMPLATES
): Promise<string> {
	const weatherTemplate = templatesRegex.weather;
	const weather = client.settings.get(guild.id)?.templates?.weather;
	if (!weather || (weather.computeAtStart && !start)) return text;
	const settings = getSettings(client, guild, Djs.Locale.EnglishUS);
	const lang = settings.settings?.language ?? Djs.Locale.EnglishUS;
	let locale: string = lang as string;
	if (lang === Djs.Locale.EnglishUS || lang === Djs.Locale.EnglishGB) locale = "en";

	let weatherInfoText: WeatherT["currentValue"] | undefined;
	if (weather.currentValue) {
		weatherInfoText = weather.currentValue;
	} else {
		const wyd = new WeatherDescribe({
			lang: locale as "fr" | "en",
			timezone: settings.settings?.zone,
		});
		const weatherInfo = await wyd.byCity(weather.location);
		weatherInfoText = {
			emoji: weatherInfo.emoji,
			long: weatherInfo.text.long,
			short: weatherInfo.text.short,
		};
	}
	if (text.match(weatherTemplate.emoji)) {
		text = text.replace(
			weatherTemplate.emoji,
			weatherInfoText ? weatherInfoText.emoji : ""
		);
	}
	if (text.match(weatherTemplate.short)) {
		text = text.replace(
			weatherTemplate.short,
			weatherInfoText ? weatherInfoText.short : ""
		);
	}
	if (text.match(weatherTemplate.long))
		text = text.replace(
			weatherTemplate.long,
			weatherInfoText ? weatherInfoText.long : ""
		);

	return text;
}
