import type * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { labelCover } from "@/banners";
import { createEvent } from "@/buffer";
import type { EClient } from "@/client";
import {
	COLORS,
	notice,
	type PanelInteraction,
	panelMessage,
	replyError,
} from "@/commands/components";
import {
	buildConfigModal,
	configValues,
	mergeConfig,
	parseAnchor,
	parseConfig,
	parseNewConfig,
	readConfigModal,
} from "@/commands/schedule/config";
import { createSchedule } from "@/commands/schedule/create";
import { deleteFutureEvents } from "@/commands/schedule/events";
import type { ConfigValues, Schedule, WizardState } from "@/interface";
import { wizardKey } from "@/interface/constant";
import { tFn } from "@/localization";
import { logSchedule } from "@/logs";
import { getUploadedBanner } from "@/utils";
import {
	buildBlockModal,
	buildStartDateModal,
	buildWizardPanel,
	MAX_BLOCKS,
	type WizardAction,
	wizardId,
} from "./view";

/** The images sent on Discord expire after a day */
const WIZARD_LIFETIME = 24 * 60 * 60 * 1000;

/** To call after each change, as the database only gives copies */
function saveWizard(client: EClient, state: WizardState) {
	client.wizards.set(wizardKey(state.guildId, state.userId), state);
}

/** Delete the abandoned wizards, or every one of a guild */
export function pruneWizards(client: EClient, guildId?: string) {
	const limit = Date.now() - WIZARD_LIFETIME;
	for (const [key, state] of [...client.wizards.entries()])
		if (guildId ? state.guildId === guildId : state.startedAt < limit)
			client.wizards.delete(key);
}

/** Start a creation: ask for the settings, or for the first block if they are all given */
export async function startCreation(
	interaction: Djs.ChatInputCommandInteraction,
	client: EClient,
	opts: { draft: ConfigValues; zone: string; anchorISO?: string; isFilled: boolean }
) {
	const { isFilled, ...values } = opts;
	const { ul, locale } = translate(interaction, client);
	const state = newState(interaction, client, values);
	if (!isFilled) return interaction.showModal(settingsModal(state, ul, locale));
	saveSettings(state, values.draft, ul, locale);
	saveWizard(client, state);
	if (state.error)
		return interaction.reply(panelMessage(buildWizardPanel(state, ul, locale)));
	return interaction.showModal(buildBlockModal(state, 1, ul));
}

/** Start the edition of the blocks of a schedule, from the existing ones */
export async function startEdition(
	interaction: Djs.ButtonInteraction,
	client: EClient,
	schedule: Schedule
) {
	const { ul, locale } = translate(interaction, client);
	const state = newState(interaction, client, {
		zone: schedule.start.zone,
		settings: mergeConfig(schedule, {}),
		anchorISO: schedule.anchorISO,
		labels: [...schedule.labels],
		descriptions: { ...schedule.description },
		banners: { ...schedule.banners },
		createdBy: schedule.createdBy,
		editingScheduleId: schedule.scheduleId,
	});
	await interaction.reply(panelMessage(buildWizardPanel(state, ul, locale)));
}

function newState(
	interaction: Djs.ChatInputCommandInteraction | Djs.ButtonInteraction,
	client: EClient,
	values: Partial<WizardState> & Pick<WizardState, "zone">
) {
	const guildId = interaction.guildId!;
	const userId = interaction.user.id;
	const state: WizardState = {
		guildId,
		userId,
		view: "blocks",
		current: 1,
		labels: [],
		descriptions: {},
		banners: {},
		createdBy: userId,
		startedAt: Date.now(),
		...values,
	};
	saveWizard(client, state);
	return state;
}

function translate(
	interaction: Djs.ChatInputCommandInteraction | PanelInteraction,
	client: EClient
) {
	const guild = interaction.guild!;
	return tFn(interaction.locale, guild, client.settings.get(guild.id));
}

function settingsModal(state: WizardState, ul: TFunction, locale: string) {
	const values = state.draft ?? configValues(state.settings!, locale);
	return buildConfigModal(wizardId("saveSettings", state), values, ul);
}

