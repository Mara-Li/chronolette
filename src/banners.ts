import type * as Djs from "discord.js";
import type { BannerSpec, EventGuildData, StoredBanner } from "@/interface";

async function download(url: string) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return Buffer.from(await res.arrayBuffer());
}

/** Fresh URL of a banner sent in the logs: fetching the message signs its attachments again. */
async function storedUrl(guild: Djs.Guild, stored: StoredBanner) {
	const channel = await guild.channels.fetch(stored.channelId);
	if (!channel?.isTextBased()) return;
	const message = await channel.messages.fetch(stored.messageId);
	return message.attachments.find((file) => file.name === stored.name)?.url;
}

/**
 * Content of a banner, fetched in memory only to be sent to Discord: nothing is ever written on the server.
 * Tried in order: the cover of a previous event, the copy sent in the logs, then the URL of the upload,
 * which expires after a day.
 */
export async function readBanner(
	guild: Djs.Guild,
	banner?: BannerSpec,
	cover?: string | null
) {
	if (!banner) return;
	const sources: (() => Promise<string | null | undefined>)[] = [
		async () => cover,
		async () => banner.stored && storedUrl(guild, banner.stored),
		async () => banner.url,
	];
	for (const source of sources) {
		try {
			const url = await source();
			if (url) return await download(url);
		} catch (err) {
			console.error(`[${guild.id}] Failed to get a banner:`, err);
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
