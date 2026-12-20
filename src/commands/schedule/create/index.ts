import type * as Djs from "discord.js";
import humanId from "human-id";
import { DateTime, IANAZone } from "luxon";
import { computeInitialBlockIndex } from "@/buffer/utils";
import type { EClient } from "@/client";
import { replyError } from "@/commands/components";
import { editableDuration, parseAnchor } from "@/commands/schedule/config";
import { startCreation } from "@/commands/schedule/create/wizard";
import type {
	ConfigValues,
	EventGuildData,
	Schedule,
	ScheduleSettings,
} from "@/interface";
import { DEFAULT_ZONE } from "@/interface/constant";
import { t, tFn } from "@/localization";
import { getSettings } from "@/utils";

/** Starting values of the modal */
const DEFAULT_BLOCK = 86400000;
const DEFAULT_LENGTH = 7200000;
const DEFAULT_START = "21:00";

/** Id of a new schedule, unused in the guild */
export function newScheduleId(g: EventGuildData) {
	let id: string;
	do id = humanId({ separator: "-", capitalize: false });
	while (g.schedules?.[id]);
	return id;
}

export function createSchedule(
	g: EventGuildData,
	args: {
		labels: string[]; // ["A","B"] ou ["A","A","B","B"] etc.
		settings: ScheduleSettings;
		anchorISO?: string; // "YYYY-MM-DD"
		createOngoing?: number; // index of the block already started to create too
		createdBy: string;
		scheduleId?: string; // reserved beforehand
	}
) {
	const { labels, settings, createdBy } = args;
	const { blockMs, start } = settings;
	const anchorISO = args.anchorISO ?? DateTime.now().setZone(start.zone).toISODate()!;

	const scheduleId = args.scheduleId ?? newScheduleId(g);
	const s: Schedule = {
		...settings,
		scheduleId,
		labels,
		anchorISO,
		nextBlockIndex: computeInitialBlockIndex(anchorISO, blockMs, start.zone, start.hhmm),
		createOngoing: args.createOngoing,
		active: true,
		createdBy,
		createdAt: Date.now(),
	};

	g.schedules[scheduleId] = s;

	return { scheduleId, schedule: s };
}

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