/** Save the settings if they are valid, else keep them as a draft with the error. */
export function saveSettings(
	state: WizardState,
	values: ConfigValues,
	ul: TFunction,
	locale: string
) {
	let error: string | undefined;
	if (state.settings) {
		const result = parseConfig(values, state.settings, ul, locale);
		if ("error" in result) error = result.error;
		else state.settings = mergeConfig(state.settings, result.changes);
	} else {
		const result = parseNewConfig(values, state.zone, ul, locale);
		if ("error" in result) error = result.error;
		else state.settings = result.settings;
	}
	state.error = error;
	state.draft = error ? values : undefined;
}

/** Remove the displayed block */
export function removeBlock(state: WizardState) {
	const [label] = state.labels.splice(state.current - 1, 1);
	delete state.descriptions[label];
	delete state.banners[label];
	state.current = Math.max(1, Math.min(state.current, state.labels.length));
}

/** Handle the buttons and the modals of the wizard */
export async function handleWizard(interaction: PanelInteraction, client: EClient) {
	const [, action, userId, startedAt, index] = interaction.customId.split(":") as [
		string,
		WizardAction,
		string,
		string,
		string | undefined,
	];
	const { ul, locale } = translate(interaction, client);
	if (interaction.user.id !== userId)
		return replyError(interaction, ul("error.unauthorized"));

	const key = wizardKey(interaction.guildId!, userId);
	const state = client.wizards.get(key);
	// Another wizard may have been started since
	if (!state || state.startedAt !== Number(startedAt))
		return replyError(interaction, ul("error.wizardNotFound"));

	if (interaction.isModalSubmit()) {
		const error = saveModal(interaction, state, action, Number(index), ul, locale);
		if (error) return replyError(interaction, error);
		saveWizard(client, state);
		const message = panelMessage(buildWizardPanel(state, ul, locale));
		// The first modal comes from the command: there is no message to update yet
		if (interaction.isFromMessage()) await interaction.update(message);
		else await interaction.reply(message);
		// The text is saved anyway: only the image has to be sent again
		const { invalidFile } =
			action === "block" ? getUploadedBanner(interaction) : { invalidFile: undefined };
		if (invalidFile)
			await replyError(interaction, ul("error.invalidBanner", { file: invalidFile }));
		return;
	}
	if (interaction.isStringSelectMenu()) {
		// The menu may be older than the removal of a block
		state.current = Math.min(Number(interaction.values[0]), state.labels.length);
		saveWizard(client, state);
		return interaction.update(panelMessage(buildWizardPanel(state, ul, locale)));
	}

	switch (action) {
		case "settings":
			return interaction.showModal(settingsModal(state, ul, locale));
		case "startDate":
			return interaction.showModal(buildStartDateModal(state, ul));
		case "modify":
			return interaction.showModal(buildBlockModal(state, state.current, ul));
		case "add":
			if (state.labels.length >= MAX_BLOCKS) break;
			return interaction.showModal(buildBlockModal(state, state.labels.length + 1, ul));
		case "remove":
			removeBlock(state);
			break;
		case "summary":
		case "blocks":
			state.view = action;
			break;
		case "ongoing":
			state.createOngoing = !state.createOngoing;
			break;
		case "ignore":
			state.error = undefined;
			state.draft = undefined;
			break;
		case "cancel":
			client.wizards.delete(key);
			return interaction.update(
				panelMessage([notice(ul("modals.canceled"), COLORS.paused)])
			);
		case "confirm":
			return confirmWizard(interaction, client, state);
	}
	saveWizard(client, state);
	return interaction.update(panelMessage(buildWizardPanel(state, ul, locale)));
}

/** Save the submitted modal; return the error to display apart, if any. */
function saveModal(
	interaction: Djs.ModalSubmitInteraction,
	state: WizardState,
	action: WizardAction,
	index: number,
	ul: TFunction,
	locale: string
) {
	if (action === "block") return saveBlock(interaction, state, index, ul);
	if (action === "saveSettings") {
		saveSettings(state, readConfigModal(interaction), ul, locale);
		return;
	}
	const input = interaction.fields.getTextInputValue("startDate").trim();
	const zone = state.settings?.start.zone ?? state.zone;
	const result = parseAnchor(input, zone, ul, locale);
	if ("error" in result) return result.error;
	state.anchorISO = result.anchorISO;
}

