import { randomUUID } from "node:crypto";
import type * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { labelCover } from "@/banners";
import { createEvent, ensureBufferForGuild } from "@/buffer";
import { ongoingBlock } from "@/buffer/utils";
import type { EClient } from "@/client";
import { canManage, notice, panelMessage, replyError } from "@/commands/components";
import {
	buildConfigModal,
	configValues,
	mergeConfig,
	parseAnchor,
	parseConfig,
	parseNewConfig,
	readConfigModal,
} from "@/commands/schedule/config";
import { deleteFutureEvents } from "@/commands/schedule/events";
import {
	type ClickInteraction,
	COLORS,
	type CommittedWizard,
	type ConfigValues,
	MAX_BLOCKS,
	type PanelInteraction,
	type Schedule,
	WIZARD_LIFETIME,
	type WizardAction,
	type WizardState,
	wizardKey,
} from "@/interface";
import { tFn } from "@/localization";
import { downloadBanners, publishPending, reservePublication } from "@/logs";
import { getUploadedBanner, ownEntry, updateGuild, withGuildLock } from "@/utils";
import { createSchedule, newScheduleId } from "./schedule";
import { buildBlockModal, buildStartDateModal, buildWizardPanel, wizardId } from "./view";

/** Wizards being confirmed, so a double click can't create two schedules */
const confirming = new Set<string>();

/** The draft stored for this user is still this wizard, not one started since */
function isCurrent(client: EClient, state: WizardState) {
	return (
		client.wizards.get(wizardKey(state.guildId, state.userId))?.startedAt ===
		state.startedAt
	);
}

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
	// Replacing the draft being confirmed would lose the identifier reserved for its schedule
	if (confirming.has(wizardKey(interaction.guildId!, interaction.user.id)))
		return replyError(interaction, ul("error.confirming"));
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
	interaction: ClickInteraction,
	client: EClient,
	schedule: Schedule
) {
	const { ul, locale } = translate(interaction, client);
	if (confirming.has(wizardKey(interaction.guildId!, interaction.user.id)))
		return replyError(interaction, ul("error.confirming"));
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
	interaction: Djs.ChatInputCommandInteraction | ClickInteraction,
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
	state.revision = (state.revision ?? 0) + 1;
	delete state.descriptions[label];
	delete state.banners[label];
	state.current = Math.max(1, Math.min(state.current, state.labels.length));
}

/**
 * Remove the banner of the block `index` (1-based), and display this block.
 * Nothing changes if the blocks are not the ones of `revision` anymore.
 */
export function removeBanner(state: WizardState, index: number, revision: number) {
	const label: string | undefined = state.labels[index - 1];
	if (label === undefined || revision !== (state.revision ?? 0)) return;
	delete state.banners[label];
	state.revision = revision + 1;
	state.current = index;
}

