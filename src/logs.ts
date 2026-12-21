import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { labelCover, readBanner } from "@/banners";
import type { EClient } from "@/client";
import { panelMessage, text } from "@/commands/components";
import { formatSchedule, scheduleLabels } from "@/commands/schedule/panel";
import {
	BANNER_TYPE_EXTENSIONS,
	type BannerFile,
	type BannerSpec,
	type Change,
	COLORS,
	type LogContent,
	MAX_FILES,
	MAX_TEXT,
	type Schedule,
	TEXT_MARGIN,
	VARIABLE_NAMES,
	type VariableName,
} from "@/interface";
import { tFn } from "@/localization";
import { ownEntry, updateGuild } from "@/utils";

/** The logs are written in the language of the server, whoever triggered them */
function translate(client: EClient, guild: Djs.Guild) {
	return tFn(guild.preferredLocale, guild, client.settings.get(guild.id));
}

/** Channel of the logs, or undefined if they are disabled or the channel can't be used */
async function logChannel(client: EClient, guild: Djs.Guild) {
	const id = client.settings.get(guild.id)?.settings?.logs;
	if (!id) return;
	try {
		const channel = await guild.channels.fetch(id);
		if (channel?.isSendable()) return channel;
	} catch (err) {
		console.error(`[${guild.id}] The channel of the logs ${id} is unavailable:`, err);
	}
}

function footer(ul: TFunction, userId?: string) {
	const date = `<t:${Math.floor(Date.now() / 1000)}:f>`;
	return `-# ${userId ? ul("logs.by", { user: `<@${userId}>`, date }) : date}`;
}

/** Send a message in the logs; never throws, as the logs must not block the action. */
async function send(
	client: EClient,
	guild: Djs.Guild,
	components: Djs.ContainerBuilder[],
	files: Djs.AttachmentBuilder[] = []
) {
	const channel = await logChannel(client, guild);
	if (!channel) return;
	try {
		return await channel.send({ ...panelMessage(components), files });
	} catch (err) {
		console.error(`[${guild.id}] Failed to send a log:`, err);
	}
}

/** Group the lines in texts of at most `max` characters, cutting the lines that are longer. */
export function splitLines(lines: string[], max: number) {
	const parts: string[] = [];
	let current = "";
	for (const line of lines)
		for (let i = 0; i === 0 || i < line.length; i += max) {
			const slice = line.slice(i, i + max);
			if (current && current.length + 1 + slice.length > max) {
				parts.push(current);
				current = slice;
			} else current = current ? `${current}\n${slice}` : slice;
		}
	if (current) parts.push(current);
	return parts;
}

/**
 * Log a change, by whoever made it. A content too long for one message is sent in several.
 * @param build Content of the message, in the language of the server
 */
export async function log(
	client: EClient,
	guild: Djs.Guild,
	userId: string | undefined,
	build: (ul: TFunction) => LogContent
) {
	if (!client.settings.get(guild.id)?.settings?.logs) return;
	const { ul } = translate(client, guild);
	const { title, lines, color } = build(ul);
	const end = footer(ul, userId);
	const heading = `### ${title}`;
	const parts = splitLines(
		lines ?? [],
		MAX_TEXT - heading.length - end.length - TEXT_MARGIN
	);
	for (let i = 0; i === 0 || i < parts.length; i++) {
		const container = new Djs.ContainerBuilder()
			.setAccentColor(color ?? COLORS.info)
			.addTextDisplayComponents(
				text(parts.length > 1 ? `${heading} (${i + 1}/${parts.length})` : heading)
			);
		if (parts[i]) container.addTextDisplayComponents(text(parts[i]));
		container.addTextDisplayComponents(text(end));
		await send(client, guild, [container]);
	}
}

function extension(contentType: string | null) {
	return (
		BANNER_TYPE_EXTENSIONS[contentType?.split(";")[0].trim().toLowerCase() ?? ""] ?? "png"
	);
}

function gallery(files: Djs.AttachmentBuilder[]) {
	return new Djs.MediaGalleryBuilder().addItems(
		files.map((file) => {
			const item = new Djs.MediaGalleryItemBuilder().setURL(`attachment://${file.name}`);
			return file.description ? item.setDescription(file.description) : item;
		})
	);
}

/**
 * Download the banners of a schedule, in memory only, to send them in the logs.
 * To call before deleting the events, as their covers are the best copies of the banners.
 * @param getCover Gives the cover of an event of a label, the best source of its banner
 * @returns Nothing when the logs are disabled
 */
export async function downloadBanners(
	client: EClient,
	guild: Djs.Guild,
	s: Schedule,
	getCover?: (label: string) => string | undefined
) {
	const files: BannerFile[] = [];
	if (!client.settings.get(guild.id)?.settings?.logs) return files;
	for (const label of s.labels) {
		const banner = ownEntry(s.banners, label);
		if (!banner) continue;
		const content = await readBanner(guild, banner, getCover?.(label));
		if (!content) continue;
		const name = `banner-${files.length + 1}.${extension(banner.contentType)}`;
		files.push({
			label,
			file: new Djs.AttachmentBuilder(content, { name, description: label }),
		});
	}
	return files;
}

