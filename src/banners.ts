import * as Djs from "discord.js";
import type { BannerSpec, EventGuildData, StoredBanner } from "@/interface";

async function download(url: string) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return Buffer.from(await res.arrayBuffer());
}

/** Discord confirms that the channel or the message doesn't exist (anymore) */
function isUnknown(err: unknown) {
	return (
		err instanceof Djs.DiscordAPIError &&
		(err.code === Djs.RESTJSONErrorCodes.UnknownChannel ||
			err.code === Djs.RESTJSONErrorCodes.UnknownMessage)
	);
}

/**
 * Fresh URL of a banner sent in the logs: fetching the message signs its attachments again.
 * @param onLost Called when the copy can't be found, but not on a temporary failure
 */
async function storedUrl(guild: Djs.Guild, stored: StoredBanner, onLost?: () => void) {
	try {
		const channel = await guild.channels.fetch(stored.channelId);
		const message = channel?.isTextBased()
			? // Forced: a message kept in the cache keeps its expired URLs
				await channel.messages.fetch({ message: stored.messageId, force: true })
			: undefined;
		const url = message?.attachments.find((file) => file.name === stored.name)?.url;
		if (!url) onLost?.();
		return url;
	} catch (err) {
		if (isUnknown(err)) onLost?.();
		throw err;
	}
}

/**
 * Remove the references to the copies of the banners that are lost, without saving `data`.
 * @returns Whether a reference was removed
 */
export function forgetStored(
	data: EventGuildData,
	isLost: (stored: StoredBanner) => boolean
) {
	let changed = false;
	for (const s of Object.values(data.schedules ?? {}))
		for (const banner of Object.values(s.banners ?? {}))
			if (banner.stored && isLost(banner.stored)) {
				delete banner.stored;
				changed = true;
			}
	return changed;
}

/**
 * Content of a banner, fetched in memory only to be sent to Discord: nothing is ever written on the server.
 * Tried in order: the cover of a previous event, the copy sent in the logs, then the URL of the upload,
 * which expires after a day. A copy that can't be found anymore is removed from `banner`.
 */
export async function readBanner(
	guild: Djs.Guild,
	banner?: BannerSpec,
	cover?: string | null
) {
	if (!banner) return;
	const sources: (() => Promise<string | null | undefined>)[] = [
		async () => cover,
		// A copy that can't be found is forgotten: the caller saves the banner afterwards
		async () =>
			banner.stored &&
			storedUrl(guild, banner.stored, () => {
				delete banner.stored;
			}),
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

/**
 * Cover of an event already created for this label: unlike the attachments, it never expires.
 * Only the events made from `banner` count: a replaced banner must not bring the old image back.
 * The events created before this was recorded are assumed to use it.
 */
export function labelCover(
	guild: Djs.Guild,
	data: EventGuildData,
	scheduleId: string,
	label: string,
	banner?: BannerSpec
) {
	if (!banner) return;
	for (const ev of Object.values(data.events ?? {})) {
		if (ev.scheduleId !== scheduleId || ev.label !== label || !ev.discordEventId)
			continue;
		if (ev.bannerUrl !== undefined && ev.bannerUrl !== banner.url) continue;
		const event = guild.scheduledEvents.cache.get(ev.discordEventId);
		const cover = event?.coverImageURL({ size: 1024 });
		if (cover) return cover;
	}
}
