import type * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { adoptOngoing } from "@/buffer";
import type { EClient } from "@/client";
import type { EventKey } from "@/interface";
import { updateGuild, withGuildLock } from "@/utils";
import { deleteDiscordEvent } from "./events";

/**
 * Delete a schedule with its events. The events that Discord refused to delete stay in the
 * data: their deletion is tried again with each check of the buffer.
 * @returns The number of events still on Discord, or undefined if there is no such schedule
 */
export function deleteSchedule(guild: Djs.Guild, scheduleId: string, client: EClient) {
	return withGuildLock(guild.id, () => deleteLocked(guild, scheduleId, client));
}

/**
 * Delete several schedules at once: the buffer can't create events for the ones left while
 * the others are deleted.
 * @param onDeleted Called after each deletion, with its result
 */
export function deleteSchedules(
	guild: Djs.Guild,
	ids: string[],
	client: EClient,
	onDeleted: (scheduleId: string, failed: number) => Promise<unknown>
) {
	return withGuildLock(guild.id, async () => {
		for (const id of ids) {
			const failed = await deleteLocked(guild, id, client);
			if (failed !== undefined) await onDeleted(id, failed);
		}
	});
}

/** Same as `deleteSchedule`, once the lock of the guild is held */
async function deleteLocked(guild: Djs.Guild, scheduleId: string, client: EClient) {
	const s = client.settings.get(guild.id)?.schedules?.[scheduleId];
	if (!s) return;
	let failed = 0;
	// The event of the ongoing block asked before a restart may exist without its row: its row
	// is saved first, so that it is deleted with the others
	if (s.ongoingRequest)
		await adoptOngoing(client, guild, s).catch((err) => {
			console.error(
				`[${guild.id}] Failed to look for the ongoing event of ${scheduleId}:`,
				err
			);
			failed++;
		});
	const g = client.settings.get(guild.id)!;
	const deleted: EventKey[] = [];

	for (const [key, event] of Object.entries(g.events ?? {}) as [
		EventKey,
		(typeof g.events)[EventKey],
	][]) {
		// Only touch events that belong to the targeted scheduleId
		if (event.scheduleId !== scheduleId) continue;
		// If the event was created on Discord, delete only that one
		if (event.discordEventId && !(await deleteDiscordEvent(guild, event.discordEventId)))
			failed++;
		else deleted.push(key);
	}

	updateGuild(client, guild.id, (data) => {
		delete data.schedules[scheduleId];
		for (const key of deleted) delete data.events[key];
	});
	return failed;
}

/** Result of the deletion of a schedule, with the events that could not be deleted */
export function deletionMessage(ul: TFunction, scheduleId: string, failed: number) {
	if (!failed) return ul("cancel.success", { scheduleId });
	return `${ul("cancel.partial", { scheduleId })}\n${ul("cancel.failed", { count: failed })}`;
}
