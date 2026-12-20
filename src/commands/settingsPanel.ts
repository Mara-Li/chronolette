import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { IANAZone } from "luxon";
import type { EClient } from "@/client";
import {
	button,
	buttonRow,
	COLORS,
	canManage,
	type PanelInteraction,
	panelMessage,
	replyError,
	separator,
	text,
} from "@/commands/components";
import type { EventGuildData } from "@/interface";
import { DEFAULT_ZONE } from "@/interface/constant";
import { tFn } from "@/localization";
import { type Change, code, logChanges } from "@/logs";
import { getSettings } from "@/utils";

/** Prefix of every component of the panel: `settings:<action>` */
export const SETTINGS_PREFIX = "settings";
/** Discord allows at most 100 scheduled events by server */
export const MAX_BUFFER = 100;

export const LANGUAGES = [
	{ name: "English", value: Djs.Locale.EnglishUS },
	{ name: "Français", value: Djs.Locale.French },
];

const bufferSize = (data: EventGuildData) => data.settings?.futurMinBlock ?? 2;
const zone = (data: EventGuildData) => data.settings?.zone ?? DEFAULT_ZONE;

export function buildSettingsPanel(data: EventGuildData, ul: TFunction, locale: string) {
	const rename = !!data.settings?.autoRenameChannel;
	const language = locale.startsWith("fr") ? Djs.Locale.French : Djs.Locale.EnglishUS;
	const container = new Djs.ContainerBuilder()
		.setAccentColor(COLORS.info)
		.addTextDisplayComponents(
			text(`## ${ul("globalSettings.panel.title")}`),
			text(
				`**${ul("globalSettings.panel.timezone")}**\n\`${zone(data)}\`\n\n**${ul("globalSettings.panel.buffer")}**\n${bufferSize(data)}\n\n**${ul("globalSettings.panel.logs")}**\n${data.settings?.logs ? `<#${data.settings.logs}>` : ul("common.not_set")}`
			)
		)
		.addActionRowComponents(
			buttonRow(button(`${SETTINGS_PREFIX}:edit`, ul("wizard.modify")).setEmoji("✏️"))
		)
		.addSeparatorComponents(separator())
		.addSectionComponents(
			new Djs.SectionBuilder()
				.addTextDisplayComponents(
					text(
						`**${ul("globalSettings.panel.rename")}**\n${rename ? `🟢 ${ul("common.enabled")}` : `⚪ ${ul("common.disabled")}`}`
					)
				)
				.setButtonAccessory(
					button(
						`${SETTINGS_PREFIX}:${rename ? "renameOff" : "renameOn"}`,
						ul(rename ? "common.disable" : "common.enable")
					)
				)
		)
		.addSeparatorComponents(separator())
		.addTextDisplayComponents(text(`**${ul("globalSettings.panel.language")}**`))
		.addActionRowComponents(
			new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(
				new Djs.StringSelectMenuBuilder()
					.setCustomId(`${SETTINGS_PREFIX}:language`)
					.addOptions(
						LANGUAGES.map(({ name, value }) => ({
							label: name,
							value,
							default: value === language,
						}))
					)
			)
		);
	return [container];
}

function buildSettingsModal(data: EventGuildData, ul: TFunction) {
	return new Djs.ModalBuilder()
		.setCustomId(`${SETTINGS_PREFIX}:save`)
		.setTitle(ul("globalSettings.panel.title"))
		.addLabelComponents(
			new Djs.LabelBuilder()
				.setLabel(ul("globalSettings.panel.timezone"))
				.setDescription(ul("timezone.description"))
				.setTextInputComponent((input) =>
					input
						.setCustomId("zone")
						.setStyle(Djs.TextInputStyle.Short)
						.setMaxLength(100)
						.setValue(zone(data))
				),
			new Djs.LabelBuilder()
				.setLabel(ul("globalSettings.panel.buffer"))
				.setDescription(ul("globalSettings.minFuturBlock.description"))
				.setTextInputComponent((input) =>
					input
						.setCustomId("buffer")
						.setStyle(Djs.TextInputStyle.Short)
						.setMaxLength(3)
						.setValue(`${bufferSize(data)}`)
				)
		);
}

export async function handleSettings(interaction: PanelInteraction, client: EClient) {
	const guild = interaction.guild!;
	const data = getSettings(client, guild, interaction.locale);
	const { ul } = tFn(interaction.locale, guild, data);
	if (!(await canManage(interaction, ul))) return;

	const [, action] = interaction.customId.split(":");
	const before = data.settings;
	const changes: Change[] = [];
	if (interaction.isModalSubmit()) {
		const tz = interaction.fields.getTextInputValue("zone").trim();
		const buffer = Number(interaction.fields.getTextInputValue("buffer"));
		if (!IANAZone.isValidZone(tz))
			return replyError(interaction, ul("error.invalidTimezone", { tz }));
		if (!Number.isInteger(buffer) || buffer < 1 || buffer > MAX_BUFFER)
			return replyError(interaction, ul("error.invalidBuffer", { max: MAX_BUFFER }));
		client.settings.set(guild.id, tz, "settings.zone");
		client.settings.set(guild.id, buffer, "settings.futurMinBlock");
		changes.push(
			[(ul) => ul("globalSettings.panel.timezone"), code(zone(data)), code(tz)],
			[(ul) => ul("globalSettings.panel.buffer"), bufferSize(data), buffer]
		);
	} else if (interaction.isStringSelectMenu()) {
		const language = interaction.values[0] as Djs.Locale;
		client.settings.set(guild.id, language, "settings.language");
		changes.push([
			(ul) => ul("globalSettings.panel.language"),
			before?.language,
			language,
		]);
	} else if (action === "edit") {
		return interaction.showModal(buildSettingsModal(data, ul));
	} else {
		const rename = action === "renameOn";
		client.settings.set(guild.id, rename, "settings.autoRenameChannel");
		changes.push([
			(ul) => ul("globalSettings.panel.rename"),
			!!before?.autoRenameChannel,
			rename,
		]);
	}
	void logChanges(
		client,
		guild,
		interaction.user.id,
		(ul) => ul("logs.settings"),
		changes
	);
	if (interaction.isModalSubmit() && !interaction.isFromMessage()) return;

	// Read again: the language may have changed
	const updated = client.settings.get(guild.id)!;
	const translation = tFn(interaction.locale, guild, updated);
	await interaction.update(
		panelMessage(buildSettingsPanel(updated, translation.ul, translation.locale))
	);
}
