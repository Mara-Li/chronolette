import { isValidCron } from "cron-validator";
import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { DateTime } from "luxon";
import type { EClient } from "@/client";
import { setDate } from "@/cron";
import { parseDurationLocalized } from "@/duration";
import type { DateT, EventGuildData } from "@/interface";
import { TEMPLATES } from "@/interface/constant";
import { t } from "@/localization";
import { logVariable } from "@/logs";
import { defaultTemplate } from "@/utils";
import { displayVariables } from "./panel";

function convertStep(step: string | null | number, locale: Djs.Locale) {
	if (typeof step === "number") return step;
	if (typeof step === "string") {
		//try to convert to number
		return parseDurationLocalized(step, locale);
	}
	return null;
}

function getOptions(
	interaction: Djs.ChatInputCommandInteraction,
	locale: Djs.Locale,
	setDefault?: boolean,
	oldData?: DateT
) {
	const defaultDate = setDefault ? defaultTemplate().date : null;
	const fallBack = oldData || defaultDate;

	const options = interaction.options;
	const format = options.getString(t("common.format")) || fallBack?.format;
	const timezone = options.getString(t("timezone.name")) || fallBack?.timezone;
	const cron = options.getString(t("common.cron")) || fallBack?.cron;
	const start = options.getString(t("anchor.name")) || fallBack?.start;
	const step = convertStep(options.getString(t("common.step")), locale) || fallBack?.step;
	const compute =
		interaction.options.getBoolean(t("template.compute.name")) ??
		fallBack?.computeAtStart;
	return { format, timezone, cron, start, step, compute };
}

export function set(
	client: EClient,
	interaction: Djs.ChatInputCommandInteraction,
	settings: EventGuildData,
	ul: TFunction
) {
	if (!interaction.guild) return;
	const locale =
		settings?.settings?.language ?? interaction.locale ?? interaction.guildLocale;
	const { format, timezone, cron, start, step, compute } = getOptions(
		interaction,
		locale,
		true,
		settings.templates.date
	);
	if (cron && !isValidCron(cron)) return interaction.reply(ul("error.cron"));

	const haveSetStart = interaction.options.getString(t("anchor.name"));
	// Without this option, the start is the saved one, which is already in ISO
	const formattedStart = haveSetStart
		? DateTime.fromFormat(haveSetStart, format as string, {
				zone: timezone as string,
			}).toISO()
		: start;
	if (!formattedStart)
		return interaction.reply({
			content: ul("error.invalidAnchorDate", { anchorISO: haveSetStart, format }),
			flags: Djs.MessageFlags.Ephemeral,
		});
	//convert the duration to number
	const date: Partial<DateT> = {
		...settings.templates.date,
		format,
		timezone,
		cron,
		start: formattedStart,
		step,
		computeAtStart: compute,
	};

	if (haveSetStart) date.currentValue = formattedStart;

	client.settings.set(interaction.guild.id, date, "templates.date");
	void logVariable(
		client,
		interaction.guild,
		interaction.user.id,
		"date",
		settings.templates.date,
		date
	);

	setDate(interaction.guild, client);
	return interaction.reply(
		ul("date.set.success", {
			ex: DateTime.now()
				.setZone(timezone)
				.toFormat(format as string),
		})
	);
}

export function date(
	client: EClient,
	interaction: Djs.ChatInputCommandInteraction,
	ul: TFunction,
	settings: EventGuildData
) {
	if (!interaction.guild) return;
	const locale =
		settings?.settings?.language ?? interaction.locale ?? interaction.guildLocale;
	const { format, timezone, cron, start, step, compute } = getOptions(
		interaction,
		locale,
		false
	);
	if (!format && !timezone && !cron && !start && step == null && compute == null)
		return displayVariables(interaction, client);

	return set(client, interaction, settings, ul);
}

export function processTemplate(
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
