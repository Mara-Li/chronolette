import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { DateTime } from "luxon";
import { labelAt, ongoingBlock } from "@/buffer/utils";
import {
	bannerGallery,
	button,
	buttonRow,
	menuItem,
	separator,
	text,
	truncate,
} from "@/commands/components";
import { scheduleLabels, scheduleSettings } from "@/commands/schedule/panel";
import {
	BANNER_EXTENSIONS,
	COLORS,
	MAX_BLOCKS,
	MAX_BUTTON_LABEL,
	type ScheduleSettings,
	WIZARD_PREFIX,
	type WizardAction,
	type WizardId,
	type WizardState,
} from "@/interface";

import { ownEntry } from "@/utils";

export function wizardId(
	action: WizardAction,
	state: WizardId,
	index?: number,
	revision?: number
) {
	const id = `${WIZARD_PREFIX}:${action}:${state.userId}:${state.startedAt}`;
	if (index === undefined) return id;
	return revision === undefined ? `${id}:${index}` : `${id}:${index}:${revision}`;
}

/** Day of the first event: today unless another one was chosen */
export function anchorOf(state: WizardState) {
	const zone = state.settings?.start.zone ?? state.zone;
	return state.anchorISO ?? DateTime.now().setZone(zone).toISODate()!;
}

/** Modal to fill the block `index` (1-based), with its current values */
export function buildBlockModal(state: WizardState, index: number, ul: TFunction) {
	const label: string | undefined = state.labels[index - 1];
	const description = label && ownEntry(state.descriptions, label);

	const labelInput = new Djs.TextInputBuilder()
		.setCustomId("label")
		.setStyle(Djs.TextInputStyle.Short)
		.setMaxLength(100)
		.setRequired(true);
	if (label) labelInput.setValue(label);

	const descriptionInput = new Djs.TextInputBuilder()
		.setCustomId("description")
		.setStyle(Djs.TextInputStyle.Paragraph)
		.setMaxLength(1000)
		.setRequired(false)
		.setPlaceholder(ul("modals.description"));
	if (description) descriptionInput.setValue(description);

	// Bound to the blocks as displayed: another client may change them meanwhile
	return new Djs.ModalBuilder()
		.setCustomId(wizardId("block", state, index, state.revision ?? 0))
		.setTitle(ul("wizard.block", { index }))
		.addLabelComponents(
			new Djs.LabelBuilder()
				.setLabel(ul("common.label"))
				.setDescription(ul("modals.placeholder"))
				.setTextInputComponent(labelInput),
			new Djs.LabelBuilder()
				.setLabel(ul("common.description"))
				.setDescription(ul("modals.placeholder"))
				.setTextInputComponent(descriptionInput),
			new Djs.LabelBuilder()
				.setLabel(ul("modals.scheduleEvent.image.label"))
				.setDescription(ul("modals.scheduleEvent.image.description"))
				.setFileUploadComponent((input) =>
					input
						.setCustomId("image")
						.setRequired(false)
						.setMaxValues(1)
						.setFileTypes(...BANNER_EXTENSIONS)
				)
		);
}

export function buildStartDateModal(state: WizardState, ul: TFunction) {
	return new Djs.ModalBuilder()
		.setCustomId(wizardId("saveStartDate", state))
		.setTitle(ul("wizard.startDate"))
		.addLabelComponents(
			new Djs.LabelBuilder()
				.setLabel(ul("anchor.description"))
				.setDescription(ul("wizard.startDateHelp"))
				.setTextInputComponent((input) =>
					input
						.setCustomId("startDate")
						.setStyle(Djs.TextInputStyle.Short)
						.setMaxLength(50)
						.setValue(anchorOf(state))
				)
		);
}

