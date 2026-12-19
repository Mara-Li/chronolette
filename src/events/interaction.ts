import type * as Djs from "discord.js";
import type { EClient } from "@/client";
import { autoCompleteCommands, commandsList } from "@/commands";
import { type PanelInteraction, replyError } from "@/commands/components";
import { CANCEL_PREFIX, handleCancelAll } from "@/commands/schedule/cancel";
import { WIZARD_PREFIX } from "@/commands/schedule/create/view";
import { handleWizard } from "@/commands/schedule/create/wizard";
import { handleListComponent } from "@/commands/schedule/list";
import { PANEL_PREFIX } from "@/commands/schedule/panel";
import { handleSettings, SETTINGS_PREFIX } from "@/commands/settingsPanel";
import { handleVariables, VARIABLES_PREFIX } from "@/commands/template/panel";
import { tFn } from "@/localization";

/** Handlers of the buttons, menus and modals, by the first part of their custom id */
const COMPONENTS: Record<
	string,
	(interaction: PanelInteraction, client: EClient) => Promise<unknown>
> = {
	[CANCEL_PREFIX]: handleCancelAll,
	[PANEL_PREFIX]: handleListComponent,
	[SETTINGS_PREFIX]: handleSettings,
	[VARIABLES_PREFIX]: handleVariables,
	[WIZARD_PREFIX]: handleWizard,
};

export default (client: EClient): void => {
	client.on("interactionCreate", async (interaction: Djs.BaseInteraction) => {
		if (interaction.isChatInputCommand()) {
			const command = commandsList.find(
				(cmd) => cmd.data.name === interaction.commandName
			);
			if (!command) return;
			try {
				await command.execute(interaction, client);
			} catch (error) {
				await reportError(interaction, client, error);
			}
		} else if (
			interaction.isButton() ||
			interaction.isStringSelectMenu() ||
			interaction.isModalSubmit()
		) {
			const [prefix] = interaction.customId.split(":");
			if (!interaction.guild || !Object.hasOwn(COMPONENTS, prefix)) return;
			try {
				await COMPONENTS[prefix](interaction, client);
			} catch (error) {
				await reportError(interaction, client, error);
			}
		} else if (interaction.isAutocomplete()) {
			const autocompleteInteraction = interaction as Djs.AutocompleteInteraction;
			const command = autoCompleteCommands.find(
				(cmd) => cmd.data.name === autocompleteInteraction.commandName
			);
			if (!command) return;
			await command.autocomplete(autocompleteInteraction, client);
		}
	});
};

async function reportError(
	interaction: Djs.ChatInputCommandInteraction | PanelInteraction,
	client: EClient,
	error: unknown
) {
	console.error(`[${interaction.guild?.name}] interaction error:`, error);
	if (!interaction.guild) return;
	const { ul } = tFn(
		interaction.locale,
		interaction.guild,
		client.settings.get(interaction.guild.id)
	);
	const message = error instanceof Error ? error.message : String(error);
	await replyError(interaction, ul("error.unknown", { error: message })).catch(
		console.error
	);
}
