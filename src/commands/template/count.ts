import { isValidCron } from "cron-validator";
import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import type { EClient } from "@/client";
import { setCount } from "@/cron";
import type { CountT, EventGuildData } from "@/interface";
import { MAX_DECIMALS, TEMPLATES } from "@/interface/constant";
import { t } from "@/localization";
import { logVariable } from "@/logs";
import { decimals, defaultTemplate, getSettings } from "@/utils";
import { displayVariables } from "./panel";

function getOptions(
	interaction: Djs.ChatInputCommandInteraction,
	setDefault?: boolean,
	oldData?: CountT
) {
	const defaultTemplateData = setDefault ? defaultTemplate().count : null;
	const start =
		interaction.options.getNumber(t("count.start")) ??
		oldData?.start ??
		defaultTemplateData?.start;
	const step =
		interaction.options.getNumber(t("common.step")) ??
		oldData?.step ??
		defaultTemplateData?.step;
	const cron =
		interaction.options.getString(t("common.cron")) ??
		oldData?.cron ??
		defaultTemplateData?.cron;
	const decimal =
		interaction.options.getInteger(t("template.decimal.name")) ??
		oldData?.decimal ??
		defaultTemplateData?.decimal;
	const compute =
		interaction.options.getBoolean(t("template.compute.name")) ??
		oldData?.computeAtStart ??
		defaultTemplateData?.computeAtStart;
	return { start, step, cron, decimal, compute };
}

function set(
	client: EClient,
	interaction: Djs.ChatInputCommandInteraction,
	settings: EventGuildData,
	ul: TFunction
) {
	if (!interaction.guild) return;
	const temp = defaultTemplate();

	const template = settings?.templates ?? temp;
	const before = { ...template.count };

	const { start, step, cron, decimal, compute } = getOptions(
		interaction,
		true,
		template.count
	);
	template.count.start = start ?? template.count.start;
	template.count.step = step ?? template.count.step;
	template.count.cron = cron ?? template.count.cron;
	template.count.computeAtStart = compute ?? template.count.computeAtStart;
	if (decimal != null && (decimal < 0 || decimal > MAX_DECIMALS))
		return interaction.reply({
			content: ul("error.invalidDecimal", { max: MAX_DECIMALS }),
			flags: Djs.MessageFlags.Ephemeral,
		});
	template.count.decimal = decimal ?? template.count.decimal;

	// A new start restarts the counter from it
	if (interaction.options.getNumber(t("count.start")) !== null)
		template.count.currentValue = template.count.start;

	if (!isValidCron(template.count.cron)) return interaction.reply(ul("error.cron"));

	client.settings.set(interaction.guild.id, settings!);
	void logVariable(
		client,
		interaction.guild,
		interaction.user.id,
		"count",
		before,
		template.count
	);
	setCount(interaction.guild, client);
	return interaction.reply(ul("common.success"));
}

export function count(
	client: EClient,
	interaction: Djs.ChatInputCommandInteraction,
	ul: TFunction,
	settings: EventGuildData
) {
	if (!interaction.guild) return;
	const { start, step, cron, decimal, compute } = getOptions(interaction);
	if (!cron && start == null && step == null && decimal == null && compute == null)
		return displayVariables(interaction, client);

	return set(client, interaction, settings, ul);
}

/** Current value of the counter, with its number of decimals */
export function formatCount(count: CountT) {
	const value = count.currentValue ?? count.start ?? 0;
	const digits = decimals(count);
	const factor = 10 ** digits;
	return (Math.round(value * factor) / factor).toFixed(digits);
}

export function processTemplate(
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