/** Panel of the wizard: the invalid settings, the summary or the current block */
export function buildWizardPanel(state: WizardState, ul: TFunction, locale: string) {
	if (state.error || !state.settings) return buildInvalidSettings(state, ul);
	if (!state.labels.length) return buildNoBlock(state, ul);
	return state.view === "summary"
		? buildSummary(state, state.settings, ul, locale)
		: buildBlock(state, ul);
}

function title(state: WizardState, ul: TFunction, subtitle: string) {
	const name = state.editingScheduleId
		? ul("wizard.editTitle", { scheduleId: state.editingScheduleId })
		: ul("modals.title");
	return text(`## ${name}\n-# ${subtitle}`);
}

function wizardButton(
	action: WizardAction,
	state: WizardState,
	label: string,
	style = Djs.ButtonStyle.Secondary
) {
	return button(wizardId(action, state), label).setStyle(style);
}

function buildInvalidSettings(state: WizardState, ul: TFunction) {
	const buttons = [
		wizardButton("settings", state, ul("wizard.fix"), Djs.ButtonStyle.Primary),
	];
	// The previous settings are still there when they were being changed
	if (state.settings) buttons.push(wizardButton("ignore", state, ul("wizard.ignore")));
	return [
		new Djs.ContainerBuilder()
			.setAccentColor(COLORS.danger)
			.addTextDisplayComponents(
				title(state, ul, ul("config.title")),
				text(`⚠️ ${state.error ?? ul("error.noLocation")}\n-# ${ul("wizard.kept")}`)
			)
			.addActionRowComponents(buttonRow(...buttons, cancelButton(state, ul))),
	];
}

function buildNoBlock(state: WizardState, ul: TFunction) {
	const buttons = [
		wizardButton("add", state, ul("wizard.add"), Djs.ButtonStyle.Primary).setEmoji("➕"),
	];
	if (!state.editingScheduleId)
		buttons.push(wizardButton("settings", state, ul("list.config")).setEmoji("⚙️"));
	return [
		new Djs.ContainerBuilder()
			.setAccentColor(COLORS.info)
			.addTextDisplayComponents(title(state, ul, ul("wizard.empty")))
			.addActionRowComponents(buttonRow(...buttons, cancelButton(state, ul))),
	];
}

function buildBlock(state: WizardState, ul: TFunction) {
	const { current, labels } = state;
	const total = labels.length;
	const label = labels[current - 1];
	const description = ownEntry(state.descriptions, label);

	// The title of the block is the button to edit it; it is repeated in full if it is cut there
	const isCut = label.length > MAX_BUTTON_LABEL;
	const container = new Djs.ContainerBuilder()
		.setAccentColor(COLORS.info)
		.addTextDisplayComponents(title(state, ul, ul("wizard.step", { current, total })))
		.addActionRowComponents(
			buttonRow(
				wizardButton("modify", state, truncate(label, MAX_BUTTON_LABEL)).setEmoji("✏️")
			)
		)
		.addTextDisplayComponents(
			text(
				`${isCut ? `### ${label}\n` : ""}${description || `-# ${ul("wizard.noDescription")}`}`
			)
		);
	const gallery = bannerGallery([label], state.banners);
	if (gallery) container.addMediaGalleryComponents(gallery);

	container.addSeparatorComponents(separator());
	if (total > 1) container.addActionRowComponents(blockSelect(state, ul));
	container.addActionRowComponents(
		new Djs.ActionRowBuilder<Djs.ButtonBuilder | Djs.OverflowMenuBuilder>().addComponents(
			wizardButton("add", state, ul("wizard.add"), Djs.ButtonStyle.Primary)
				.setEmoji("➕")
				.setDisabled(total >= MAX_BLOCKS),
			wizardButton("summary", state, ul("wizard.summary"), Djs.ButtonStyle.Success),
			blockMenu(state, ul)
		)
	);
	return [container];
}

