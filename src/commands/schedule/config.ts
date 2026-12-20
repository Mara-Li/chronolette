import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { DateTime, IANAZone } from "luxon";
import { labelCover } from "@/banners";
import { ensureBufferForGuild } from "@/buffer";
import type { EClient } from "@/client";
import { normalizeLocale, tryParseDuration } from "@/duration";
import type {
	ConfigValues,
	EventKey,
	EventRow,
	Schedule,
	ScheduleSettings,
} from "@/interface";
import { downloadBanners, logSchedule, saveStoredBanners } from "@/logs";
import { fingerprint, ownEntry, updateGuild, withGuildLock } from "@/utils";
import { deleteFutureEvents, futureEvents } from "./events";

export type ConfigChanges = Partial<
	Pick<Schedule, "blockMs" | "lenMs" | "location" | "locationType">
> & { hhmm?: string; zone?: string };

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Shortest interval between two blocks: the blocks are looked for one by one */
export const MIN_BLOCK_MS = 60 * 1000;

/**
 * Duration as symbols ("2d 12h"), which `tryParseDuration` reads back in every language.
 * The full words can't be used: some plurals, like the German ones, are not recognized.
 */
export function editableDuration(ms: number, locale: string) {
	const units: [string, number][] = [
		[normalizeLocale(locale) === "fr" ? "j" : "d", 86400000],
		["h", 3600000],
		["m", 60000],
		["s", 1000],
	];
	const parts: string[] = [];
	let rest = ms;
	for (const [symbol, size] of units) {
		const value = Math.floor(rest / size);
		if (value) parts.push(`${value}${symbol}`);
		rest -= value * size;
	}
	return parts.join(" ") || `${ms}ms`;
}

const isExternal = (s: ScheduleSettings) =>
	Number(s.locationType) === Djs.GuildScheduledEventEntityType.External;

/** Content of the modal for existing settings */
export function configValues(s: ScheduleSettings, locale: string): ConfigValues {
	const external = isExternal(s);
	const type =
		Number(s.locationType) === Djs.GuildScheduledEventEntityType.StageInstance
			? Djs.ChannelType.GuildStageVoice
			: Djs.ChannelType.GuildVoice;
	return {
		block: editableDuration(s.blockMs, locale),
		len: editableDuration(s.lenMs, locale),
		start: `${s.start.hhmm} ${s.start.zone}`,
		locationText: external ? s.location : "",
		channel: external ? undefined : { id: s.location, type },
	};
}

/** Read the modal built by `buildConfigModal` */
export function readConfigModal({ fields }: Djs.ModalSubmitInteraction): ConfigValues {
	const channel = fields.getSelectedChannels("channel")?.first();
	return {
		block: fields.getTextInputValue("block"),
		len: fields.getTextInputValue("len"),
		start: fields.getTextInputValue("start"),
		locationText: fields.getTextInputValue("locationText"),
		channel: channel ? { id: channel.id, type: channel.type } : undefined,
	};
}

/** Modal with the settings of a schedule. Limited to 5 fields, so the zone follows the hour. */
export function buildConfigModal(customId: string, values: ConfigValues, ul: TFunction) {
	const input = (id: string, value: string, required = true) => {
		const builder = new Djs.TextInputBuilder()
			.setCustomId(id)
			.setStyle(Djs.TextInputStyle.Short)
			.setMaxLength(100)
			.setRequired(required);
		return value ? builder.setValue(value.slice(0, 100)) : builder;
	};
	const channel = new Djs.ChannelSelectMenuBuilder()
		.setCustomId("channel")
		.setChannelTypes(Djs.ChannelType.GuildVoice, Djs.ChannelType.GuildStageVoice)
		.setMinValues(0)
		.setRequired(false);
	if (values.channel) channel.setDefaultChannels(values.channel.id);

	return new Djs.ModalBuilder()
		.setCustomId(customId)
		.setTitle(ul("config.title"))
		.addLabelComponents(
			new Djs.LabelBuilder()
				.setLabel(ul("config.block"))
				.setDescription(ul("config.durationHelp"))
				.setTextInputComponent(input("block", values.block)),
			new Djs.LabelBuilder()
				.setLabel(ul("config.len"))
				.setDescription(ul("config.durationHelp"))
				.setTextInputComponent(input("len", values.len)),
			new Djs.LabelBuilder()
				.setLabel(ul("config.start"))
				.setDescription(ul("config.startHelp"))
				.setTextInputComponent(input("start", values.start)),
			new Djs.LabelBuilder()
				.setLabel(ul("config.channel"))
				.setDescription(ul("config.channelHelp"))
				.setChannelSelectMenuComponent(channel),
			new Djs.LabelBuilder()
				.setLabel(ul("config.locationText"))
				.setDescription(ul("config.locationTextHelp"))
				.setTextInputComponent(input("locationText", values.locationText, false))
		);
}