/**
 * Log the creation or the edition of a schedule, with its banners attached to the message.
 * The message is the copy of the banners: unlike the uploads, its attachments can always be
 * fetched again with a fresh URL, without saving anything on the server.
 * @param source The banners already downloaded with `downloadBanners`, or the function giving
 * the cover of an event of a label, the best source of its banner
 * @returns The banners pointing to their copy in the logs, or unchanged if they are disabled
 */
export async function logSchedule(
	client: EClient,
	guild: Djs.Guild,
	s: Schedule,
	userId: string,
	kind: "created" | "edited" | "configured",
	source?: BannerFile[] | ((label: string) => string | undefined)
) {
	return (await sendScheduleLog(client, guild, s, userId, kind, source)).banners;
}

/**
 * Like `logSchedule`, but also tells if every message was sent.
 * @returns `isSent`: false if a message could not be sent; true if the logs are disabled
 */
async function sendScheduleLog(
	client: EClient,
	guild: Djs.Guild,
	s: Schedule,
	userId: string,
	kind: "created" | "edited" | "configured",
	source?: BannerFile[] | ((label: string) => string | undefined)
) {
	const banners: Record<string, BannerSpec> = { ...s.banners };
	const data = client.settings.get(guild.id);
	if (!data?.settings?.logs) return { banners, isSent: true };
	const { ul, locale } = translate(client, guild);
	const files = Array.isArray(source)
		? source
		: await downloadBanners(client, guild, s, source);

	const container = new Djs.ContainerBuilder()
		.setAccentColor(kind === "created" ? COLORS.active : COLORS.info)
		.addTextDisplayComponents(
			text(`### ${ul(`logs.schedule.${kind}`, { scheduleId: s.scheduleId })}`),
			text(formatSchedule(data, s, ul, locale))
		)
		.addSeparatorComponents(new Djs.SeparatorBuilder())
		.addTextDisplayComponents(text(scheduleLabels(s.labels, s.description, ul)));

	// Only 10 files by message: the next banners follow in other messages
	for (let i = 0; i === 0 || i < files.length; i += MAX_FILES) {
		const chunk = files.slice(i, i + MAX_FILES);
		const attachments = chunk.map(({ file }) => file);
		const components =
			i === 0 ? [container] : [new Djs.ContainerBuilder().setAccentColor(COLORS.info)];
		if (chunk.length) components[0].addMediaGalleryComponents(gallery(attachments));
		if (i + MAX_FILES >= files.length)
			components[0].addTextDisplayComponents(text(footer(ul, userId)));
		const message = await send(client, guild, components, attachments);
		if (!message) return { banners, isSent: false };
		for (const { label, file } of chunk)
			banners[label] = {
				...banners[label],
				stored: { channelId: message.channelId, messageId: message.id, name: file.name! },
			};
	}
	return { banners, isSent: true };
}

/**
 * Save the copies made by `logSchedule` in the current data of the schedule, for the banners
 * that were not replaced meanwhile.
 */
export function saveStoredBanners(
	client: EClient,
	guildId: string,
	scheduleId: string,
	banners: Record<string, BannerSpec>
) {
	updateGuild(client, guildId, (data) => {
		const live = data.schedules?.[scheduleId]?.banners;
		if (!live) return;
		for (const [label, banner] of Object.entries(banners)) {
			const current = ownEntry(live, label);
			if (banner.stored && current?.url === banner.url) current.stored = banner.stored;
		}
	});
}

/** Schedules whose pending log is being sent, so it is not sent twice */
const publishing = new Set<string>();

/**
 * Reserve the sending of the pending log of a schedule, inside the lock of the guild where it
 * was saved: the buffer then can't send it at the same time.
 */
export function reservePublication(guildId: string, scheduleId: string) {
	const key = `${guildId}:${scheduleId}`;
	if (publishing.has(key)) return false;
	publishing.add(key);
	return true;
}

/**
 * Send the log saved as pending with a schedule, keep the copies of its banners, then forget
 * it. Kept if a message could not be sent, so the next check of the buffer tries again. A log
 * saved by another edition while this one was sent is sent next, by the same reservation.
 * @param files The banners already downloaded; else read from the covers of the events
 * @param reserved Already reserved by `reservePublication`
 * @returns The banners of the schedule, pointing to their copies once sent; undefined if
 * another call is sending its log
 */
