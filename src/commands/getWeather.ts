import "../discord_ext.js";
import * as Djs from "discord.js";
import { WeatherDescribe } from "weather-describe";
import { replaceCity } from "@/buffer/templates";
import type { EClient } from "@/client";
import { normalizeLocale } from "@/duration";
import { t, tFn } from "@/localization";
import { getSettings } from "@/utils";

export const getWeather = {
	data: new Djs.SlashCommandBuilder()
		.setNames("weather.name")
		.setIntegrationTypes(Djs.ApplicationIntegrationType.GuildInstall)
		.setDescriptions("weather.description")
		.setContexts(Djs.InteractionContextType.Guild)
		.addStringOption((opt) =>
			opt
				.setNames("weather.location")
				.setDescriptions("description.location")
				.setMaxLength(100)
		)
		.addStringOption((opt) =>
			opt.setNames("timezone.name").setDescriptions("timezone.description")
		)
		.addStringOption((opt) =>
			opt
				.setNames("template.weather.replaceName.name")
				.setDescriptions("template.weather.replaceName.description")
				.setMaxLength(100)
		),
	async execute(interaction: Djs.ChatInputCommandInteraction, client: EClient) {
		const settings = client.settings.get(interaction.guild!.id);
		const location =
			interaction.options.getString(t("weather.location")) ??
			settings?.templates?.weather.location;
		const timezone =
			interaction.options.getString(t("timezone.name")) ?? settings?.settings?.zone;
		const replaceName = interaction.options.getString(
			t("template.weather.replaceName.name"),
			false
		);
		const { ul, locale } = tFn(
			interaction.locale,
			interaction.guild!,
			getSettings(client, interaction.guild!, interaction.locale)
		);
		let localeSettings = normalizeLocale(locale);
		if (localeSettings !== "en" && localeSettings !== "fr") localeSettings = "en";

		const wyd = new WeatherDescribe({
			lang: localeSettings as "fr" | "en",
			timezone,
		});
		try {
			if (!location) throw new Error("weather.locationNotFound");
			const weatherInfo = await wyd.byCity(location);
			if (!weatherInfo) throw new Error("weather.locationNotFound");
			let content = weatherInfo.text.long;
			if (replaceName) content = replaceCity(content, location, replaceName);

			return interaction.reply({
				content,
			});
		} catch (e) {
			return interaction.reply({
				content: ul("weather.locationNotFound", {
					location: location?.toTitle(),
				}),
				flags: Djs.MessageFlags.Ephemeral,
			});
		}
	},
};
