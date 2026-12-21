import type * as Djs from "discord.js";
import { IANAZone } from "luxon";
import type { EClient } from "@/client";
import { replyError } from "@/commands/components";
import { editableDuration, parseAnchor } from "@/commands/schedule/config";
import {
	type ConfigValues,
	DEFAULT_BLOCK,
	DEFAULT_LENGTH,
	DEFAULT_START,
	DEFAULT_ZONE,
} from "@/interface";
import { t, tFn } from "@/localization";
import { getSettings } from "@/utils";
import { startCreation } from "./wizard";

/**
 * Every option is optional: they only prefill the settings, which are asked with a modal
 * unless all the needed ones are given.
 */
export async function handleCreate(
	interaction: Djs.ChatInputCommandInteraction,
	client: EClient
) {
	const guild = interaction.guild!;
	const data = getSettings(client, guild, interaction.locale);
	const { ul, locale } = tFn(interaction.locale, guild, data);
	const { options } = interaction;

	const zone =
		options.getString(t("timezone.name")) ?? data.settings?.zone ?? DEFAULT_ZONE;
	if (!IANAZone.isValidZone(zone))
		return replyError(interaction, ul("error.invalidTimezone", { tz: zone }));

	let anchorISO: string | undefined;
	const day = options.getString(t("anchor.name"));
	if (day) {
		const result = parseAnchor(day, zone, ul, locale, data.templates.date.format);
		if ("error" in result) return replyError(interaction, result.error);
		anchorISO = result.anchorISO;
	}

	const block = options.getString(t("bloc.name"));
	const len = options.getString(t("common.len"));
	const hhmm = options.getString(t("common.start"));
	const locationText = options.getString(t("location.string.name"));
	const channel = options.getChannel(t("location.vocal.name"));
	const draft: ConfigValues = {
		block: block ?? editableDuration(DEFAULT_BLOCK, locale),
		len: len ?? editableDuration(DEFAULT_LENGTH, locale),
		start: `${hhmm ?? DEFAULT_START} ${zone}`,
		locationText: locationText ?? "",
		channel: channel ? { id: channel.id, type: channel.type } : undefined,
	};
	const isFilled = !!(block && len && hhmm && (locationText || channel));
	return startCreation(interaction, client, { draft, zone, anchorISO, isFilled });
}
