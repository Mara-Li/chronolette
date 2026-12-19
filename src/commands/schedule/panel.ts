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

/** Prefix of every component of the panel: `schedule:<action>:<scheduleId>` */
export const PANEL_PREFIX = "schedule";

export type PanelAction =
	| "select"
	| "show"
	| "previous"
	| "next"
	| "pause"
	| "resume"
	| "config"
	| "edit"
	| "delete"
	| "confirm";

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
	/** Replace the actions by a confirmation of the deletion */
	confirmDelete?: boolean;
};

export function panelId(action: PanelAction, scheduleId: string) {
	return `${PANEL_PREFIX}:${action}:${scheduleId}`;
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
	const { data, scheduleId, ul, confirmDelete } = options;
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
		container.addTextDisplayComponents(text(ul("list.confirmDelete", { scheduleId })));
	container.addActionRowComponents(
		confirmDelete ? confirmRow(scheduleId, ul) : actionRow(s, scheduleId, ul)
	);

	if (ids.length < 2) return [container];
	return [container, selectRow(data, ids, scheduleId, ul), pageRow(ids, scheduleId, ul)];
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
	const s = data.schedules[scheduleId];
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
		const description = descriptions?.[label]?.replace(/\s+/g, " ").trim();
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

function panelButton(action: PanelAction, scheduleId: string, label: string) {
	return button(panelId(action, scheduleId), label);
}

function actionRow(s: Schedule, scheduleId: string, ul: TFunction) {
	return buttonRow(
		s.active
			? panelButton("pause", scheduleId, ul("list.pause")).setEmoji("⏸️")
			: panelButton("resume", scheduleId, ul("list.resume"))
					.setEmoji("▶️")
					.setStyle(Djs.ButtonStyle.Success),
		panelButton("config", scheduleId, ul("list.config")).setEmoji("⚙️"),
		panelButton("edit", scheduleId, ul("list.edit")).setEmoji("✏️"),
		panelButton("delete", scheduleId, ul("list.delete"))
			.setEmoji("🗑️")
			.setStyle(Djs.ButtonStyle.Danger)
	);
}

function confirmRow(scheduleId: string, ul: TFunction) {
	return buttonRow(
		panelButton("confirm", scheduleId, ul("list.delete")).setStyle(
			Djs.ButtonStyle.Danger
		),
		panelButton("show", scheduleId, ul("common.cancel"))
	);
}

function selectRow(
	data: EventGuildData,
	ids: string[],
	scheduleId: string,
	ul: TFunction
) {
	// Only 25 options are allowed: keep the ones around the current schedule
	const first = Math.max(
		0,
		Math.min(
			ids.indexOf(scheduleId) - Math.floor(MAX_SELECT_OPTIONS / 2),
			ids.length - MAX_SELECT_OPTIONS
		)
	);
	const select = new Djs.StringSelectMenuBuilder()
		.setCustomId(panelId("select", scheduleId))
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

function pageRow(ids: string[], scheduleId: string, ul: TFunction) {
	const index = ids.indexOf(scheduleId);
	return buttonRow(
		panelButton("previous", scheduleId, ul("common.previous"))
			.setEmoji("◀️")
			.setDisabled(index === 0),
		panelButton("next", scheduleId, ul("common.next"))
			.setEmoji("▶️")
			.setDisabled(index === ids.length - 1)
	);
}
