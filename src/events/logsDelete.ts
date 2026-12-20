import { forgetStored } from "@/banners";
import type { EClient } from "@/client";
import type { StoredBanner } from "@/interface";

/** Forget the copies of the banners in the logs once their message or their channel is deleted */
export default (client: EClient): void => {
	const forget = (guildId: string, isLost: (stored: StoredBanner) => boolean) => {
		const data = client.settings.get(guildId);
		if (data && forgetStored(data, isLost)) client.settings.set(guildId, data);
	};

	client.on("messageDelete", (message) => {
		if (message.guildId) forget(message.guildId, (s) => s.messageId === message.id);
	});

	client.on("messageDeleteBulk", (messages, channel) => {
		forget(channel.guildId, (s) => messages.has(s.messageId));
	});

	client.on("channelDelete", (channel) => {
		if (channel.isDMBased()) return;
		const { guild } = channel;
		forget(guild.id, (s) => s.channelId === channel.id);
		// Nothing can be logged there anymore
		if (client.settings.get(guild.id)?.settings?.logs === channel.id)
			client.settings.delete(guild.id, "settings.logs");
	});
};
