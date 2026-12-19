import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { pruneBanners } from "@/banners";
import type { EClient } from "@/client";
import {
	button,
	buttonRow,
	COLORS,
	notice,
	type PanelInteraction,
	panelMessage,
	replyError,
} from "@/commands/components";
import { t, tFn } from "@/localization";
import { getSettings } from "@/utils";
import { deleteDiscordEvent } from "./events";

/** Prefix of the confirmation of `/schedule cancel all`: `cancelAll:<action>:<userId>` */
export const CANCEL_PREFIX = "cancelAll";

/**
 * Delete a schedule with its events.
 * @returns The number of events still on Discord, or undefined if there is no such schedule
 */
export async function deleteSchedule(
	guild: Djs.Guild,
	scheduleId: string,
	client: EClient
) {
	const g = getSettings(client, guild, Djs.Locale.EnglishUS);
	if (!g?.schedules[scheduleId]) return;
	let failed = 0;

	delete g.schedules[scheduleId];

	for (const k of Object.keys(g.events)) {
		const key = k as keyof typeof g.events;
		const event = g.events[key];
		// Only touch events that belong to the targeted scheduleId
		if (event.scheduleId !== scheduleId) continue;

		// If the event was created on Discord, delete only that one
		if (event.discordEventId && !(await deleteDiscordEvent(guild, event.discordEventId)))
			failed++;

		// Remove the event from local data
		delete g.events[key];
	}

	client.settings.set(guild.id, g);
	await pruneBanners(guild.id, g);
	return failed;
}

/** Result of the deletion of a schedule, with the events that could not be deleted */
export function deletionMessage(ul: TFunction, scheduleId: string, failed: number) {
	if (!failed) return ul("cancel.success", { scheduleId });
	return `${ul("cancel.partial", { scheduleId })}\n${ul("cancel.failed", { count: failed })}`;
}

/** Delete every schedule and event; return the number of events still on Discord. */
export async function cancelAll(guild: Djs.Guild, client: EClient) {
	const allEventsInDiscord = await guild.scheduledEvents.fetch();
	const deleted = await Promise.all(
		allEventsInDiscord.map((ev) => deleteDiscordEvent(guild, ev.id))
	);
	const failed = deleted.filter((isDeleted) => !isDeleted).length;
	const g = getSettings(client, guild, Djs.Locale.EnglishUS);
	g.schedules = {};
	g.events = {};
	client.settings.set(guild.id, g);
	await pruneBanners(guild.id, g);
	return failed;
}

export async function handleCancel(
	interaction: Djs.ChatInputCommandInteraction,
	client: EClient
) {
	await interaction.deferReply();
	const scheduleId = interaction.options.getString(t("common.id"), true);
	const { ul } = tFn(
		interaction.locale,
		interaction.guild!,
		client.settings.get(interaction.guild!.id)!
	);
	if (scheduleId === "all") {
		const guild = interaction.guild!;
		const events = await guild.scheduledEvents.fetch();
		const schedules = client.settings.get(guild.id)?.schedules ?? {};
		return interaction.editReply(
			panelMessage([
				notice(
					ul("cancel.confirmAll", {
						count: Object.keys(schedules).length,
						events: events.size,
					}),
					COLORS.danger
				).addActionRowComponents(
					buttonRow(
						button(
							`${CANCEL_PREFIX}:confirm:${interaction.user.id}`,
							ul("cancel.confirmButton")
						).setStyle(Djs.ButtonStyle.Danger),
						button(`${CANCEL_PREFIX}:abort:${interaction.user.id}`, ul("common.cancel"))
					)
				),
			])
		);
	}
	const failed = await deleteSchedule(interaction.guild!, scheduleId, client);
	if (failed === undefined) {
		return interaction.editReply({
			content: ul("error.invalidScheduleId", { scheduleId }),
		});
	}
	return interaction.editReply(deletionMessage(ul, scheduleId, failed));
}

/** Handle the confirmation of the deletion of everything */
export async function handleCancelAll(interaction: PanelInteraction, client: EClient) {
	if (!interaction.isButton()) return;
	const guild = interaction.guild!;
	const { ul } = tFn(interaction.locale, guild, client.settings.get(guild.id));
	const [, action, userId] = interaction.customId.split(":");
	if (interaction.user.id !== userId)
		return replyError(interaction, ul("error.unauthorized"));
	if (action === "abort")
		return interaction.update(
			panelMessage([notice(ul("cancel.aborted"), COLORS.paused)])
		);
	// Remove the buttons at once, as the deletion may be long
	await interaction.update(panelMessage([notice(ul("cancel.pending"), COLORS.danger)]));
	const failed = await cancelAll(guild, client);
	const result = failed
		? notice(
				`${ul("cancel.allPartial")}\n${ul("cancel.failed", { count: failed })}`,
				COLORS.danger
			)
		: notice(ul("cancel.allSuccess"), COLORS.active);
	return interaction.editReply(panelMessage([result]));
}
