import * as Djs from "discord.js";
import humanizeDuration from "humanize-duration";
import type { TFunction } from "i18next";
import { DateTime } from "luxon";
import {
	bannerGallery,
	button,
	buttonRow,
	COLORS,
	text,
	truncate,
} from "@/commands/components";
import { normalizeLocale } from "@/duration";
import type { EventGuildData, EventRow, Schedule } from "@/interface";
import { fingerprint, ownEntry } from "@/utils";

/**
 * Prefix of every component of the panel: `schedule:<action>:<scheduleId>[:single]`, or
 * `schedule:<action>:<scheduleId>:<single|all>:<revision>` for the ones bound to what was displayed
 */
export const PANEL_PREFIX = "schedule";

export type PanelAction =
	| "select"
	| "show"
	| "pause"
	| "resume"
	| "config"
	| "edit"
	| "delete"
	| "confirm"
	// on every schedule
	| "pauseAll"
	| "resumeAll"
	| "deleteAll"
	| "confirmAll";

const MAX_UPCOMING = 5;
const MAX_SELECT_OPTIONS = 25;
/** A V2 message holds at most 4000 characters, shared by all its text components. */
const MAX_LABELS_LENGTH = 2200;

type PanelOptions = {
	data: EventGuildData;
	scheduleId: string;
	ul: TFunction;
	locale: string;
	/** Gives the cover of an event of this label, whose URL never expires. */
	getCover?: (label: string) => string | null | undefined;
	/** Replace the actions by a confirmation of the deletion of this schedule, or of all */
	confirmDelete?: "one" | "all";
	/** Opened for a given schedule: hide the actions on all of them */
	isSingle?: boolean;
};

export function panelId(
	action: PanelAction,
	scheduleId: string,
	isSingle = false,
	revision?: string
) {
	const id = `${PANEL_PREFIX}:${action}:${scheduleId}`;
	if (revision) return `${id}:${isSingle ? "single" : "all"}:${revision}`;
	return isSingle ? `${id}:single` : id;
}

/** Fingerprint of the schedules a bulk action applies to, as displayed when confirming it */
export function schedulesRevision(data: EventGuildData) {
	return fingerprint(Object.keys(data.schedules ?? {}).sort());
}

export function listUpcomingEvents(data: EventGuildData, scheduleId: string) {
	const now = DateTime.now();
	return Object.values(data.events ?? {})
		.filter(
			(ev) =>
				ev.scheduleId === scheduleId && ev.status === "created" && eventStart(ev) > now
		)
		.sort((a, b) => eventStart(a).toMillis() - eventStart(b).toMillis());
}

/** Message displayed when there is nothing to list; still V2, as the flag can't be removed. */
export function buildEmptyPanel(ul: TFunction) {
	return [new Djs.TextDisplayBuilder().setContent(ul("error.noSchedules"))];
}

/** Build the panel of one schedule, with the navigation to the others. */
export function buildSchedulePanel(options: PanelOptions) {
	const { data, scheduleId, ul, confirmDelete, isSingle } = options;
	const s = data.schedules[scheduleId];
	const ids = Object.keys(data.schedules);

	const container = new Djs.ContainerBuilder()
		.setAccentColor(s.active ? COLORS.active : COLORS.paused)
		.addTextDisplayComponents(text(header(options, ids)))
		.addSeparatorComponents(new Djs.SeparatorBuilder())
		.addTextDisplayComponents(text(settings(options)))
		.addSeparatorComponents(new Djs.SeparatorBuilder())
		.addTextDisplayComponents(text(scheduleLabels(s.labels, s.description, ul)));

	const gallery = bannerGallery(s.labels, s.banners, options.getCover);
	if (gallery) container.addMediaGalleryComponents(gallery);

	container
		.addSeparatorComponents(new Djs.SeparatorBuilder())
		.addTextDisplayComponents(text(upcoming(options)))
		.addSeparatorComponents(new Djs.SeparatorBuilder());

	if (confirmDelete)
		container.addTextDisplayComponents(
			text(
				confirmDelete === "all"
					? ul("list.confirmDeleteAll", { count: ids.length })
					: ul("list.confirmDelete", { scheduleId })
			)
		);
	container.addActionRowComponents(
		confirmDelete ? confirmRow(options, confirmDelete) : actionRow(options)
	);

	if (ids.length < 2) return [container];
	const select = selectRow(options, ids);
	if (isSingle || confirmDelete) return [container, select];
	return [container, select, allRow(options)];
}

function eventStart(ev: EventRow) {
	return DateTime.fromISO(ev.start.iso, { zone: ev.start.zone });
}

function header({ data, scheduleId, ul }: PanelOptions, ids: string[]) {
	const { active } = data.schedules[scheduleId];
	const status = active ? `🟢 ${ul("list.active")}` : `⏸️ ${ul("list.paused")}`;
	const page = ul("list.page", {
		current: ids.indexOf(scheduleId) + 1,
		total: ids.length,
	});
	return `## ${scheduleId}\n-# ${status} · ${page}`;
}

function settings({ data, scheduleId, ul, locale }: PanelOptions) {
	return formatSchedule(data, data.schedules[scheduleId], ul, locale);
}

/** Settings of a schedule, with its first day in the format of the date variable */
export function formatSchedule(
	data: EventGuildData,
	s: Schedule,
	ul: TFunction,
	locale: string
) {
	const anchor = DateTime.fromISO(s.anchorISO, { zone: s.start.zone }).toFormat(
		data.templates?.date?.format ?? "f"
	);
	return scheduleSettings({ ...s, anchor: truncate(anchor, 100) }, ul, locale);
}

