import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import * as path from "node:path";
import type * as Djs from "discord.js";
import type { BannerSpec, EventGuildData } from "@/interface";

const guildFolder = (guildId: string) => path.resolve("data", "banners", guildId);

async function download(url: string) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return Buffer.from(await res.arrayBuffer());
}

/**
 * Save the banners on the disk, as the URL of the files sent on Discord expires.
 * A banner that can't be saved is kept as is.
 * @param getCover Gives another URL for a label, in case the first one has expired
 */
export async function storeBanners(
	guildId: string,
	banners: Record<string, BannerSpec>,
	getCover?: (label: string) => string | undefined
) {
	const stored: Record<string, BannerSpec> = {};
	for (const [label, banner] of Object.entries(banners)) {
		stored[label] = banner;
		if (banner.file) continue;
		try {
			const content = await download(banner.url).catch((err) => {
				const cover = getCover?.(label);
				if (!cover) throw err;
				return download(cover);
			});
			const file = createHash("sha256").update(content).digest("hex");
			await mkdir(guildFolder(guildId), { recursive: true });
			await writeFile(path.join(guildFolder(guildId), file), content);
			stored[label] = { ...banner, file };
		} catch (err) {
			console.error(`[${guildId}] Failed to save the banner of "${label}":`, err);
		}
	}
	return stored;
}

/** Content of a banner: the saved file, else the cover of a previous event, else its URL. */
export async function readBanner(
	guildId: string,
	banner?: BannerSpec,
	cover?: string | null
) {
	if (!banner) return;
	if (banner.file) {
		try {
			return await readFile(path.join(guildFolder(guildId), banner.file));
		} catch (err) {
			console.error(`[${guildId}] Missing banner file ${banner.file}:`, err);
		}
	}
	for (const url of [cover, banner.url]) {
		if (!url) continue;
		try {
			return await download(url);
		} catch (err) {
			console.error(`[${guildId}] Failed to download a banner:`, err);
		}
	}
	// An event without banner is better than no event at all
}

/** Delete the saved banners that no schedule uses anymore */
export async function pruneBanners(guildId: string, data?: EventGuildData) {
	const used = new Set(
		Object.values(data?.schedules ?? {}).flatMap((s) =>
			Object.values(s.banners ?? {}).map((banner) => banner.file)
		)
	);
	const files = await readdir(guildFolder(guildId)).catch(() => [] as string[]);
	for (const file of files)
		if (!used.has(file)) await rm(path.join(guildFolder(guildId), file), { force: true });
}

/** Cover of an event already created for this label: unlike the attachments, it never expires. */
export function labelCover(
	guild: Djs.Guild,
	data: EventGuildData,
	scheduleId: string,
	label: string
) {
	for (const ev of Object.values(data.events ?? {})) {
		if (ev.scheduleId !== scheduleId || ev.label !== label || !ev.discordEventId)
			continue;
		const event = guild.scheduledEvents.cache.get(ev.discordEventId);
		const cover = event?.coverImageURL({ size: 1024 });
		if (cover) return cover;
	}
}
