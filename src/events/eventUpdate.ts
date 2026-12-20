import * as Djs from "discord.js";
import { processTemplate } from "@/buffer/utils";
import type { EClient } from "@/client";
import type { TemplateContext } from "@/interface";
import { TEMPLATES } from "@/interface/constant";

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
			const settings = client.settings.get(newEvent.guild.id);
			if (!settings?.templates) return;
			// shared between name and description so a random weather stays the same
			const context: TemplateContext = {};
			let description = newEvent.description || undefined;
			if (description)
				description = await processTemplate(
					description,
					client,
					newEvent.guild,
					true,
					TEMPLATES,
					context
				);
			const name = newEvent.name
				? await processTemplate(
						newEvent.name,
						client,
						newEvent.guild,
						true,
						TEMPLATES,
						context
					)
				: undefined;
			//update the event with the computed description
			await newEvent.edit({
				description,
				name,
			});
		}
	});
};