/** Read the modal and keep only what differs from the schedule, or give the error. */
export function parseConfig(
	values: ConfigValues,
	s: ScheduleSettings,
	ul: TFunction,
	locale: string
): { changes: ConfigChanges } | { error: string } {
	const changes: ConfigChanges = {};

	for (const [field, key] of [
		["block", "blockMs"],
		["len", "lenMs"],
	] as const) {
		const value = values[field].trim();
		// Unchanged: no need to read it again, unless there is no valid duration yet
		const isValid = Number.isFinite(s[key]) && s[key] > 0;
		if (isValid && value === editableDuration(s[key], locale)) continue;
		const ms = tryParseDuration(value, locale);
		if (!ms) return { error: ul("error.invalidLength", { lenStr: value }) };
		if (key === "blockMs" && ms < MIN_BLOCK_MS)
			return { error: ul("error.blockTooShort", { lenStr: value }) };
		if (ms !== s[key]) changes[key] = ms;
	}

	const [hhmm, zone = s.start.zone] = values.start.trim().split(/\s+/);
	if (!HHMM.test(hhmm))
		return { error: ul("error.invalidStartTime", { startHHMM: hhmm }) };
	if (!IANAZone.isValidZone(zone))
		return { error: ul("error.invalidTimezone", { tz: zone }) };
	if (hhmm !== s.start.hhmm) changes.hhmm = hhmm;
	if (zone !== s.start.zone) changes.zone = zone;

	// Both fields are filled when switching from one to the other: keep the changed one
	const external = values.locationText.trim();
	const { channel } = values;
	const newText = !!external && !(isExternal(s) && external === s.location);
	const newChannel = !!channel && !(!isExternal(s) && channel.id === s.location);
	if (!external && !channel) return { error: ul("error.noLocation") };
	if (newText && newChannel) return { error: ul("error.locationConflict") };
	if (newText) {
		changes.location = external;
		changes.locationType = Djs.GuildScheduledEventEntityType.External;
	} else if (newChannel) {
		changes.location = channel.id;
		changes.locationType =
			channel.type === Djs.ChannelType.GuildStageVoice
				? Djs.GuildScheduledEventEntityType.StageInstance
				: Djs.GuildScheduledEventEntityType.Voice;
	}
	return { changes };
}

export function mergeConfig(
	s: ScheduleSettings,
	{ hhmm, zone, ...changes }: ConfigChanges
): ScheduleSettings {
	const { blockMs, lenMs, location, locationType, start } = { ...s, ...changes };
	return {
		blockMs,
		lenMs,
		location,
		locationType,
		start: { hhmm: hhmm ?? start.hhmm, zone: zone ?? start.zone },
	};
}

/** Read all the settings at once, when there are no previous ones */
export function parseNewConfig(
	values: ConfigValues,
	zone: string,
	ul: TFunction,
	locale: string
): { settings: ScheduleSettings } | { error: string } {
	const empty: ScheduleSettings = {
		blockMs: Number.NaN,
		lenMs: Number.NaN,
		start: { hhmm: "", zone },
		location: "",
		locationType: Djs.GuildScheduledEventEntityType.External,
	};
	const result = parseConfig(values, empty, ul, locale);
	if ("error" in result) return result;
	return { settings: mergeConfig(empty, result.changes) };
}

/** Read the day of the first event, in the format of the date variable or in ISO */
export function parseAnchor(
	input: string,
	zone: string,
	ul: TFunction,
	locale: string,
	format = "yyyy-MM-dd"
): { anchorISO: string } | { error: string } {
	let custom: DateTime | undefined;
	try {
		custom = DateTime.fromFormat(input, format, { zone, locale });
	} catch {
		// Luxon throws on some formats, like "a" after "HH": the ISO format is tried instead
	}
	const date = custom?.isValid ? custom : DateTime.fromISO(input, { zone });
	if (!date.isValid)
		return {
			error: ul("error.invalidAnchorDate", { anchorISO: input, format: "YYYY-MM-DD" }),
		};
	if (date.endOf("day") < DateTime.now())
		return { error: ul("error.pastAnchorDate", { anchor: input }) };
	return { anchorISO: date.toISODate()! };
}

