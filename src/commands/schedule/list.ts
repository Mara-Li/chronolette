import * as Djs from "discord.js";
import { labelCover } from "@/banners";
import { ensureBufferForGuild } from "@/buffer";
import type { EClient } from "@/client";
import {
	canManage,
	type PanelInteraction,
	panelMessage,
	replyError,
} from "@/commands/components";
import { t, tFn } from "@/localization";
import { deleteSchedule, deletionMessage } from "./cancel";
import {
	applyConfig,
	buildConfigModal,
	configValues,
	parseConfig,
	readConfigModal,
} from "./config";
import { startEdition } from "./create/wizard";
import { buildEmptyPanel, buildSchedulePanel, type PanelAction, panelId } from "./panel";
import { setScheduleActive } from "./pause";

/** Actions that only change what is displayed, hence allowed to everyone */
const NAVIGATION: PanelAction[] = ["select", "show", "previous", "next"];

/** Render a schedule, or the first one if it doesn't exist (anymore). */
function render(
	interaction: Djs.ChatInputCommandInteraction | PanelInteraction,
	client: EClient,
	scheduleId?: string | null,
	confirmDelete = false
) {
	const guild = interaction.guild!;
	const data = client.settings.get(guild.id);
	const { ul, locale } = tFn(interaction.locale, guild, data);
	const id =
		scheduleId && data?.schedules?.[scheduleId]
			? scheduleId
			: Object.keys(data?.schedules ?? {})[0];
	if (!data || !id) return panelMessage(buildEmptyPanel(ul));
	return panelMessage(
		buildSchedulePanel({
			data,
			scheduleId: id,
			ul,
			locale,
			confirmDelete,
			getCover: (label) => labelCover(guild, data, id, label),
		})
	);
}

export async function handleList(
	interaction: Djs.ChatInputCommandInteraction,
	client: EClient
) {
	const data = client.settings.get(interaction.guild!.id);
	const id = interaction.options.getString(t("common.id"));
	if (id && !data?.schedules?.[id]) {
		const { ul } = tFn(interaction.locale, interaction.guild!, data);
		return replyError(interaction, ul("error.invalidScheduleId", { scheduleId: id }));
	}
	return interaction.reply(render(interaction, client, id));
}

/** Handle the buttons, the select menu and the modal of the panel */
export async function handleListComponent(
	interaction: PanelInteraction,
	client: EClient
) {
	const guild = interaction.guild!;
	const [, action, scheduleId] = interaction.customId.split(":") as [
		string,
		PanelAction,
		string,
	];
	const data = client.settings.get(guild.id);
	const { ul, locale } = tFn(interaction.locale, guild, data);
	const ids = Object.keys(data?.schedules ?? {});
	const index = ids.indexOf(scheduleId);

	if (!NAVIGATION.includes(action)) {
		if (!(await canManage(interaction, ul))) return;
		// The panel is outdated
		if (index === -1)
			return replyError(interaction, ul("error.invalidScheduleId", { scheduleId }));
	}

	if (interaction.isModalSubmit()) return saveConfig(interaction, client, scheduleId);

	switch (action) {
		case "select":
			if (!interaction.isStringSelectMenu()) return;
			return interaction.update(render(interaction, client, interaction.values[0]));
		case "show":
			return interaction.update(render(interaction, client, scheduleId));
		case "previous":
			return interaction.update(render(interaction, client, ids[index - 1]));
		case "next":
			return interaction.update(render(interaction, client, ids[index + 1]));
		case "pause":
			setScheduleActive(guild.id, scheduleId, false, client);
			return interaction.update(render(interaction, client, scheduleId));
		case "resume":
			await interaction.deferUpdate();
			setScheduleActive(guild.id, scheduleId, true, client);
			try {
				// create the missing events now instead of waiting for the next check
				await ensureBufferForGuild(client, guild.id);
			} finally {
				await interaction.editReply(render(interaction, client, scheduleId));
			}
			return;
		case "config":
			return interaction.showModal(
				buildConfigModal(
					panelId("config", scheduleId),
					configValues(data!.schedules[scheduleId], locale),
					ul
				)
			);
		case "edit":
			if (!interaction.isButton()) return;
			return startEdition(interaction, client, data!.schedules[scheduleId]);
		case "delete":
			return interaction.update(render(interaction, client, scheduleId, true));
		case "confirm": {
			await interaction.deferUpdate();
			const failed = (await deleteSchedule(guild, scheduleId, client)) ?? 0;
			await interaction.editReply(
				render(interaction, client, ids[index + 1] ?? ids[index - 1])
			);
			return interaction.followUp({
				content: deletionMessage(ul, scheduleId, failed),
				flags: Djs.MessageFlags.Ephemeral,
			});
		}
	}
}

/** Save the modal of the settings, opened from the panel or from `/schedule edit config` */
async function saveConfig(
	interaction: Djs.ModalSubmitInteraction,
	client: EClient,
	scheduleId: string
) {
	const guild = interaction.guild!;
	const data = client.settings.get(guild.id)!;
	const { ul, locale } = tFn(interaction.locale, guild, data);
	const result = parseConfig(
		readConfigModal(interaction),
		data.schedules[scheduleId],
		ul,
		locale
	);
	if ("error" in result) return replyError(interaction, result.error);

	if (interaction.isFromMessage()) await interaction.deferUpdate();
	else await interaction.deferReply();
	try {
		if (Object.keys(result.changes).length)
			await applyConfig(guild, client, scheduleId, result.changes);
	} finally {
		await interaction.editReply(render(interaction, client, scheduleId));
	}
}