/** Save the content of the modal in the wizard; return the error to display, if any. */
export function saveBlock(
	interaction: Djs.ModalSubmitInteraction,
	state: WizardState,
	index: number,
	ul: TFunction
) {
	const label = interaction.fields.getTextInputValue("label").trim();
	const description = interaction.fields.getTextInputValue("description").trim();
	if (!label) return ul("error.emptyLabel");

	const duplicate = state.labels.findIndex((l, i) => l === label && i !== index - 1);
	if (duplicate !== -1)
		return ul("error.duplicateLabel", { label, index: duplicate + 1 });

	// The descriptions and banners are stored by label: move them when it is renamed
	const oldLabel = state.labels[index - 1] ?? label;
	const removeBanner =
		interaction.fields.fields.has("removeBanner") &&
		interaction.fields.getCheckbox("removeBanner");
	const banner =
		getUploadedBanner(interaction).banner ??
		(removeBanner ? undefined : state.banners[oldLabel]);
	delete state.descriptions[oldLabel];
	delete state.banners[oldLabel];
	if (description) state.descriptions[label] = description;
	else delete state.descriptions[label];
	if (banner) state.banners[label] = banner;
	else delete state.banners[label];

	// A new block always goes at the end
	const position = Math.min(index, state.labels.length + 1);
	state.labels[position - 1] = label;
	state.current = position;
	state.view = "blocks";
}

/** Create or update the schedule with the content of the wizard */
async function confirmWizard(
	interaction: Djs.ButtonInteraction,
	client: EClient,
	state: WizardState
) {
	const guild = interaction.guild!;
	const { ul } = translate(interaction, client);
	const { labels, settings, editingScheduleId } = state;
	if (!labels.length || !settings) return replyError(interaction, ul("error.emptyLabel"));

	// Close the wizard first, so a double click can't create two schedules
	client.wizards.delete(wizardKey(state.guildId, state.userId));
	await interaction.deferUpdate();

	const content = {
		description: pickLabels(state.descriptions, labels),
		banners: pickLabels(state.banners, labels),
	};
	const g = client.settings.get(guild.id)!;
	let schedule: Schedule;

	if (editingScheduleId) {
		const old = g.schedules[editingScheduleId];
		if (!old) {
			await interaction.editReply(
				panelMessage([
					notice(
						ul("error.invalidScheduleId", { scheduleId: editingScheduleId }),
						COLORS.danger
					),
				])
			);
			return;
		}
		// The wizard only changes the blocks: the settings may have been edited meanwhile
		schedule = {
			...old,
			...content,
			labels,
			nextBlockIndex: 0, // Reset to recreate events
		};
	} else {
		schedule = createSchedule(g, {
			labels,
			settings,
			anchorISO: state.anchorISO,
			createOngoing: state.createOngoing,
			createdBy: state.createdBy,
		}).schedule;
		Object.assign(schedule, content);
	}
	const { scheduleId } = schedule;
	// Logged before deleting the events, as their covers are the best copies of the banners
	schedule.banners = await logSchedule(
		client,
		guild,
		schedule,
		interaction.user.id,
		editingScheduleId ? "edited" : "created",
		(label) => labelCover(guild, g, scheduleId, label)
	);
	g.schedules[scheduleId] = schedule;
	if (editingScheduleId) await deleteFutureEvents(guild, g, scheduleId);
	client.settings.set(guild.id, g);

	await interaction.editReply(
		panelMessage([
			notice(
				[
					editingScheduleId
						? ul("modals.scheduleEvent.edited", { scheduleId })
						: ul("modals.scheduleEvent.completedQuick", { scheduleId }),
					// Without a copy in the logs, the banners can be lost after a day
					...(Object.keys(content.banners).length && !g.settings?.logs
						? [ul("logs.noBanners")]
						: []),
				].join("\n"),
				COLORS.active
			),
		])
	);
	createEvent(guild.id, scheduleId, client, interaction, ul, !editingScheduleId);
}

/** Keep only the entries of the existing labels */
function pickLabels<T>(record: Record<string, T>, labels: string[]) {
	return Object.fromEntries(
		labels.filter((label) => record[label]).map((label) => [label, record[label]])
	);
}
