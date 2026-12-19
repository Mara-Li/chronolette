import * as Djs from "discord.js";
import humanizeDuration from "humanize-duration";
import { IANAZone } from "luxon";
import type { EClient } from "@/client";
import { replyError } from "@/commands/components";
import { normalizeLocale, tryParseDuration } from "@/duration";
import { t, tFn } from "@/localization";
import {
	applyConfig,
	buildConfigModal,
	type ConfigChanges,
	configValues,
	HHMM,
} from "./config";
import { getLocation } from "./create";
import { startEdition } from "./create/wizard";
import { panelId } from "./panel";

/** Edit the settings given as options, or open a modal with all of them if there are none */
export async function handleEdit(
	interaction: Djs.ChatInputCommandInteraction,
	client: EClient
) {
	const guild = interaction.guild!;
	const data = client.settings.get(guild.id);
	const { ul, locale } = tFn(interaction.locale, guild, data);
	const { options } = interaction;
	const id = options.getString(t("common.id"), true);
	const schedule = data?.schedules?.[id];
	if (!schedule)
		return replyError(interaction, ul("error.invalidScheduleId", { scheduleId: id }));

	const lenStr = options.getString(t("common.len"));
	const startHHMM = options.getString(t("common.start"));
	const zone = options.getString(t("timezone.name"));
	const blocStr = options.getString(t("bloc.name"));
	const hasLocation =
		options.getString(t("location.string.name")) ||
		options.getChannel(t("location.vocal.name"));

	if (!lenStr && !startHHMM && !zone && !blocStr && !hasLocation)
		return interaction.showModal(
			buildConfigModal(panelId("config", id), configValues(schedule, locale), ul)
		);

	const changes: ConfigChanges = {};
	if (hasLocation) {
		const location = await getLocation(interaction, ul);
		if (!location) return;
		changes.location = location.finalLocation;
		changes.locationType = location.locationType;
	}
	if (lenStr) {
		const lenMs = tryParseDuration(lenStr, locale);
		if (!lenMs) return replyError(interaction, ul("error.invalidLength", { lenStr }));
		changes.lenMs = lenMs;
	}
	if (blocStr) {
		const blockMs = tryParseDuration(blocStr, locale);
		if (!blockMs) return replyError(interaction, ul("error.invalidBlock", { blocStr }));
		changes.blockMs = blockMs;
	}
	if (startHHMM) {
		if (!HHMM.test(startHHMM))
			return replyError(interaction, ul("error.invalidStartTime", { startHHMM }));
		changes.hhmm = startHHMM;
	}
	if (zone) {
		if (!IANAZone.isValidZone(zone))
			return replyError(interaction, ul("error.invalidTimezone", { tz: zone }));
		changes.zone = zone;
	}

	await interaction.deferReply();
	const s = await applyConfig(guild, client, id, changes);
	const language = normalizeLocale(locale);
	return interaction.editReply(
		ul("edit.success", {
			id,
			lenStr: humanizeDuration(s.lenMs, { language }),
			start: s.start.hhmm,
			zone: s.start.zone,
			bloc: humanizeDuration(s.blockMs, { language }),
			location:
				Number(s.locationType) === Djs.GuildScheduledEventEntityType.External
					? s.location
					: `<#${s.location}>`,
		})
	);
}

export async function handleEditBlocks(
	interaction: Djs.ChatInputCommandInteraction,
	client: EClient
) {
	const scheduleId = interaction.options.getString(t("common.id"), true);
	const data = client.settings.get(interaction.guildId!);
	const schedule = data?.schedules?.[scheduleId];
	if (!schedule) {
		const { ul } = tFn(interaction.locale, interaction.guild!, data);
		return replyError(interaction, ul("error.invalidScheduleId", { scheduleId }));
	}
	return startEdition(interaction, client, schedule);
}
