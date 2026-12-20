import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { readBanner } from "@/banners";
import type { EClient } from "@/client";
import { COLORS, panelMessage, text } from "@/commands/components";
import { formatSchedule, scheduleLabels } from "@/commands/schedule/panel";
import type { BannerSpec, Schedule } from "@/interface";
import { tFn } from "@/localization";

/** Discord allows at most 10 files by message, and 10 items by gallery */
const MAX_FILES = 10;

/** Permissions needed in the channel of the logs */
export const LOGS_PERMISSIONS = [
	Djs.PermissionFlagsBits.ViewChannel,
	Djs.PermissionFlagsBits.SendMessages,
	Djs.PermissionFlagsBits.AttachFiles,
	Djs.PermissionFlagsBits.ReadMessageHistory,
];

type LogContent = { title: string; lines?: string[]; color?: number };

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

/**
 * Log a change, by whoever made it.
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
	const container = new Djs.ContainerBuilder()
		.setAccentColor(color ?? COLORS.info)
		.addTextDisplayComponents(text(`### ${title}`));
	if (lines?.length) container.addTextDisplayComponents(text(lines.join("\n")));
	container.addTextDisplayComponents(text(footer(ul, userId)));
	await send(client, guild, [container]);
}

const EXTENSIONS: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/gif": "gif",
};

function extension(contentType: string | null) {
	return EXTENSIONS[contentType?.split(";")[0].trim().toLowerCase() ?? ""] ?? "png";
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
 * Log the creation or the edition of a schedule, with its banners attached to the message.
 * The message is the copy of the banners: unlike the uploads, its attachments can always be
 * fetched again with a fresh URL, without saving anything on the server.
 * @param getCover Gives the cover of an event of a label, the best source of its banner
 * @returns The banners pointing to their copy in the logs, or unchanged if they are disabled
 */
export async function logSchedule(
	client: EClient,
	guild: Djs.Guild,
	s: Schedule,
	userId: string,
	kind: "created" | "edited" | "configured",
	getCover?: (label: string) => string | undefined
) {
	const banners: Record<string, BannerSpec> = { ...s.banners };
	const data = client.settings.get(guild.id);
	if (!data?.settings?.logs) return banners;
	const { ul, locale } = translate(client, guild);

	// Downloaded in memory only, to be sent again
	const files: { label: string; file: Djs.AttachmentBuilder }[] = [];
	for (const label of s.labels) {
		const banner = banners[label];
		const content = await readBanner(guild, banner, getCover?.(label));
		if (!banner || !content) continue;
		const name = `banner-${files.length + 1}.${extension(banner.contentType)}`;
		files.push({
			label,
			file: new Djs.AttachmentBuilder(content, { name, description: label }),
		});
	}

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
		if (!message) break;
		for (const { label, file } of chunk)
			banners[label] = {
				...banners[label],
				stored: { channelId: message.channelId, messageId: message.id, name: file.name! },
			};
	}
	return banners;
}

/** A setting that may have changed: its name, its previous value and its new one */
export type Change = [name: (ul: TFunction) => string, before: unknown, after: unknown];

function display(value: unknown, ul: TFunction) {
	if (value === undefined || value === null || value === "") return ul("common.not_set");
	if (typeof value === "boolean") return ul(value ? "common.enabled" : "common.disabled");
	return String(value);
}

/** Log the settings that really changed, if any */
export async function logChanges(
	client: EClient,
	guild: Djs.Guild,
	userId: string,
	title: (ul: TFunction) => string,
	changes: Change[]
) {
	const changed = changes.filter(([, before, after]) => before !== after);
	if (!changed.length) return;
	await log(client, guild, userId, (ul) => ({
		title: title(ul),
		lines: changed.map(([name, before, after]) =>
			ul("logs.change", {
				name: name(ul),
				before: display(before, ul),
				after: display(after, ul),
			})
		),
	}));
}

/** Format of a channel in the logs */
export const channelMention = (id?: string) => (id ? `<#${id}>` : undefined);
/** Format of a raw value in the logs */
export const code = (value?: string | number) =>
	value === undefined || value === ""
		? undefined
		: `\`${String(value).replaceAll("`", "'")}\``;

const VARIABLE_NAMES = {
	date: "common.date",
	count: "count.name",
	weather: "weather.name",
} as const;

export type VariableName = keyof typeof VARIABLE_NAMES;

/** Name of a variable, as displayed in the logs */
export const variableName = (variable: VariableName, ul: TFunction) =>
	ul(VARIABLE_NAMES[variable]);

/** Log the fields of a variable that changed; the computed values are ignored. */
export function logVariable<T extends object>(
	client: EClient,
	guild: Djs.Guild,
	userId: string,
	variable: VariableName,
	before: T | undefined,
	after: T
) {
	const fields = new Set([...Object.keys(before ?? {}), ...Object.keys(after)]);
	const changes: Change[] = [...fields]
		.map((field): Change => {
			const value = (o?: object) => (o as Record<string, unknown> | undefined)?.[field];
			return [() => field, value(before), value(after)];
		})
		.filter(([, a, b]) => typeof a !== "object" && typeof b !== "object")
		.map(([name, a, b]) => [
			name,
			typeof a === "boolean" ? a : code(a as string),
			typeof b === "boolean" ? b : code(b as string),
		]);
	return logChanges(
		client,
		guild,
		userId,
		(ul) => ul("logs.variable", { variable: variableName(variable, ul) }),
		changes
	);
}
