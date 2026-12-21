import process, { loadEnvFile } from "node:process";
import { CronJob } from "cron";
import { ensureBufferForGuild } from "@/buffer";
import type { EClient } from "@/client";
import { commandsList } from "@/commands";
import { pruneWizards } from "@/commands/schedule/create/wizard";
import { initAll } from "@/cron";
import pkg from "../../package.json" with { type: "json" };
import { catchUpEventTemplates } from "./eventUpdate";

loadEnvFile(".env");

const VERSION = pkg.version ?? "0.0.0";

export default (client: EClient): void => {
	client.on("clientReady", async () => {
		if (!client.user || !client.application || !process.env.CLIENT_ID) return;

		console.info(`${client.user.username} is online; v.${VERSION}`);
		pruneWizards(client);
		const serializedCommands = commandsList.map((command) => command.data.toJSON());

		// Register commands for all guilds concurrently
		const guilds = Array.from(client.guilds.cache.values());
		if (guilds.length === 0) {
			console.info("No data guilds found to register commands.");
			return;
		}

		console.info(`Registering commands on ${guilds.length} servers...`);
		if (process.env.NODE_ENV === "production")
			// Register global commands in production
			await client.application.commands.set(serializedCommands);

		const guildPromises = guilds.map(async (guild) => {
			try {
				if (process.env.NODE_ENV !== "production") {
					console.info(`[${guild.name}] Commands synchronisation...`);
					await guild.commands.set(serializedCommands);
					console.info(`[${guild.name}] OK (${serializedCommands.length} commands).`);
				}
				initAll(guild, client);
			} catch (error) {
				console.error(`[${guild.name}] Failure during commands registration:`, error);
			}
			// The events started while the bot was stopped still show their templates
			try {
				const edited = await catchUpEventTemplates(client, guild);
				if (edited)
					console.info(`[${guild.name}] Templates of ongoing events updated: ${edited}`);
			} catch (error) {
				console.error(`[${guild.name}] Failed to update the ongoing events:`, error);
			}
		});

		// Execute all promises in parallel
		await Promise.all(guildPromises);
		console.info("All guilds registered.");
		//create a cron job that runs every 5 minute to check all guilds
		CronJob.from({
			cronTime: "*/5 * * * *",
			onTick: async () => {
				for (const guild of client.guilds.cache.values()) {
					try {
						await ensureBufferForGuild(client, guild.id);
					} catch (err) {
						console.error(`[${guild.name}] ensureBufferForGuild error:`, err);
					}
				}
			},
			start: true,
		});
	});
};
