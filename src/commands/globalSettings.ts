import "../discord_ext.js";
import * as Djs from "discord.js";
import { IANAZone } from "luxon";
import type { EClient } from "@/client";
import { panelMessage, replyError } from "@/commands/components";
import type { Change } from "@/interface";
import { LANGUAGES, LOGS_PERMISSIONS, MAX_BUFFER } from "@/interface/constant";
import { ln, t, tFn } from "@/localization";
import { channelMention, code, logChanges } from "@/logs";
import { getSettings } from "@/utils";
import { buildSettingsPanel } from "./settingsPanel";

export const globalSettings = {
	data: new Djs.SlashCommandBuilder()
		.setNames("globalSettings.settings")
		.setDescriptions("globalSettings.description")
		.setContexts(Djs.InteractionContextType.Guild)
		.setIntegrationTypes(Djs.ApplicationIntegrationType.GuildInstall)
		.setDefaultMemberPermissions(Djs.PermissionFlagsBits.ManageEvents)
		.addSubcommand((sub) =>
			sub
				.setNames("globalSettings.display.name")
				.setDescriptions("globalSettings.display.description")
		)
		.addSubcommand((sub) =>
			sub
				.setNames("timezone.name")
				.setDescriptions("timezone.description")
				.addStringOption((opt) =>
					opt
						.setNames("timezone.name")
						.setDescriptions("timezone.description")
						.setRequired(true)
				)
		)
		.addSubcommand((sub) =>
			sub
				.setNames("globalSettings.language.name")
				.setDescriptions("globalSettings.language.description")
				.addStringOption((opt) =>
					opt
						.setNames("globalSettings.language.name")
						.setDescriptions("globalSettings.language.description")
						.setRequired(true)
						.addChoices(...LANGUAGES)
				)
		)
		.addSubcommand((sub) =>
			sub
				.setNames("globalSettings.minFuturBlock.name")
				.setDescriptions("globalSettings.minFuturBlock.description")
				.addIntegerOption((opt) =>
					opt
						.setNames("common.value")
						.setDescriptions("globalSettings.minFuturBlock.description")
						.setRequired(true)
						.setMinValue(1)
						.setMaxValue(MAX_BUFFER)
				)
		)
		.addSubcommand((sub) =>
			sub
				.setNames("globalSettings.autorename.name")
				.setDescriptions("globalSettings.autorename.description")
				.addBooleanOption((opt) =>
					opt
						.setNames("template.pause.name")
						.setDescriptions("globalSettings.autorename.switch")
						.setRequired(true)
				)
		)
		.addSubcommand((sub) =>
			sub
				.setNames("globalSettings.logs.name")
				.setDescriptions("globalSettings.logs.description")
				.addChannelOption((opt) =>
					opt
						.setNames("common.channel")
						.setDescriptions("globalSettings.logs.channel")
						.addChannelTypes(Djs.ChannelType.GuildText)
				)
		),
	async execute(interaction: Djs.ChatInputCommandInteraction, client: EClient) {
		const subcommand = interaction.options.getSubcommand();

		if (!interaction.guild) return;
		const data = getSettings(client, interaction.guild, interaction.locale);
		const { ul, locale } = tFn(interaction.locale, interaction.guild, data);
		if (subcommand === t("globalSettings.display.name"))
			return interaction.reply(panelMessage(buildSettingsPanel(data, ul, locale)));
		if (subcommand === t("timezone.name")) {
			const timezone = interaction.options.getString(t("timezone.name"), true);
			if (!IANAZone.isValidZone(timezone))
				return replyError(interaction, ul("error.invalidTimezone", { tz: timezone }));
			client.settings.set(interaction.guild.id, timezone, "settings.zone");
			void logSettings(interaction, client, [
				[
					(ul) => ul("globalSettings.panel.timezone"),
					code(data.settings?.zone),
					code(timezone),
				],
			]);
			return interaction.reply(ul("globalSettings.timezone.set", { tz: timezone }));
		}
		if (subcommand === t("globalSettings.language.name")) {
			const language = interaction.options.getString(
				t("globalSettings.language.name"),
				true
			) as Djs.Locale;
			client.settings.set(interaction.guild.id, language, "settings.language");
			void logSettings(interaction, client, [
				[(ul) => ul("globalSettings.panel.language"), data.settings?.language, language],
			]);
			const ul = ln(language);
			return interaction.reply(ul("globalSettings.language.set", { lang: language }));
		}
		if (subcommand === t("globalSettings.minFuturBlock.name")) {
			const minFuturBlock = interaction.options.getInteger(t("common.value"), true);
			client.settings.set(interaction.guild.id, minFuturBlock, "settings.futurMinBlock");
			void logSettings(interaction, client, [
				[
					(ul) => ul("globalSettings.panel.buffer"),
					data.settings?.futurMinBlock,
					minFuturBlock,
				],
			]);

			return interaction.reply(
				ul("globalSettings.minFuturBlock.set", { futurMinBlock: minFuturBlock })
			);
		}
		if (subcommand === t("globalSettings.autorename.name")) {
			const autoRenameChannel = interaction.options.getBoolean(
				t("template.pause.name"),
				true
			);
			client.settings.set(
				interaction.guild.id,
				autoRenameChannel,
				"settings.autoRenameChannel"
			);
			void logSettings(interaction, client, [
				[
					(ul) => ul("globalSettings.panel.rename"),
					!!data.settings?.autoRenameChannel,
					autoRenameChannel,
				],
			]);
			return interaction.reply(
				ul("globalSettings.autorename.set", {
					status: autoRenameChannel ? ul("common.enabled") : ul("common.disabled"),
				})
			);
		}
		if (subcommand === t("globalSettings.logs.name"))
			return setLogs(interaction, client, data.settings?.logs);
	},
};

