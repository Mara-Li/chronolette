import * as process from "node:process";
import { loadEnvFile } from "node:process";
import * as Djs from "discord.js";
import { EClient } from "@/client";
import "uniformize";
import {
	interaction,
	join,
	onChannelCreate,
	onChannelDelete,
	onChannelUpdate,
	onGuildScheduledEventCreate,
	onLogsDelete,
	onQuit,
	ready,
} from "./events";

loadEnvFile(".env");

export const client = new EClient({
	intents: [
		Djs.GatewayIntentBits.GuildMessages,
		//Djs.GatewayIntentBits.MessageContent,
		Djs.GatewayIntentBits.Guilds,
		//Djs.GatewayIntentBits.GuildMembers,
		Djs.GatewayIntentBits.GuildScheduledEvents,
	],
	partials: [
		Djs.Partials.Channel,
		Djs.Partials.GuildMember,
		Djs.Partials.User,
		Djs.Partials.GuildScheduledEvent,
		// Without it, the deletion of a message sent before the start of the bot is ignored
		Djs.Partials.Message,
	],
});

try {
	ready(client);
	interaction(client);
	join(client);
	onQuit(client);
	onGuildScheduledEventCreate(client);
	onChannelCreate(client);
	onChannelUpdate(client);
	onChannelDelete(client);
	onLogsDelete(client);
} catch (error) {
	console.error(error);
}

client.login(process.env.DISCORD_TOKEN).then((token) => {
	console.log(`Logged in with token ${token.substring(0, 10)}...`);
});