/** Handle the buttons and the modals of the wizard */
export async function handleWizard(interaction: PanelInteraction, client: EClient) {
	const [, action, userId, startedAt, index, revision] = interaction.customId.split(
		":"
	) as [string, WizardAction, string, string, string | undefined, string | undefined];
	const { ul, locale } = translate(interaction, client);
	if (interaction.user.id !== userId)
		return replyError(interaction, ul("error.unauthorized"));

	const key = wizardKey(interaction.guildId!, userId);
	const state = client.wizards.get(key);
	// Another wizard may have been started since
	if (!state || state.startedAt !== Number(startedAt))
		return replyError(interaction, ul("error.wizardNotFound"));
	// The draft must not change, nor be canceled, while it is being saved
	if (confirming.has(key)) return replyError(interaction, ul("error.confirming"));

	if (interaction.isModalSubmit()) {
		const error = saveModal(
			interaction,
			state,
			action,
			Number(index),
			ul,
			locale,
			revision
		);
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
		case "removeBanner":
			// From an outdated panel, it is only refreshed
			removeBanner(state, Number(index), Number(revision));
			break;
		case "summary":
		case "blocks":
			state.view = action;
			break;
		case "ongoing":
			// The button approves the block it displayed; an older one didn't say which
			if (index === undefined) break;
			state.createOngoing =
				state.createOngoing === Number(index) ? undefined : Number(index);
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
	locale: string,
	revision?: string
) {
	if (action === "block")
		return saveBlock(
			interaction,
			state,
			index,
			ul,
			revision === undefined ? undefined : Number(revision)
		);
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

/**
 * Save the content of the modal in the wizard; return the error to display, if any.
 * @param revision Revision of the blocks when the modal was opened: refused if they changed since
 */
export function saveBlock(
	interaction: Djs.ModalSubmitInteraction,
	state: WizardState,
	index: number,
	ul: TFunction,
	revision?: number
) {
	// The index may point to another block now, like after a removal from another client
	if (revision !== undefined && revision !== (state.revision ?? 0))
		return ul("error.outdatedBlock");
	const label = interaction.fields.getTextInputValue("label").trim();
	const description = interaction.fields.getTextInputValue("description").trim();
	if (!label) return ul("error.emptyLabel");

	const duplicate = state.labels.findIndex((l, i) => l === label && i !== index - 1);
	if (duplicate !== -1)
		return ul("error.duplicateLabel", { label, index: duplicate + 1 });

	// The descriptions and banners are stored by label: move them when it is renamed
	const oldLabel = state.labels[index - 1] ?? label;
	// The field can't be prefilled: left empty, the current banner is kept
	const banner =
		getUploadedBanner(interaction).banner ?? ownEntry(state.banners, oldLabel);
	delete state.descriptions[oldLabel];
	delete state.banners[oldLabel];
	if (description) state.descriptions[label] = description;
	else delete state.descriptions[label];
	if (banner) state.banners[label] = banner;
	else delete state.banners[label];
	state.revision = (state.revision ?? 0) + 1;

	// A new block always goes at the end
	const position = Math.min(index, state.labels.length + 1);
	state.labels[position - 1] = label;
	state.current = position;
	state.view = "blocks";
}

/** Create or update the schedule with the content of the wizard */
async function confirmWizard(
	interaction: ClickInteraction,
	client: EClient,
	state: WizardState
) {
	const { ul } = translate(interaction, client);
	if (!state.labels.length || !state.settings)
		return replyError(interaction, ul("error.emptyLabel"));
	// The permission may have been removed since the wizard was opened
	if (!(await canManage(interaction, ul))) return;

	const key = wizardKey(state.guildId, state.userId);
	confirming.add(key);
	try {
		// The draft is only consumed once the schedule is saved: it can be confirmed again if
		// anything fails before
		await interaction.deferUpdate();
		// Another wizard may have replaced this draft while the permission was checked: saving
		// this one would overwrite it, and its schedule could no longer be found after a restart
		if (!isCurrent(client, state))
			return replyError(interaction, ul("error.wizardNotFound"));
		// Reserved in the draft before saving the schedule: if the bot stops in between, the
		// draft confirmed again finds its schedule instead of creating another one
		if (!state.editingScheduleId && !state.scheduleId) {
			state.scheduleId = newScheduleId(client.settings.get(state.guildId)!);
			saveWizard(client, state);
		}
		await commitWizard(interaction, client, state, ul);
	} finally {
		confirming.delete(key);
	}
}

/** Delete the draft, unless a new wizard replaced it meanwhile */
function consumeWizard(client: EClient, state: WizardState) {
	if (isCurrent(client, state))
		client.wizards.delete(wizardKey(state.guildId, state.userId));
}

async function commitWizard(
	interaction: ClickInteraction,
	client: EClient,
	state: WizardState,
	ul: TFunction
) {
	const guild = interaction.guild!;
	const { labels, settings, editingScheduleId } = state;
	const content = {
		description: pickLabels(state.descriptions, labels),
		banners: pickLabels(state.banners, labels),
	};

	// Locked, so another confirmation or the buffer can't change the schedules meanwhile
	const result = await withGuildLock(
		guild.id,
		async (): Promise<CommittedWizard | { error: string; close: boolean }> => {
			const g = client.settings.get(guild.id)!;
			const old = editingScheduleId ? g.schedules[editingScheduleId] : undefined;
			let schedule: Schedule;
			let ongoingExpired = false;
			const reserved = state.scheduleId && g.schedules[state.scheduleId];
			if (reserved) {
				// Its log may not have been sent before the bot stopped
				const isReserved = reservePublication(guild.id, reserved.scheduleId);
				consumeWizard(client, state);
				return {
					scheduleId: reserved.scheduleId,
					schedule: reserved,
					files: [],
					ongoingExpired,
					isReplay: true,
					isReserved,
				};
			}
			if (editingScheduleId) {
				if (!old)
					return {
						error: ul("error.invalidScheduleId", { scheduleId: editingScheduleId }),
						close: true,
					};
				// The wizard only changes the blocks: the settings may have been edited meanwhile
				schedule = { ...old, ...content, labels, nextBlockIndex: 0 };
			} else {
				schedule = createSchedule(g, {
					labels,
					settings: settings!,
					anchorISO: state.anchorISO,
					createOngoing: state.createOngoing,
					createdBy: state.createdBy,
					scheduleId: state.scheduleId,
				}).schedule;
				Object.assign(schedule, content);
				// Only the block displayed was approved: another one may have started since
				if (
					state.createOngoing !== undefined &&
					ongoingBlock(schedule)?.index !== state.createOngoing
				) {
					delete schedule.createOngoing;
					ongoingExpired = true;
				}
			}
			const { scheduleId } = schedule;

			// A banner replaced under the same label must not come back from an older event
			const banner = (label: string) => ownEntry(schedule.banners, label);
			const isKept = (label: string) =>
				!!old && ownEntry(old.banners, label)?.url === banner(label)?.url;
			// Downloaded before deleting the events, as their covers are the best copies
			const files = await downloadBanners(client, guild, schedule, (label) =>
				isKept(label) ? labelCover(guild, g, scheduleId, label, banner(label)) : undefined
			);
			if (editingScheduleId) {
				const failed = await deleteFutureEvents(client, guild, scheduleId);
				// They would be duplicated by the new ones: the draft is kept to try again
				if (failed)
					return { error: ul("error.blocksNotApplied", { count: failed }), close: false };
			}

			// Saved with the schedule: if the bot stops before the log is sent, the buffer sends it
			const pendingLog = g.settings?.logs
				? {
						id: randomUUID(),
						kind: old ? ("edited" as const) : ("created" as const),
						userId: interaction.user.id,
					}
				: undefined;
			// Merged with the current data, so the changes made meanwhile are kept
			const saved = updateGuild(client, guild.id, (data) => {
				if (!old) {
					data.schedules[scheduleId] = { ...schedule, pendingLog };
					return;
				}
				const live = data.schedules[scheduleId] ?? old;
				data.schedules[scheduleId] = {
					...live,
					...content,
					labels,
					nextBlockIndex: 0,
					pendingLog,
				};
				// The events left were made from the previous banners
				for (const ev of Object.values(data.events ?? {}))
					if (ev.scheduleId === scheduleId && ev.bannerUrl === undefined)
						ev.bannerUrl = ownEntry(old.banners, ev.label)?.url ?? "";
			});
			const isReserved = reservePublication(guild.id, scheduleId);
			consumeWizard(client, state);
			return {
				scheduleId,
				schedule: saved?.schedules[scheduleId] ?? schedule,
				files,
				ongoingExpired,
				isReserved,
			};
		}
	);

	if ("error" in result) {
		if (!result.close) {
			// The events deleted before the refusal are created again from the unchanged schedule
			void ensureBufferForGuild(client, guild.id).catch(console.error);
			return replyError(interaction, result.error);
		}
		consumeWizard(client, state);
		await interaction.editReply(panelMessage([notice(result.error, COLORS.danger)]));
		return;
	}

	const { scheduleId, schedule, files, ongoingExpired, isReplay, isReserved } = result;
	// Logged once saved: the log never describes a schedule that doesn't exist. A replay only
	// sends it if the previous confirmation stopped before
	const sent = isReserved
		? await publishPending(client, guild, scheduleId, isReplay ? undefined : files, true)
		: undefined;
	const banners = sent ?? schedule.banners ?? {};
	const hasBanners = Object.keys(content.banners).length > 0;
	const isStored = Object.values(banners).every((banner) => banner.stored);
	const logs = client.settings.get(guild.id)?.settings?.logs;

	await interaction.editReply(
		panelMessage([
			notice(
				[
					editingScheduleId
						? ul("modals.scheduleEvent.edited", { scheduleId })
						: ul("modals.scheduleEvent.completedQuick", { scheduleId }),
					...(ongoingExpired ? [ul("wizard.ongoingExpired")] : []),
					// Without a copy in the logs, the banners can be lost after a day
					...(hasBanners && !logs ? [ul("logs.noBanners")] : []),
					...(hasBanners && logs && !isStored ? [ul("logs.bannersNotStored")] : []),
				].join("\n"),
				COLORS.active
			),
		])
	);
	// Only the schedule created by this confirmation can be removed if its events fail, not
	// one found again by a replay
	const created = editingScheduleId || isReplay ? undefined : schedule.createdAt;
	createEvent(guild.id, scheduleId, client, interaction, ul, created);
}

/** Keep only the entries of the existing labels */
function pickLabels<T>(record: Record<string, T>, labels: string[]) {
	return Object.fromEntries(
		labels.flatMap((label) => {
			const value = ownEntry(record, label);
			return value ? [[label, value]] : [];
		})
	);
}
