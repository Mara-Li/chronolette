import * as Djs from "discord.js";
import { DateTime } from "luxon";
import type { EventGuildData, EventKey, EventRow } from "@/interface";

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

/** Delete the future events of a schedule on Discord and from `data`, without saving it. */
export async function deleteFutureEvents(
	guild: Djs.Guild,
	data: EventGuildData,
	scheduleId: string
) {
	for (const [key, ev] of futureEvents(data, scheduleId)) {
		if (ev.discordEventId) await deleteDiscordEvent(guild, ev.discordEventId);
		delete data.events[key];
	}
}
