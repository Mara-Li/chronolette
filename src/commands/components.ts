import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import type { BannerSpec } from "@/interface";
import { ownEntry } from "@/utils";

/** Interactions triggered by a component or a modal of the bot */
export type PanelInteraction =
	Djs.ButtonInteraction | Djs.StringSelectMenuInteraction | Djs.ModalSubmitInteraction;

export const COLORS = {
	active: 0x57f287,
	paused: 0x99aab5,
	info: 0x3498db,
	danger: 0xed4245,
};

const MAX_GALLERY_ITEMS = 10;

/** Options of a V2 message. The mentions it contains never ping anyone. */
export function panelMessage<T>(components: T[]) {
	return {
		components,
		flags: Djs.MessageFlags.IsComponentsV2 as const,
		allowedMentions: { parse: [] },
	};
}

export function text(content: string) {
	return new Djs.TextDisplayBuilder().setContent(content);
}

export function separator() {
	return new Djs.SeparatorBuilder();
}

export function button(customId: string, label: string) {
	return new Djs.ButtonBuilder()
		.setCustomId(customId)
		.setLabel(label)
		.setStyle(Djs.ButtonStyle.Secondary);
}

export function buttonRow(...buttons: Djs.ButtonBuilder[]) {
	return new Djs.ActionRowBuilder<Djs.ButtonBuilder>().addComponents(...buttons);
}

/** A single short message in a container, used to close a panel */
export function notice(content: string, color = COLORS.info) {
	return new Djs.ContainerBuilder()
		.setAccentColor(color)
		.addTextDisplayComponents(text(content));
}

export function truncate(value: string, max: number) {
	return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Discord signs its attachment URLs, `ex` being the expiration as a hexadecimal timestamp. */
function isExpired(url: string) {
	const expiration = new URL(url).searchParams.get("ex");
	return !!expiration && Number.parseInt(expiration, 16) * 1000 <= Date.now();
}

/**
 * Gallery of the banners of the labels, or undefined if there is nothing to display.
 * @param getCover Gives a lasting URL for a label, used in priority
 */
export function bannerGallery(
	labels: string[],
	banners: Record<string, BannerSpec> = {},
	getCover?: (label: string) => string | null | undefined
) {
	const items: Djs.MediaGalleryItemBuilder[] = [];
	for (const label of new Set(labels)) {
		const banner = ownEntry(banners, label);
		if (!banner) continue;
		const url = getCover?.(label) ?? (isExpired(banner.url) ? undefined : banner.url);
		if (url)
			items.push(new Djs.MediaGalleryItemBuilder().setURL(url).setDescription(label));
	}
	if (!items.length) return;
	return new Djs.MediaGalleryBuilder().addItems(...items.slice(0, MAX_GALLERY_ITEMS));
}

/** Answer with an ephemeral message, whatever the state of the interaction. */
export async function replyError(interaction: Djs.RepliableInteraction, content: string) {
	const message = { content, flags: Djs.MessageFlags.Ephemeral as const };
	if (interaction.replied || interaction.deferred) await interaction.followUp(message);
	else await interaction.reply(message);
}

/** The panels are public: only the members managing the events can use their actions. */
export async function canManage(interaction: PanelInteraction, ul: TFunction) {
	if (interaction.memberPermissions?.has(Djs.PermissionFlagsBits.ManageEvents))
		return true;
	await replyError(interaction, ul("error.missingPermission"));
	return false;
}
