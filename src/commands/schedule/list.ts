import * as Djs from "discord.js";
import { labelCover } from "@/banners";
import { ensureBufferForGuild } from "@/buffer";
import type { EClient } from "@/client";
import {
	COLORS,
	canManage,
	type PanelInteraction,
	panelMessage,
	replyError,
} from "@/commands/components";
import { t, tFn } from "@/localization";
import { log } from "@/logs";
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

/** Actions that only change what is displayed, hence allowed to everyone */
const NAVIGATION: PanelAction[] = ["select", "show"];
/** Actions on every schedule, whichever is displayed */
const ALL: PanelAction[] = ["pauseAll", "resumeAll", "deleteAll", "confirmAll"];

/** Render a schedule, or the first one if it doesn't exist (anymore). */
function render(
	interaction: Djs.ChatInputCommandInteraction | PanelInteraction,
	client: EClient,
	scheduleId: string | null | undefined,
	isSingle: boolean,
	confirmDelete?: "one" | "all"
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
			isSingle,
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
	return interaction.reply(render(interaction, client, id, !!id));
}

/** Handle the buttons, the select menu and the modal of the panel */
export async function handleListComponent(
	interaction: PanelInteraction,
	client: EClient
) {
	const guild = interaction.guild!;
	const [, action, scheduleId, scope] = interaction.customId.split(":") as [
		string,
		PanelAction,
		string,
		string | undefined,
	];
	const isSingle = scope === "single";
	const user = interaction.user.id;
	const show = (id?: string, confirmDelete?: "one" | "all") =>
		render(interaction, client, id, isSingle, confirmDelete);
	const data = client.settings.get(guild.id);
	const { ul, locale } = tFn(interaction.locale, guild, data);
	const ids = Object.keys(data?.schedules ?? {});
	const index = ids.indexOf(scheduleId);

	if (!NAVIGATION.includes(action)) {
		if (!(await canManage(interaction, ul))) return;
		// The panel is outdated
		if (index === -1 && !ALL.includes(action))
			return replyError(interaction, ul("error.invalidScheduleId", { scheduleId }));
	}

	if (interaction.isModalSubmit())
		return saveConfig(interaction, client, scheduleId, isSingle);

	switch (action) {
		case "select":
			if (!interaction.isStringSelectMenu()) return;
			return interaction.update(show(interaction.values[0]));
		case "show":
			return interaction.update(show(scheduleId));
		case "pause":
		case "pauseAll":
			setActive(client, guild, action === "pause" ? [scheduleId] : ids, false, user);
			return interaction.update(show(scheduleId));
		case "resume":
		case "resumeAll":
			await interaction.deferUpdate();
			setActive(client, guild, action === "resume" ? [scheduleId] : ids, true, user);
			try {
				// create the missing events now instead of waiting for the next check
				await ensureBufferForGuild(client, guild.id);
			} finally {
				await interaction.editReply(show(scheduleId));
			}
			return;
		case "config":
			return interaction.showModal(
				buildConfigModal(
					panelId("config", scheduleId, isSingle),
					configValues(data!.schedules[scheduleId], locale),
					ul
				)
			);
		case "edit":
			if (!interaction.isButton()) return;
			return startEdition(interaction, client, data!.schedules[scheduleId]);
		case "delete":
			return interaction.update(show(scheduleId, "one"));
		case "confirm": {
			await interaction.deferUpdate();
			const failed = await remove(guild, scheduleId, client, user);
			await interaction.editReply(show(ids[index + 1] ?? ids[index - 1]));
			return interaction.followUp({
				content: deletionMessage(ul, scheduleId, failed),
				flags: Djs.MessageFlags.Ephemeral,
			});
		}
		case "deleteAll":
			return interaction.update(show(scheduleId, "all"));
		case "confirmAll": {
			await interaction.deferUpdate();
			// The deletion may be long: no event must be created meanwhile
			setActive(client, guild, ids, false, user);
			let failed = 0;
			for (const id of ids) failed += await remove(guild, id, client, user);
			await interaction.editReply(show());
			return interaction.followUp({
				content: failed
					? `${ul("cancel.allPartial")}\n${ul("cancel.failed", { count: failed })}`
					: ul("cancel.allSuccess"),
				flags: Djs.MessageFlags.Ephemeral,
			});
		}
	}
}

/** Save the modal of the settings */
async function saveConfig(
	interaction: Djs.ModalSubmitInteraction,
	client: EClient,
	scheduleId: string,
	isSingle: boolean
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
			await applyConfig(guild, client, scheduleId, result.changes, interaction.user.id);
	} finally {
		await interaction.editReply(render(interaction, client, scheduleId, isSingle));
	}
}

/** Pause some schedules, which keeps their existing events, or resume them */
function setActive(
	client: EClient,
	guild: Djs.Guild,
	ids: string[],
	active: boolean,
	userId: string
) {
	const g = client.settings.get(guild.id);
	if (!g) return;
	const changed = ids.filter(
		(id) => g.schedules[id] && g.schedules[id].active !== active
	);
	for (const id of changed) g.schedules[id].active = active;
	client.settings.set(guild.id, g);
	for (const scheduleId of changed)
		void log(client, guild, userId, (ul) => ({
			title: ul(`logs.schedule.${active ? "resumed" : "paused"}`, { scheduleId }),
			color: active ? COLORS.active : COLORS.paused,
		}));
}

/** Delete a schedule, and log it */
async function remove(
	guild: Djs.Guild,
	scheduleId: string,
	client: EClient,
	userId: string
) {
	const failed = await deleteSchedule(guild, scheduleId, client);
	if (failed !== undefined)
		await log(client, guild, userId, (ul) => ({
			title: ul("logs.schedule.deleted", { scheduleId }),
			lines: failed ? [ul("cancel.failed", { count: failed })] : [],
			color: COLORS.danger,
		}));
	return failed ?? 0;
}
