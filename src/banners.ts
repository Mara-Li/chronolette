import type * as Djs from "discord.js";
import type { BannerSpec, EventGuildData } from "@/interface";

async function download(url: string) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return Buffer.from(await res.arrayBuffer());
}

/**
 * Content of a banner, fetched in memory only to be sent to Discord: nothing is ever written on the server.
 * The cover of a previous event is used first, as it doesn't expire, unlike the URL of the attachment.
 */
export async function readBanner(
	guildId: string,
	banner?: BannerSpec,
	cover?: string | null
) {
	if (!banner) return;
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