/** Fingerprint of the settings of a schedule, to detect the outdated modals */
export function configRevision(s: ScheduleSettings) {
	const { blockMs, lenMs, start, location, locationType } = s;
	return fingerprint([
		blockMs,
		lenMs,
		start.hhmm,
		start.zone,
		location,
		Number(locationType),
	]);
}

/**
 * Why the settings were not applied: the schedule was deleted, its settings changed since
 * `revision`, or some events could not be deleted (their number)
 */
export type ConfigFailure = "missing" | "outdated" | number;

/**
 * Save the new settings of a schedule, and apply them to its future events.
 * Slow: the interaction must have been deferred.
 * @param revision `configRevision` of the settings the changes were made from
 * @returns Why nothing was changed, or undefined once applied
 */
export async function applyConfig(
	guild: Djs.Guild,
	client: EClient,
	scheduleId: string,
	changes: ConfigChanges,
	userId: string,
	revision?: string
) {
	const failure = await withGuildLock(
		guild.id,
		async (): Promise<ConfigFailure | undefined> => {
			const g = client.settings.get(guild.id);
			const old = g?.schedules?.[scheduleId];
			if (!g || !old) return "missing";
			// Checked again once locked: another edit may have been applied while this one waited
			if (revision !== undefined && revision !== configRevision(old)) return "outdated";
			const s: Schedule = { ...old, ...mergeConfig(old, changes) };
			// The dates of the events depend on these values: they must be recreated
			const recreate = !!(changes.hhmm || changes.zone || changes.blockMs);

			// Downloaded before deleting the events, as their covers are the best copies of the banners
			const files = await downloadBanners(client, guild, s, (label) =>
				labelCover(guild, g, scheduleId, label, ownEntry(s.banners, label))
			);
			if (recreate) {
				const failed = await deleteFutureEvents(client, guild, scheduleId);
				// They would be duplicated by the new ones: the user has to try again
				if (failed) return failed;
			} else await updateFutureEvents(client, guild, scheduleId, changes);

			updateGuild(client, guild.id, (data) => {
				const live = data.schedules[scheduleId];
				if (!live) return;
				Object.assign(live, mergeConfig(live, changes));
				// Only the recreated events start again from the beginning
				if (recreate) live.nextBlockIndex = 0;
			});
			const banners = await logSchedule(client, guild, s, userId, "configured", files);
			saveStoredBanners(client, guild.id, scheduleId, banners);
		}
	);
	// Also after a refused deletion, to create again the events that were deleted
	if (failure === undefined || typeof failure === "number")
		await ensureBufferForGuild(client, guild.id);
	return failure;
}

async function updateFutureEvents(
	client: EClient,
	guild: Djs.Guild,
	scheduleId: string,
	{ lenMs, location, locationType }: ConfigChanges
) {
	const data = client.settings.get(guild.id);
	if (!data || (!lenMs && !location)) return;
	const updated: [EventKey, EventRow][] = [];
	for (const [key, ev] of futureEvents(data, scheduleId)) {
		const update: Djs.GuildScheduledEventEditOptions<
			Djs.GuildScheduledEventStatus,
			Djs.GuildScheduledEventSetStatusArg<Djs.GuildScheduledEventStatus>
		> = {};
		if (lenMs) {
			ev.lenMs = lenMs;
			update.scheduledEndTime = DateTime.fromISO(ev.start.iso, { zone: ev.start.zone })
				.plus({ milliseconds: lenMs })
				.toJSDate();
		}
		if (location && locationType) {
			ev.locationSnapshot = location;
			ev.locationTypeSnapshot = locationType;
			update.entityType = locationType;
			if (locationType === Djs.GuildScheduledEventEntityType.External) {
				update.channel = null;
				update.entityMetadata = { location };
			} else update.channel = location;
		}
		updated.push([key, ev]);
		if (!ev.discordEventId) continue;
		try {
			const discordEvent = await guild.scheduledEvents.fetch(ev.discordEventId);
			await discordEvent.edit(update);
		} catch (err) {
			// Continue with the other events even if one fails
			console.error(`Failed to update Discord event ${ev.discordEventId}:`, err);
		}
	}
	updateGuild(client, guild.id, (g) => {
		for (const [key, ev] of updated) if (g.events[key]) g.events[key] = ev;
	});
}
