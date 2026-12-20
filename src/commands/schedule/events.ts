import * as Djs from "discord.js";
import { DateTime } from "luxon";
import { computeInitialBlockIndex } from "@/buffer/utils";
import type { EClient } from "@/client";
import type { EventGuildData, EventKey, EventRow } from "@/interface";
import { updateGuild } from "@/utils";

/** Events of a schedule that are created, but not started yet */
export function futureEvents(data: EventGuildData, scheduleId: string) {
	const now = DateTime.now();
	return (Object.entries(data.events ?? {}) as [EventKey, EventRow][]).filter(
		([, ev]) =>
			ev.scheduleId === scheduleId &&
			ev.status === "created" &&
			DateTime.fromISO(ev.start.iso, { zone: ev.start.zone }) > now
	);
}

/** Delete an event on Discord; return false if it is still there. */
export async function deleteDiscordEvent(guild: Djs.Guild, eventId: string) {
	try {
		await guild.scheduledEvents.delete(eventId);
		return true;
	} catch (err) {
		// Already over, or deleted by someone else
		if (
			err instanceof Djs.DiscordAPIError &&
			err.code === Djs.RESTJSONErrorCodes.UnknownGuildScheduledEvent
		)
			return true;
		console.error(`[${guild.id}] Failed to delete the event ${eventId}:`, err);
		return false;
	}
}

/**
 * Delete the future events of a schedule on Discord, then forget them in the saved data.
 * The events that Discord refused to delete are kept, so they are not duplicated. Then the
 * change is aborted: the schedule is unchanged, so the next check of the buffer creates again
 * the events deleted, from the current block.
 * @returns The number of events still on Discord
 */
export async function deleteFutureEvents(
	client: EClient,
	guild: Djs.Guild,
	scheduleId: string
) {
	const data = client.settings.get(guild.id);
	if (!data) return 0;
	const deleted: EventKey[] = [];
	let failed = 0;
	for (const [key, ev] of futureEvents(data, scheduleId)) {
		if (!ev.discordEventId || (await deleteDiscordEvent(guild, ev.discordEventId)))
			deleted.push(key);
		else failed++;
	}
	if (deleted.length)
		updateGuild(client, guild.id, (g) => {
			for (const key of deleted) delete g.events[key];
			const s = g.schedules[scheduleId];
			// Only moved back to the current block: the ones already over are not created again,
			// and the existing events are skipped
			if (failed && s)
				s.nextBlockIndex = Math.min(
					s.nextBlockIndex,
					computeInitialBlockIndex(s.anchorISO, s.blockMs, s.start.zone, s.start.hhmm)
				);
		});
	return failed;
}