type Settings = Pick<
	Schedule,
	"blockMs" | "lenMs" | "start" | "location" | "locationType" | "createdBy"
> & { anchor?: string };

export function scheduleSettings(s: Settings, ul: TFunction, locale: string) {
	const language = normalizeLocale(locale);
	// locationType may have been stored as a string
	const isExternal =
		Number(s.locationType) === Djs.GuildScheduledEventEntityType.External;
	return [
		`**${ul("list.block")}** ${humanizeDuration(s.blockMs, { language })}`,
		`**${ul("list.len")}** ${humanizeDuration(s.lenMs, { language })}`,
		`**${ul("list.start")}** ${s.start.hhmm} (${s.start.zone})`,
		`**${ul("list.anchor")}** ${s.anchor ?? ul("common.not_set")}`,
		`**${ul("list.location")}** ${isExternal ? s.location : `<#${s.location}>`}`,
		`**${ul("list.createdBy")}** <@${s.createdBy}>`,
	].join("\n");
}

/** Every label with its description, shortened to stay within the limits of the message. */
export function scheduleLabels(
	labels: string[],
	descriptions: Record<string, string> | undefined,
	ul: TFunction
) {
	const lines = [`### ${ul("list.labels", { count: labels.length })}`];
	let length = lines[0].length;
	for (const [index, label] of labels.entries()) {
		const description = ownEntry(descriptions, label)?.replace(/\s+/g, " ").trim();
		const content = description ? `${label}: ${truncate(description, 100)}` : label;
		// A backtick in the content would close the code block
		const line = `${index + 1}. \`${content.replaceAll("`", "'")}\``;
		if (length + line.length + 1 > MAX_LABELS_LENGTH) {
			lines.push(`-# ${ul("list.more", { count: labels.length - index })}`);
			break;
		}
		lines.push(line);
		length += line.length + 1;
	}
	return lines.join("\n");
}

function upcoming({ data, scheduleId, ul }: PanelOptions) {
	const events = listUpcomingEvents(data, scheduleId).slice(0, MAX_UPCOMING);
	const lines = events.map((ev) => {
		const ts = Math.floor(eventStart(ev).toSeconds());
		return `- \`${ev.label}\` — <t:${ts}:f> (<t:${ts}:R>)`;
	});
	if (!lines.length) lines.push(`-# ${ul("list.noUpcoming")}`);
	return [`### ${ul("list.upcomingEvents")}`, ...lines].join("\n");
}

function panelButton(
	action: PanelAction,
	{ scheduleId, isSingle }: PanelOptions,
	label: string
) {
	return button(panelId(action, scheduleId, isSingle), label);
}

function actionRow(options: PanelOptions) {
	const { data, scheduleId, ul } = options;
	return buttonRow(
		data.schedules[scheduleId].active
			? panelButton("pause", options, ul("list.pause")).setEmoji("⏸️")
			: panelButton("resume", options, ul("list.resume"))
					.setEmoji("▶️")
					.setStyle(Djs.ButtonStyle.Success),
		panelButton("config", options, ul("list.config")).setEmoji("⚙️"),
		panelButton("edit", options, ul("list.edit")).setEmoji("✏️"),
		panelButton("delete", options, ul("list.delete"))
			.setEmoji("🗑️")
			.setStyle(Djs.ButtonStyle.Danger)
	);
}

/** Actions on every schedule */
function allRow(options: PanelOptions) {
	const { ul } = options;
	const schedules = Object.values(options.data.schedules);
	const buttons: Djs.ButtonBuilder[] = [];
	if (schedules.some((s) => s.active))
		buttons.push(panelButton("pauseAll", options, ul("list.pauseAll")).setEmoji("⏸️"));
	if (schedules.some((s) => !s.active))
		buttons.push(panelButton("resumeAll", options, ul("list.resumeAll")).setEmoji("▶️"));
	return buttonRow(
		...buttons,
		panelButton("deleteAll", options, ul("list.deleteAll"))
			.setEmoji("🗑️")
			.setStyle(Djs.ButtonStyle.Danger)
	);
}

function confirmRow(options: PanelOptions, target: "one" | "all") {
	const { ul } = options;
	// The confirmation of every schedule only applies to the ones displayed
	const confirm =
		target === "all"
			? button(
					panelId(
						"confirmAll",
						options.scheduleId,
						options.isSingle,
						schedulesRevision(options.data)
					),
					ul("list.deleteAll")
				)
			: panelButton("confirm", options, ul("list.delete"));
	return buttonRow(
		confirm.setStyle(Djs.ButtonStyle.Danger),
		panelButton("show", options, ul("common.cancel"))
	);
}

function selectRow({ data, scheduleId, ul, isSingle }: PanelOptions, ids: string[]) {
	// Only 25 options are allowed: keep the ones around the current schedule
	const first = Math.max(
		0,
		Math.min(
			ids.indexOf(scheduleId) - Math.floor(MAX_SELECT_OPTIONS / 2),
			ids.length - MAX_SELECT_OPTIONS
		)
	);
	const select = new Djs.StringSelectMenuBuilder()
		.setCustomId(panelId("select", scheduleId, isSingle))
		.setPlaceholder(ul("list.select"))
		.addOptions(
			ids.slice(first, first + MAX_SELECT_OPTIONS).map((id) => ({
				label: truncate(id, 100),
				value: id,
				description: truncate(data.schedules[id].labels.join(", "), 100) || undefined,
				emoji: data.schedules[id].active ? "🟢" : "⏸️",
				default: id === scheduleId,
			}))
		);
	return new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(select);
}
