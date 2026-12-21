import * as Djs from "discord.js";
import { processTemplate } from "@/buffer/templates";
import type { EClient } from "@/client";
import { COLORS, TEMPLATES, type TemplateContext } from "@/interface";
import { log } from "../logs";

/** Every template of an event, nested ones included */
const EVENT_TEMPLATES: RegExp[] = [
	TEMPLATES.date,
	TEMPLATES.count,
	...Object.values(TEMPLATES.weather),
];

/** True if the text still holds a template; `search` ignores the `lastIndex` of the regex */
export function hasTemplates(text?: string | null) {
	return !!text && EVENT_TEMPLATES.some((tpl) => text.search(tpl) !== -1);
}

/**
 * Replace the templates of the name and the description of the event. The ones computed at
 * its start are only replaced once it is ongoing, so editing a future event keeps them.
 * The event is only edited when something changed.
 * @returns true if the event was edited
 */
export async function updateEventTemplates(
	client: EClient,
	event: Djs.GuildScheduledEvent
): Promise<boolean> {
	const guild = event.guild;
	if (!guild || !client.settings.get(guild.id)?.templates) return false;
	const isOngoing = event.status === Djs.GuildScheduledEventStatus.Active;
	// shared between name and description so a random weather stays the same
	const context: TemplateContext = {};
	const description = event.description
		? await processTemplate(
				event.description,
				client,
				guild,
				isOngoing,
				TEMPLATES,
				context
			)
		: undefined;
	const name = event.name
		? await processTemplate(event.name, client, guild, isOngoing, TEMPLATES, context)
		: undefined;
	if (
		name === (event.name || undefined) &&
		description === (event.description || undefined)
	)
		return false;
	//update the event with the computed description
	try {
		await event.edit({ description, name });
	} catch (e) {
		console.error(`[${guild.id}] Failed to update the templates of ${event.id}:`, e);
		//send to log channel
		void log(client, guild, undefined, (ul) => ({
			title: ul("error.updated.title", { id: event.id }),
			lines: [
				ul("error.updated.content", { name: event.name }),
				`\`\`\`${(e as Error).message}\`\`\``,
			],
			color: COLORS.danger,
		}));
		return false;
	}
	return true;
}

/**
 * Replace the templates left in the ongoing events of the guild: the ones that started while
 * the bot was stopped were never computed.
 * @returns the number of events edited
 */
export async function catchUpEventTemplates(client: EClient, guild: Djs.Guild) {
	if (!client.settings.get(guild.id)?.templates) return 0;
	const events = await guild.scheduledEvents.fetch();
	let edited = 0;
	for (const event of events.values()) {
		if (event.status !== Djs.GuildScheduledEventStatus.Active) continue;
		if (!hasTemplates(event.name) && !hasTemplates(event.description)) continue;
		// An event refused by Discord doesn't prevent the others from being updated
		try {
			if (await updateEventTemplates(client, event)) edited++;
		} catch (err) {
			console.error(`[${guild.id}] Failed to update the templates of ${event.id}:`, err);
		}
	}
	return edited;
}

export default (client: EClient): void => {
	client.on("guildScheduledEventUpdate", async (oldEvent, newEvent) => {
		//compute the templates for the event description
		if (!newEvent.guild) return;
		if (
			(oldEvent?.status === Djs.GuildScheduledEventStatus.Scheduled &&
				newEvent.status === Djs.GuildScheduledEventStatus.Active) ||
			oldEvent?.name !== newEvent.name ||
			oldEvent?.description !== newEvent.description
		) {
			try {
				await updateEventTemplates(client, newEvent);
			} catch (err) {
				console.error(
					`[${newEvent.guild.id}] Failed to update the templates of ${newEvent.id}:`,
					err
				);
			}
		}
	});
};
