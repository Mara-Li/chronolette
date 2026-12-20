import * as Djs from "discord.js";
import { labelCover } from "@/banners";
import { ensureBufferForGuild } from "@/buffer";
import type { EClient } from "@/client";
import { canManage, panelMessage, replyError } from "@/commands/components";
import type { ConfigFailure, PanelAction, PanelInteraction } from "@/interface";
import { COLORS } from "@/interface/constant";
import { t, tFn } from "@/localization";
import { log } from "@/logs";
import { ownEntry } from "@/utils";
import { deleteSchedule, deleteSchedules, deletionMessage } from "./cancel";
import {
	applyConfig,
	buildConfigModal,
	configRevision,
	configValues,
	parseConfig,
	readConfigModal,
	staleEvents,
} from "./config";
import { startEdition } from "./create/wizard";
import { buildEmptyPanel, buildSchedulePanel, panelId, schedulesRevision } from "./panel";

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
			getCover: (label) =>
				labelCover(guild, data, id, label, ownEntry(data.schedules[id].banners, label)),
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
	const [, action, scheduleId, scope, revision] = interaction.customId.split(":") as [
		string,
		PanelAction,
		string,
		string | undefined,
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
		return saveConfig(interaction, client, scheduleId, isSingle, revision);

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
					// Bound to the displayed settings, which the modal changes
					panelId(
						"config",
						scheduleId,
						isSingle,
						configRevision(data!.schedules[scheduleId])
					),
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
			// A schedule was added or deleted since the confirmation was displayed
			if (!data || revision !== schedulesRevision(data)) {
				await interaction.update(show(scheduleId, "all"));
				return replyError(interaction, ul("list.deleteAllChanged"));
			}
			await interaction.deferUpdate();
			// Locked once for all: no event is created for the ones left during the deletion
			let failed = 0;
			await deleteSchedules(guild, ids, client, async (id, count) => {
				failed += count;
				await logDeletion(client, guild, user, id, count);
			});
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
	isSingle: boolean,
	revision?: string
) {
	const guild = interaction.guild!;
	const data = client.settings.get(guild.id)!;
	const { ul, locale } = tFn(interaction.locale, guild, data);
	const schedule = data.schedules[scheduleId];
	// The modal holds the settings it was opened with: applying it would undo the changes
	// made since by someone else
	if (revision !== configRevision(schedule))
		return replyError(interaction, ul("error.outdatedConfig"));
	const result = parseConfig(readConfigModal(interaction), schedule, ul, locale);
	if ("error" in result) return replyError(interaction, result.error);

	if (interaction.isFromMessage()) await interaction.deferUpdate();
	else await interaction.deferReply();
	let failure: ConfigFailure | undefined;
	try {
		// Also without changes, to retry the events that Discord refused to edit
		if (
			Object.keys(result.changes).length ||
			staleEvents(data, scheduleId, schedule).length
		)
			failure = await applyConfig(
				guild,
				client,
				scheduleId,
				result.changes,
				interaction.user.id,
				revision
			);
	} finally {
		await interaction.editReply(render(interaction, client, scheduleId, isSingle));
	}
	if (failure === "missing")
		await replyError(interaction, ul("error.invalidScheduleId", { scheduleId }));
	else if (failure === "outdated")
		await replyError(interaction, ul("error.outdatedConfig"));
	else if (typeof failure === "object")
		await replyError(
			interaction,
			ul("error.configNotEdited", { count: failure.notEdited })
		);
	else if (failure)
		await replyError(interaction, ul("error.configNotApplied", { count: failure }));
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
	if (failed !== undefined) await logDeletion(client, guild, userId, scheduleId, failed);
	return failed ?? 0;
}

function logDeletion(
	client: EClient,
	guild: Djs.Guild,
	userId: string,
	scheduleId: string,
	failed: number
) {
	return log(client, guild, userId, (ul) => ({
		title: ul("logs.schedule.deleted", { scheduleId }),
		lines: failed ? [ul("cancel.failed", { count: failed })] : [],
		color: COLORS.danger,
	}));
}
