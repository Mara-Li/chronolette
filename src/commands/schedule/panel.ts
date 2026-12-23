import * as Djs from "discord.js";
import humanizeDuration from "humanize-duration";
import type { TFunction } from "i18next";
import { DateTime } from "luxon";
import { bannerGallery, button, buttonRow, text, truncate } from "@/commands/components";
import { normalizeLocale } from "@/duration";
import {
	COLORS,
	type DisplayedSettings,
	type EventGuildData,
	type EventRow,
	MAX_LABELS_LENGTH,
	MAX_SELECT_OPTIONS,
	MAX_UPCOMING,
	PANEL_PREFIX,
	type PanelAction,
	type PanelOptions,
	type Schedule,
} from "@/interface";
import { fingerprint, ownEntry } from "@/utils";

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
		.addCollapsibleComponents(
			new Djs.CollapsibleBuilder().addItems(blocksItem(options), upcomingItem(options))
		)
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
		confirmDelete
			? confirmRow(options, confirmDelete)
			: actionRow(options, ids.length > 1 && !isSingle)
	);

	if (ids.length < 2) return [container];
	return [container, selectRow(options, ids)];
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

export function scheduleSettings(s: DisplayedSettings, ul: TFunction, locale: string) {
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
	const title = `### ${ul("list.labels", { count: labels.length })}`;
	return `${title}\n${labelLines(labels, descriptions, ul)}`;
}

function labelLines(
	labels: string[],
	descriptions: Record<string, string> | undefined,
	ul: TFunction
) {
	const lines: string[] = [];
	let length = 0;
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

/** The blocks with their banners, folded by default */
function blocksItem({ data, scheduleId, ul, getCover }: PanelOptions) {
	const { labels, description, banners } = data.schedules[scheduleId];
	const item = new Djs.CollapsibleItemBuilder()
		.setLabel(ul("list.blocks", { count: labels.length }))
		.addTextDisplayComponents(text(labelLines(labels, description, ul)));
	const summary = truncate(labels.join(", "), 100);
	if (summary) item.setDescription(summary);
	const gallery = bannerGallery(labels, banners, getCover);
	return gallery ? item.addMediaGalleryComponents(gallery) : item;
}

/** The next events, folded by default with the first one as a summary */
function upcomingItem({ data, scheduleId, ul }: PanelOptions) {
	const events = listUpcomingEvents(data, scheduleId).slice(0, MAX_UPCOMING);
	const lines = events.map((ev) => {
		const ts = Math.floor(eventStart(ev).toSeconds());
		return `- \`${ev.label}\` — <t:${ts}:f> (<t:${ts}:R>)`;
	});
	if (!lines.length) lines.push(`-# ${ul("list.noUpcoming")}`);
	return new Djs.CollapsibleItemBuilder()
		.setLabel(ul("list.upcomingEvents"))
		.setDescription(truncate(events[0]?.label || ul("list.noUpcoming"), 100))
		.addTextDisplayComponents(text(lines.join("\n")));
}

function panelButton(
	action: PanelAction,
	{ scheduleId, isSingle }: PanelOptions,
	label: string
) {
	return button(panelId(action, scheduleId, isSingle), label);
}

function menuItem(
	action: PanelAction,
	{ scheduleId, isSingle }: PanelOptions,
	label: string,
	emoji: string
) {
	return new Djs.MenuActionItemBuilder()
		.setCustomId(panelId(action, scheduleId, isSingle))
		.setLabel(label)
		.setEmoji({ name: emoji });
}

/** The most common actions as buttons, and the other ones in a menu */
function actionRow(options: PanelOptions, hasBulkActions: boolean) {
	const { data, scheduleId, ul } = options;
	const menu = new Djs.OverflowMenuBuilder().addGroups(
		new Djs.OverflowMenuGroupBuilder()
			.setLabel(truncate(scheduleId, 80))
			.addComponents(
				menuItem("config", options, ul("list.config"), "⚙️"),
				menuItem("edit", options, ul("list.edit"), "✏️"),
				menuItem("delete", options, ul("list.delete"), "🗑️").setStyle(
					Djs.MenuActionItemStyle.Danger
				)
			)
	);
	if (hasBulkActions) menu.addGroups(bulkGroup(options));
	return new Djs.ActionRowBuilder<
		Djs.ButtonBuilder | Djs.OverflowMenuBuilder
	>().addComponents(
		data.schedules[scheduleId].active
			? panelButton("pause", options, ul("list.pause")).setEmoji("⏸️")
			: panelButton("resume", options, ul("list.resume"))
					.setEmoji("▶️")
					.setStyle(Djs.ButtonStyle.Success),
		panelButton("done", options, ul("list.done"))
			.setEmoji("✅")
			.setStyle(Djs.ButtonStyle.Success),
		menu
	);
}

/** Actions on every schedule */
function bulkGroup(options: PanelOptions) {
	const { ul } = options;
	const schedules = Object.values(options.data.schedules);
	const group = new Djs.OverflowMenuGroupBuilder().setLabel(ul("list.allSchedules"));
	if (schedules.some((s) => s.active))
		group.addComponents(menuItem("pauseAll", options, ul("list.pauseAll"), "⏸️"));
	if (schedules.some((s) => !s.active))
		group.addComponents(menuItem("resumeAll", options, ul("list.resumeAll"), "▶️"));
	return group.addComponents(
		menuItem("deleteAll", options, ul("list.deleteAll"), "🗑️").setStyle(
			Djs.MenuActionItemStyle.Danger
		)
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