function logSettings(
	interaction: Djs.ChatInputCommandInteraction,
	client: EClient,
	changes: Change[]
) {
	return logChanges(
		client,
		interaction.guild!,
		interaction.user.id,
		(ul) => ul("logs.settings"),
		changes
	);
}

/** Set the channel of the logs, or disable them without channel */
async function setLogs(
	interaction: Djs.ChatInputCommandInteraction,
	client: EClient,
	previous?: string
) {
	const guild = interaction.guild!;
	const { ul } = tFn(interaction.locale, guild, client.settings.get(guild.id));
	const channel = interaction.options.getChannel(t("common.channel"), false, [
		Djs.ChannelType.GuildText,
	]);
	const change: Change[] = [
		[
			(ul) => ul("globalSettings.panel.logs"),
			channelMention(previous),
			channelMention(channel?.id),
		],
	];
	if (!channel) {
		// Sending the log may take longer than Discord waits for an answer
		await interaction.deferReply();
		// Logged before, as there is no channel anymore afterwards
		await logSettings(interaction, client, change);
		client.settings.delete(guild.id, "settings.logs");
		return interaction.editReply(ul("globalSettings.logs.disabled"));
	}
	const me = guild.members.me ?? (await guild.members.fetchMe());
	const missing = channel
		.permissionsFor(me)
		.missing(LOGS_PERMISSIONS)
		.map((permission) => `\`${permission}\``);
	if (missing.length)
		return replyError(
			interaction,
			ul("globalSettings.logs.missingPermissions", {
				channel: channel.id,
				permissions: missing.join(", "),
			})
		);
	// The logs show the changes of every member: only one who can post there chooses it
	const member = await guild.members.fetch(interaction.user.id);
	if (
		!channel
			.permissionsFor(member)
			.has([Djs.PermissionFlagsBits.ViewChannel, Djs.PermissionFlagsBits.SendMessages])
	)
		return replyError(
			interaction,
			ul("globalSettings.logs.memberCannotSend", { channel: channel.id })
		);
	client.settings.set(guild.id, channel.id, "settings.logs");
	void logSettings(interaction, client, change);
	return interaction.reply(ul("globalSettings.logs.set", { channel: channel.id }));
}
