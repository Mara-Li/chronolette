import type * as Djs from "discord.js";
import type { EClient } from "@/client";
import type { BannerSpec, EventGuildData, Templates } from "@/interface";
import { DEFAULT_ZONE } from "./interfaces/constant";

export function defaultTemplate(): Templates {
	return {
		date: {
			format: "f",
			timezone: "UTC",
			cron: "0 0 * * *",
			start: new Date().toISOString(),
			step: 86400000,
			currentValue: new Date().toISOString(),
			computeAtStart: false,
		},
		count: {
			start: 1,
			step: 1,
			decimal: 4,
			cron: "0 0 * * *",
			currentValue: 0,
			computeAtStart: false,
		},
		weather: { location: "London", computeAtStart: true, cron: undefined },
	};
}

export function getSettings(
	client: EClient,
	guild: Djs.Guild,
	interactionLocale: Djs.Locale
) {
	const defaultData: EventGuildData = {
		templates: defaultTemplate(),
		events: {},
		schedules: {},
		settings: {
			language: guild.preferredLocale ?? interactionLocale,
			futurMinBlock: 2,
			zone: DEFAULT_ZONE,
		},
	};
	return client.settings.ensure(guild!.id, defaultData) ?? defaultData;
}

/** Formats accepted by Discord for the cover of an event */
const BANNER_TYPES = ["image/png", "image/jpeg", "image/gif"];
/** Same formats, to filter the files in the modal: Discord only checks the extension there */
export const BANNER_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif"] as const;

/** Banner sent in a modal, or the name of the file if it can't be used as a cover */
export function getUploadedBanner(interaction: Djs.ModalSubmitInteraction): {
	banner?: BannerSpec;
	invalidFile?: string;
} {
	const file = interaction.fields.getUploadedFiles("image", false)?.first();
	if (!file) return {};
	const { url, contentType, width } = file;
	const type = contentType?.split(";")[0].trim().toLowerCase();
	// Discord only gives a width to the files it can read as an image
	if (!type || !BANNER_TYPES.includes(type) || !width) return { invalidFile: file.name };
	return { banner: { url, contentType } };
}
