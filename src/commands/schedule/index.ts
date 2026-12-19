import "../../discord_ext.js";
import * as Djs from "discord.js";
import type { EClient } from "@/client";
import { handleCreate } from "@/commands/schedule/create";
import { handleList } from "@/commands/schedule/list";
import { t, tFn } from "@/localization";

/**
 * Schedule commands
 * @example /schedule create
 */

export const schedule = {
	data: new Djs.SlashCommandBuilder()
		.setNames("schedule.name")
		.setDescriptions("schedule.description")
		.setContexts(Djs.InteractionContextType.Guild)
		.setIntegrationTypes(Djs.ApplicationIntegrationType.GuildInstall)
		.setDefaultMemberPermissions(Djs.PermissionFlagsBits.ManageEvents)
		//CREATE SUBCOMMAND
		.addSubcommand((sub) =>
			sub
				.setNames("schedule.create.name")
				.setDescriptions("schedule.create.description")
				.addStringOption((s) =>
					s.setNames("bloc.name").setDescriptions("bloc.description")
				)
				.addStringOption((o) =>
					o.setNames("common.start").setDescriptions("schedule.create.start")
				)
				.addStringOption((o) =>
					o.setNames("common.len").setDescriptions("schedule.create.len.description")
				)
				.addStringOption((o) =>
					o
						.setNames("location.string.name")
						.setDescriptions("location.string.description")
						.setMaxLength(100)
				)
				.addChannelOption((o) =>
					o
						.setNames("location.vocal.name")
						.setDescriptions("location.vocal.description")
						.addChannelTypes(Djs.ChannelType.GuildVoice, Djs.ChannelType.GuildStageVoice)
				)
				.addStringOption((o) =>
					o.setNames("anchor.name").setDescriptions("anchor.description")
				)
				.addStringOption((o) =>
					o.setNames("timezone.name").setDescriptions("schedule.create.zone.name")
				)
		)
		//MANAGE SUBCOMMAND
		.addSubcommand((sub) =>
			sub
				.setNames("schedule.list.name")
				.setDescriptions("schedule.list.description")
				.addStringOption((o) =>
					o
						.setNames("common.id")
						.setDescriptions("schedule.list.id")
						.setAutocomplete(true)
				)
		),
	async autocomplete(interaction: Djs.AutocompleteInteraction, client: EClient) {
		const options = interaction.options as Djs.CommandInteractionOptionResolver;
		const focused = options.getFocused(true);
		const guildData = client.settings.get(interaction.guild!.id);
		if (!guildData) return;
		const choices: { name: string; value: string }[] = [];
		if (focused.name === t("common.id")) {
			for (const [id] of Object.entries(guildData.schedules)) {
				choices.push({ name: id, value: id });
			}
		}
		const filtered = choices.filter(
			(choice) =>
				choice.name.subText(focused.value) ||
				choice.value.subText(focused.value.removeAccents())
		);
		await interaction.respond(filtered.slice(0, 25));
	},
	async execute(interaction: Djs.ChatInputCommandInteraction, client: EClient) {
		if (!interaction.guild) return; //tbh impossible bc of setContexts but ts ...
		const subcommand = interaction.options.getSubcommand(true);

		switch (subcommand) {
			case t("schedule.create.name"): {
				return await handleCreate(interaction, client);
			}
			case t("schedule.list.name"): {
				return await handleList(interaction, client);
			}
			default: {
				const { ul } = tFn(
					interaction.locale,
					interaction.guild!,
					client.settings.get(interaction.guild!.id)!
				);
				return interaction.reply({
					flags: Djs.MessageFlags.Ephemeral,
					content: ul("error.unknownSubcommand"),
				});
			}
		}
	},
};