/** The actions losing something, kept away from the other ones */
function blockMenu(state: WizardState, ul: TFunction) {
	const { current, labels, banners, revision = 0 } = state;
	const deletion = new Djs.OverflowMenuGroupBuilder().setLabel(ul("list.delete"));
	if (ownEntry(banners, labels[current - 1]))
		// Bound to the displayed block: an outdated panel must not change another one
		deletion.addComponents(
			menuItem(
				wizardId("removeBanner", state, current, revision),
				ul("wizard.removeBanner"),
				"🖼️"
			)
		);
	return new Djs.OverflowMenuBuilder().addGroups(
		deletion.addComponents(
			menuItem(wizardId("remove", state), ul("wizard.remove"), "🗑️").setStyle(
				Djs.MenuActionItemStyle.Danger
			)
		),
		new Djs.OverflowMenuGroupBuilder().addComponents(
			menuItem(wizardId("cancel", state), ul("common.cancel"), "✖️")
		)
	);
}

/** Menu to display another block: there are never more than the 25 options allowed */
function blockSelect(state: WizardState, ul: TFunction) {
	const select = new Djs.StringSelectMenuBuilder()
		.setCustomId(wizardId("select", state))
		.setPlaceholder(ul("wizard.select"))
		.addOptions(
			state.labels.map((label, i) => ({
				label: truncate(`${i + 1}. ${label}`, 100),
				value: `${i + 1}`,
				default: i === state.current - 1,
			}))
		);
	return new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(select);
}

function buildSummary(
	state: WizardState,
	settings: ScheduleSettings,
	ul: TFunction,
	locale: string
) {
	const container = new Djs.ContainerBuilder()
		.setAccentColor(COLORS.active)
		.addTextDisplayComponents(
			title(state, ul, ul("wizard.summary")),
			text(
				scheduleSettings(
					{ ...settings, anchor: anchorOf(state), createdBy: state.createdBy },
					ul,
					locale
				)
			)
		)
		.addSeparatorComponents(separator())
		.addTextDisplayComponents(text(scheduleLabels(state.labels, state.descriptions, ul)));
	const gallery = bannerGallery(state.labels, state.banners);
	if (gallery) container.addMediaGalleryComponents(gallery);
	container.addSeparatorComponents(separator());

	// An edition only concerns the blocks: the settings have their own modal
	if (state.editingScheduleId)
		container.addTextDisplayComponents(text(`-# ${ul("wizard.editWarning")}`));
	else {
		const buttons = [
			wizardButton("settings", state, ul("list.config")).setEmoji("⚙️"),
			wizardButton("startDate", state, ul("wizard.startDate")).setEmoji("📅"),
		];
		const ongoing = ongoingBlock({ ...settings, anchorISO: anchorOf(state) });
		if (ongoing) {
			// Bound to the displayed block: a later one is not approved
			const isOn = state.createOngoing === ongoing.index;
			const label = labelAt(state, ongoing.index).replaceAll("`", "'");
			const help = isOn ? ul("wizard.ongoingOn") : ul("wizard.ongoingOff");
			container.addTextDisplayComponents(
				text(`⏳ ${ul("wizard.ongoing", { label })}\n-# ${help}`)
			);
			buttons.push(
				button(wizardId("ongoing", state, ongoing.index), ul("wizard.createOngoing"))
					.setStyle(isOn ? Djs.ButtonStyle.Success : Djs.ButtonStyle.Secondary)
					.setEmoji(isOn ? "✅" : "⬜")
			);
		}
		container.addActionRowComponents(buttonRow(...buttons));
	}
	container.addActionRowComponents(
		buttonRow(
			wizardButton("blocks", state, ul("wizard.blocks")),
			wizardButton("confirm", state, ul("wizard.confirm"), Djs.ButtonStyle.Success),
			cancelButton(state, ul)
		)
	);
	return [container];
}

function cancelButton(state: WizardState, ul: TFunction) {
	return button(wizardId("cancel", state), ul("common.cancel")).setStyle(
		Djs.ButtonStyle.Danger
	);
}
