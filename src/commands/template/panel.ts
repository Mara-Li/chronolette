import * as Djs from "discord.js";
import humanizeDuration from "humanize-duration";
import type { TFunction } from "i18next";
import { DateTime } from "luxon";
import type { EClient } from "@/client";
import {
	button,
	canManage,
	panelMessage,
	replyError,
	separator,
	text,
} from "@/commands/components";
import { normalizeLocale } from "@/duration";
import type {
	EventGuildData,
	PanelInteraction,
	TranslationKey,
	Variable,
} from "@/interface";
import { COLORS, VARIABLES_PREFIX } from "@/interface/constant";
import { tFn } from "@/localization";
import { getSettings } from "@/utils";
import { formatCount } from "./count";
import { setVariablePaused } from "./pause";

type Field = [name: string, value: string | number | undefined];

/** Panel with the configuration, the value and the state of each variable */
export function buildVariablesPanel(
	{ templates }: EventGuildData,
	ul: TFunction,
	locale: string
) {
	const { date, count, weather } = templates;
	const language = normalizeLocale(locale);
	const code = (value?: string | number) =>
		value === undefined || value === "" ? ul("common.not_set") : `\`${value}\``;
	const formatDate = (iso?: string) => {
		const dt = DateTime.fromISO(iso ?? "", { zone: date.timezone });
		return dt.isValid ? dt.toFormat(date.format) : undefined;
	};
	const name = (key: TranslationKey) => ul(key).toTitle().replace(/_/g, " ");

	const section = (
		variable: Variable,
		title: string,
		config: { cron?: string; stopped?: boolean; computeAtStart: boolean },
		value: string | undefined,
		fields: Field[]
	) => {
		// Without cron there is nothing to pause: the variable is computed when needed
		const status = !config.cron
			? `⚪ ${ul("template.panel.noCron")}`
			: config.stopped
				? `⏸️ ${ul("list.paused")}`
				: `🟢 ${ul("list.active")}`;
		const lines = [
			...fields.map(([field, v]) => `**${field}** : ${code(v)}`),
			`**${name("common.cron")}** : ${code(config.cron)}`,
			`**${name("template.compute.name")}** : ${config.computeAtStart ? "✅" : "❌"}`,
		];
		return new Djs.SectionBuilder()
			.addTextDisplayComponents(
				text(`### ${title}\n-# ${status}`),
				text(ul("template.currentValue", { ex: code(value) })),
				text(lines.join("\n"))
			)
			.setButtonAccessory(
				button(
					`${VARIABLES_PREFIX}:${config.stopped ? "resume" : "pause"}:${variable}`,
					ul(config.stopped ? "list.resume" : "list.pause")
				)
					.setEmoji(config.stopped ? "▶️" : "⏸️")
					.setDisabled(!config.cron)
			);
	};

	return [
		new Djs.ContainerBuilder()
			.setAccentColor(COLORS.info)
			.addTextDisplayComponents(text(`## ${ul("template.panel.title")}`))
			.addSectionComponents(
				section("date", name("common.date"), date, formatDate(date.currentValue), [
					[name("common.format"), date.format],
					[name("anchor.name"), formatDate(date.start)],
					[name("timezone.name"), date.timezone],
					[name("common.step"), humanizeDuration(date.step, { language })],
				])
			)
			.addSeparatorComponents(separator())
			.addSectionComponents(
				section("count", name("count.name"), count, formatCount(count), [
					[name("count.start"), count.start],
					[name("common.step"), count.step],
					[name("template.decimal.name"), count.decimal],
				])
			)
			.addSeparatorComponents(separator())
			.addSectionComponents(
				section(
					"weather",
					name("weather.name"),
					weather,
					weather.currentValue?.short,
					weather.mode === "random"
						? [
								[ul("template.weather.mode.title"), ul("template.weather.mode.random")],
								[
									ul("randomWeather.panel.list"),
									weather.pool?.length
										? ul("randomWeather.panel.custom", { count: weather.pool.length })
										: ul("randomWeather.panel.preset"),
								],
							]
						: [[ul("weather.display.location"), weather.location]]
				)
			),
	];
}

/** Display the panel, as an answer to a command */
export function displayVariables(
	interaction: Djs.ChatInputCommandInteraction,
	client: EClient
) {
	const data = getSettings(client, interaction.guild!, interaction.locale);
	const { ul, locale } = tFn(interaction.locale, interaction.guild!, data);
	return interaction.reply(panelMessage(buildVariablesPanel(data, ul, locale)));
}

export async function handleVariables(interaction: PanelInteraction, client: EClient) {
	if (!interaction.isButton()) return;
	const guild = interaction.guild!;
	const data = getSettings(client, guild, interaction.locale);
	const { ul, locale } = tFn(interaction.locale, guild, data);
	if (!(await canManage(interaction, ul))) return;

	const [, action, variable] = interaction.customId.split(":") as [
		string,
		"pause" | "resume",
		Variable,
	];
	// The cron may have been removed since the panel was sent
	if (!data.templates[variable].cron)
		return replyError(
			interaction,
			ul("template.weather.not_set", { variable: ul("weather.name") })
		);
	setVariablePaused(client, guild, variable, action === "pause", interaction.user.id);
	const updated = client.settings.get(guild.id)!;
	await interaction.update(panelMessage(buildVariablesPanel(updated, ul, locale)));
}
