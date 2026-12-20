import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { DateTime, IANAZone } from "luxon";
import { labelCover } from "@/banners";
import { ensureBufferForGuild } from "@/buffer";
import type { EClient } from "@/client";
import { normalizeLocale, tryParseDuration } from "@/duration";
import type {
	ConfigChanges,
	ConfigFailure,
	ConfigValues,
	EventGuildData,
	EventKey,
	EventRow,
	Schedule,
	ScheduleSettings,
} from "@/interface";
import { HHMM, MIN_BLOCK_MS } from "@/interface/constant";
import { downloadBanners, logSchedule, saveStoredBanners } from "@/logs";
import { fingerprint, ownEntry, updateGuild, withGuildLock } from "@/utils";
import { deleteFutureEvents, futureEvents } from "./events";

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
			// Nothing new: only retry the events that kept the previous settings
			if (!Object.keys(changes).length) {
				const notEdited = await updateFutureEvents(client, guild, scheduleId, s);
				return notEdited ? { notEdited } : undefined;
			}
			// The dates of the events depend on these values: they must be recreated
			const recreate = !!(changes.hhmm || changes.zone || changes.blockMs);

			// Downloaded before deleting the events, as their covers are the best copies of the banners
			const files = await downloadBanners(client, guild, s, (label) =>
				labelCover(guild, g, scheduleId, label, ownEntry(s.banners, label))
			);
			let notEdited = 0;
			if (recreate) {
				const failed = await deleteFutureEvents(client, guild, scheduleId);
				// They would be duplicated by the new ones: the user has to try again
				if (failed) return failed;
			} else notEdited = await updateFutureEvents(client, guild, scheduleId, s);

			updateGuild(client, guild.id, (data) => {
				const live = data.schedules[scheduleId];
				if (!live) return;
				Object.assign(live, mergeConfig(live, changes));
				// Only the recreated events start again from the beginning
				if (recreate) live.nextBlockIndex = 0;
				// The approved ongoing block was the one of the previous times: it may be another one
				if (recreate) delete live.createOngoing;
			});
			const banners = await logSchedule(client, guild, s, userId, "configured", files);
			saveStoredBanners(client, guild.id, scheduleId, banners);
			return notEdited ? { notEdited } : undefined;
		}
	);
	// Also after a refused deletion, to create again the events that were deleted
	if (failure === undefined || typeof failure !== "string")
		await ensureBufferForGuild(client, guild.id);
	return failure;
}

/** Future events whose duration or location differ from the settings of their schedule */
export function staleEvents(
	data: EventGuildData,
	scheduleId: string,
	s: ScheduleSettings
): [EventKey, EventRow][] {
	return futureEvents(data, scheduleId).filter(
		([, ev]) =>
			ev.lenMs !== s.lenMs ||
			(ev.locationSnapshot !== undefined && ev.locationSnapshot !== s.location) ||
			(ev.locationTypeSnapshot !== undefined &&
				Number(ev.locationTypeSnapshot) !== Number(s.locationType))
	);
}

/**
 * Edit the future events that differ from the settings. A row only takes the new values once
 * Discord accepted them, so that the failed ones are tried again by the next save.
 * @returns The number of events that could not be edited
 */
async function updateFutureEvents(
	client: EClient,
	guild: Djs.Guild,
	scheduleId: string,
	s: ScheduleSettings
) {
	const data = client.settings.get(guild.id);
	if (!data) return 0;
	const { lenMs, location, locationType } = s;
	const updated: EventKey[] = [];
	let failed = 0;
	for (const [key, ev] of staleEvents(data, scheduleId, s)) {
		if (ev.discordEventId) {
			const external =
				Number(locationType) === Djs.GuildScheduledEventEntityType.External;
			const update: Djs.GuildScheduledEventEditOptions<
				Djs.GuildScheduledEventStatus,
				Djs.GuildScheduledEventSetStatusArg<Djs.GuildScheduledEventStatus>
			> = {
				scheduledEndTime: DateTime.fromISO(ev.start.iso, { zone: ev.start.zone })
					.plus({ milliseconds: lenMs })
					.toJSDate(),
				entityType: locationType,
				channel: external ? null : location,
			};
			if (external) update.entityMetadata = { location };
			try {
				const discordEvent = await guild.scheduledEvents.fetch(ev.discordEventId);
				await discordEvent.edit(update);
			} catch (err) {
				// Continue with the other events even if one fails
				console.error(`Failed to update Discord event ${ev.discordEventId}:`, err);
				failed++;
				continue;
			}
		}
		updated.push(key);
	}
	if (updated.length)
		updateGuild(client, guild.id, (g) => {
			for (const key of updated) {
				const ev = g.events[key];
				if (!ev) continue;
				ev.lenMs = lenMs;
				ev.locationSnapshot = location;
				ev.locationTypeSnapshot = locationType;
			}
		});
	return failed;
}
