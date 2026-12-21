import type * as Djs from "discord.js";
import { processTemplate } from "@/buffer/templates";
import type { EClient } from "@/client";
import {
	type ChannelTextT,
	type LimitedMap,
	type RenameChannel,
	TEMPLATES,
	type VariableName,
} from "@/interface";

/** True if the template shows the variable; `search` ignores the `lastIndex` of the regex */
export function usesVariable(template: string, variable: VariableName) {
	const patterns = TEMPLATES[variable];
	return (patterns instanceof RegExp ? [patterns] : Object.values(patterns)).some(
		(tpl) => template.search(tpl) !== -1
	);
}

/**
 * Rename the channels and send the messages from their templates.
 * @param variable only the channels whose template shows it: the others haven't changed, so
 * their messages would be sent again and their names computed again for nothing
 */
export async function processTemplateChannels(
	guild: Djs.Guild,
	client: EClient,
	channelData?: RenameChannel,
	channelText?: ChannelTextT,
	variable?: VariableName
) {
	if (!channelData && !channelText) return;
	const entriesOrEmpty = (m?: LimitedMap<string, string>) =>
		(m ? Array.from(m.entries()) : []).filter(
			([, template]) => !variable || usesVariable(template, variable)
		);

	const renameTasks = entriesOrEmpty(channelData).map(async ([channelId, template]) => {
		try {
			const text = await processTemplate(template, client, guild, true);
			if (!text) return { channelId, ok: false, reason: "no-text" };

			const channel = guild.channels.cache.get(channelId);
			if (!channel) return { channelId, ok: false, reason: "missing-channel" };
			await channel.setName(text);
			return { channelId, ok: true };
		} catch (err) {
			console.error(`Error renaming channel ${channelId}:`, err);
			return {
				channelId,
				ok: false,
				reason: err instanceof Error ? err.message : String(err),
			};
		}
	});

	// Build tasks for sending messages
	const messageTasks = entriesOrEmpty(channelText).map(async ([channelId, template]) => {
		try {
			const text = await processTemplate(template, client, guild, true);
			if (!text) return { channelId, ok: false, reason: "no-text" };

			const channel = guild.channels.cache.get(channelId);
			if (!channel?.isTextBased())
				return { channelId, ok: false, reason: "missing-or-not-text" };

			await channel.send({ content: text });
			return { channelId, ok: true };
		} catch (err) {
			console.error(`Error sending message to channel ${channelId}:`, err);
			return {
				channelId,
				ok: false,
				reason: err instanceof Error ? err.message : String(err),
			};
		}
	});

	// Run all tasks concurrently and inspect results; don't fail-fast.
	const settled = await Promise.allSettled([...renameTasks, ...messageTasks]);

	for (const r of settled) {
		if (r.status === "rejected") {
			console.error("processTemplateChannels task rejected:", r.reason);
		} else if (r.value && r.value.ok === false) {
			console.debug?.(
				`processTemplateChannels: ${r.value.channelId} skipped: ${r.value.reason}`
			);
		}
	}
}
