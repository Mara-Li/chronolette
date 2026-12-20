import type * as Djs from "discord.js";
import type { EClient } from "@/client";
import type { BannerSpec, CountT, EventGuildData, Templates } from "@/interface";
import { DEFAULT_ZONE } from "./interfaces/constant";

export function defaultTemplate(): Templates {
	return {
		date: {
			format: "f",
			timezone: "UTC",
			cron: "0 0 * * *",
			start: new Date().toISOString(),
			step: 86400000,
			currentValue: new Date().toISOString(),
			computeAtStart: false,
		},
		count: {
			start: 1,
			step: 1,
			decimal: 4,
			cron: "0 0 * * *",
			currentValue: 0,
			computeAtStart: false,
		},
		weather: { location: "London", computeAtStart: true, cron: undefined },
	};
}

export function getSettings(
	client: EClient,
	guild: Djs.Guild,
	interactionLocale: Djs.Locale
) {
	const defaultData: EventGuildData = {
		templates: defaultTemplate(),
		events: {},
		schedules: {},
		settings: {
			language: guild.preferredLocale ?? interactionLocale,
			futurMinBlock: 2,
			zone: DEFAULT_ZONE,
		},
	};
	return client.settings.ensure(guild!.id, defaultData) ?? defaultData;
}

/** Formats accepted by Discord for the cover of an event */
const BANNER_TYPES = ["image/png", "image/jpeg", "image/gif"];
/** Same formats, to filter the files in the modal: Discord only checks the extension there */
export const BANNER_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif"] as const;

/** Banner sent in a modal, or the name of the file if it can't be used as a cover */
export function getUploadedBanner(interaction: Djs.ModalSubmitInteraction): {
	banner?: BannerSpec;
	invalidFile?: string;
} {
	const file = interaction.fields.getUploadedFiles("image", false)?.first();
	if (!file) return {};
	const { url, contentType, width } = file;
	const type = contentType?.split(";")[0].trim().toLowerCase();
	// Discord only gives a width to the files it can read as an image
	if (!type || !BANNER_TYPES.includes(type) || !width) return { invalidFile: file.name };
	return { banner: { url, contentType } };
}

/**
 * Value of a record keyed by a text of the user, like a label: the keys inherited from
 * `Object` ("constructor", "toString"…) are not entries of the record.
 */
export function ownEntry<T>(record: Record<string, T> | undefined, key: string) {
	return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

const guildLocks = new Map<string, Promise<unknown>>();

/**
 * Run `task` once the previous tasks of the guild are over, so that two long operations on
 * its schedules (filling the buffer, committing a wizard, applying settings, deleting) never
 * overlap. The task must not wait for another locked task of the same guild.
 */
export function withGuildLock<T>(guildId: string, task: () => Promise<T>): Promise<T> {
	const previous = guildLocks.get(guildId) ?? Promise.resolve();
	const run = previous.then(task);
	const tail = run.then(
		() => undefined,
		() => undefined
	);
	guildLocks.set(guildId, tail);
	void tail.then(() => {
		if (guildLocks.get(guildId) === tail) guildLocks.delete(guildId);
	});
	return run;
}

/**
 * Change the data of a guild from its current value: the read and the write happen without
 * waiting, so a change made by someone else meanwhile is never overwritten.
 * @returns The saved data, or undefined if the guild has none
 */
export function updateGuild(
	client: EClient,
	guildId: string,
	change: (data: EventGuildData) => void
) {
	const data = client.settings.get(guildId);
	if (!data) return;
	change(data);
	client.settings.set(guildId, data);
	return data;
}

/** Short and stable fingerprint of a value, to detect that it changed since a message was sent */
export function fingerprint(value: unknown) {
	const json = JSON.stringify(value) ?? "";
	let hash = 5381;
	for (let i = 0; i < json.length; i++)
		hash = ((hash << 5) + hash + json.charCodeAt(i)) | 0;
	return (hash >>> 0).toString(36);
}

/** Most digits kept after the decimal point: a number has no more precision anyway */
export const MAX_DECIMALS = 15;

/** Number of decimals usable by `toFixed`, even if an invalid one was saved */
export function decimals(count: Pick<CountT, "decimal">) {
	const value = Math.trunc(Number(count.decimal ?? 0));
	return Number.isFinite(value) ? Math.min(Math.max(value, 0), MAX_DECIMALS) : 0;
}