export async function publishPending(
	client: EClient,
	guild: Djs.Guild,
	scheduleId: string,
	files?: BannerFile[],
	reserved = false
) {
	const key = `${guild.id}:${scheduleId}`;
	if (!reserved && !reservePublication(guild.id, scheduleId)) return;
	try {
		const sent = new Set<string>();
		let banners: Record<string, BannerSpec> | undefined;
		for (;;) {
			const g = client.settings.get(guild.id);
			const s = g?.schedules?.[scheduleId];
			if (!g || !s?.pendingLog || sent.has(s.pendingLog.id)) return banners ?? s?.banners;
			const { id, kind, userId } = s.pendingLog;
			// The files downloaded by the caller only belong to its own log
			const source =
				(sent.size === 0 ? files : undefined) ??
				((label: string) =>
					labelCover(guild, g, scheduleId, label, ownEntry(s.banners, label)));
			sent.add(id);
			const result = await sendScheduleLog(client, guild, s, userId, kind, source);
			banners = result.banners;
			saveStoredBanners(client, guild.id, scheduleId, banners);
			if (!result.isSent) return banners;
			// Only the log sent: a later edition saved meanwhile keeps its own
			updateGuild(client, guild.id, (data) => {
				const live = data.schedules?.[scheduleId];
				if (live?.pendingLog?.id === id) delete live.pendingLog;
			});
		}
	} finally {
		publishing.delete(key);
	}
}

function display(value: unknown, ul: TFunction) {
	if (value === undefined || value === null || value === "") return ul("common.not_set");
	if (typeof value === "boolean") return ul(value ? "common.enabled" : "common.disabled");
	return String(value);
}

/** Lines describing the settings that really changed, in the language of `ul` */
export function changeLines(ul: TFunction, changes: Change[]) {
	return changes
		.filter(([, before, after]) => before !== after)
		.map(([name, before, after, format]) => {
			const shown = (value: unknown) => (format ? format(value as never) : value);
			return ul("logs.change", {
				name: name(ul),
				before: display(shown(before), ul),
				after: display(shown(after), ul),
			});
		});
}

/** Log the settings that really changed, if any */
export async function logChanges(
	client: EClient,
	guild: Djs.Guild,
	userId: string,
	title: (ul: TFunction) => string,
	changes: Change[]
) {
	if (!changes.some(([, before, after]) => before !== after)) return;
	await log(client, guild, userId, (ul) => ({
		title: title(ul),
		lines: changeLines(ul, changes),
	}));
}

/** Format of a channel in the logs */
export const channelMention = (id?: string) => (id ? `<#${id}>` : undefined);
/**
 * Format of a raw value in the logs. The backticks it contains are kept, with a longer
 * delimiter, so two different values never look the same.
 */
export const code = (value?: string | number) => {
	if (value === undefined || value === "") return undefined;
	const raw = String(value);
	const longest = Math.max(0, ...(raw.match(/`+/g) ?? []).map((run) => run.length));
	const delimiter = "`".repeat(longest + 1);
	// One space is removed on each side of a code span that has one on both: padding keeps the
	// spaces of the value, and keeps a backtick against the delimiter from lengthening it
	const pad = /^[\s`]|[\s`]$/.test(raw) ? " " : "";
	return `${delimiter}${pad}${raw}${pad}${delimiter}`;
};

/** Name of a variable, as displayed in the logs */
export const variableName = (variable: VariableName, ul: TFunction) =>
	ul(VARIABLE_NAMES[variable]);

/** Changes of the fields of a variable; the nested objects are ignored. */
export function variableChanges<T extends object>(before: T | undefined, after: T) {
	const fields = new Set([...Object.keys(before ?? {}), ...Object.keys(after)]);
	return (
		[...fields]
			.map((field): Change => {
				const value = (o?: object) => (o as Record<string, unknown> | undefined)?.[field];
				return [() => field, value(before), value(after)];
			})
			.filter(([, a, b]) => typeof a !== "object" && typeof b !== "object")
			// Compared as they are, then formatted
			.map(
				([name, a, b]): Change => [
					name,
					a,
					b,
					(v: string | number | boolean | undefined) =>
						typeof v === "boolean" ? v : code(v),
				]
			)
	);
}

/**
 * Reply of a command that edited a variable: the fields that changed, like in the logs but
 * without who made it.
 * @returns undefined if nothing changed
 */
export function variableReply<T extends object>(
	ul: TFunction,
	before: T | undefined,
	after: T
) {
	const lines = changeLines(ul, variableChanges(before, after));
	if (lines.length) return `${ul("template.updated")}\n${lines.join("\n")}`;
}

/** Log the fields of a variable that changed; the computed values are ignored. */
export function logVariable<T extends object>(
	client: EClient,
	guild: Djs.Guild,
	userId: string,
	variable: VariableName,
	before: T | undefined,
	after: T
) {
	return logChanges(
		client,
		guild,
		userId,
		(ul) => ul("logs.variable", { variable: variableName(variable, ul) }),
		variableChanges(before, after)
	);
}
