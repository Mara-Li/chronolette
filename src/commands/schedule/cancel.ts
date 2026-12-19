import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { pruneBanners } from "@/banners";
import type { EClient } from "@/client";
import { getSettings } from "@/utils";
import { deleteDiscordEvent } from "./events";

/**
 * Delete a schedule with its events.
 * @returns The number of events still on Discord, or undefined if there is no such schedule
 */
export async function deleteSchedule(
	guild: Djs.Guild,
	scheduleId: string,
	client: EClient
) {
	const g = getSettings(client, guild, Djs.Locale.EnglishUS);
	if (!g?.schedules[scheduleId]) return;
	let failed = 0;

	delete g.schedules[scheduleId];

	for (const k of Object.keys(g.events)) {
		const key = k as keyof typeof g.events;
		const event = g.events[key];
		// Only touch events that belong to the targeted scheduleId
		if (event.scheduleId !== scheduleId) continue;

		// If the event was created on Discord, delete only that one
		if (event.discordEventId && !(await deleteDiscordEvent(guild, event.discordEventId)))
			failed++;

		// Remove the event from local data
		delete g.events[key];
	}

	client.settings.set(guild.id, g);
	await pruneBanners(guild.id, g);
	return failed;
}

/** Result of the deletion of a schedule, with the events that could not be deleted */
export function deletionMessage(ul: TFunction, scheduleId: string, failed: number) {
	if (!failed) return ul("cancel.success", { scheduleId });
	return `${ul("cancel.partial", { scheduleId })}\n${ul("cancel.failed", { count: failed })}`;
}
