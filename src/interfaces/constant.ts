import type { CronJob } from "cron";
import * as Djs from "discord.js";
import type { EventKey, WizardKey } from "./index";

export const CountJobs = new Map<string, CronJob>();
export const DateJobs = new Map<string, CronJob>();
export const WeatherJobs = new Map<string, CronJob>();
export const DEFAULT_ZONE = "Europe/Paris";

export const COLORS = {
	active: 0x57f287,
	paused: 0x99aab5,
	info: 0x3498db,
	danger: 0xed4245,
};

/** Prefix of every component of the panel: `schedule:<action>:<scheduleId>[:single]`, or
 * `schedule:<action>:<scheduleId>:<single|all>:<revision>` for the ones bound to what was displayed */
export const PANEL_PREFIX = "schedule";
/** Prefix of every component of the panel: `settings:<action>` */
export const SETTINGS_PREFIX = "settings";
/** Discord allows at most 100 scheduled events by server */
export const MAX_BUFFER = 100;
/** Prefix of every component of the panel: `variables:<pause|resume>:<variable>` */
export const VARIABLES_PREFIX = "variables";
/**
 * Prefix of every component of the wizard: `wizard:<action>:<userId>:<startedAt>`, followed by
 * the index of the block and the revision of the blocks for the modal of a block, or by the
 * index of the ongoing block for its button
 */
export const WIZARD_PREFIX = "wizard";
export const MAX_BLOCKS = 20;

export const LANGUAGES = [
	{ name: "English", value: Djs.Locale.EnglishUS },
	{ name: "Français", value: Djs.Locale.French },
];

/** Permissions needed in the channel of the logs */
export const LOGS_PERMISSIONS = [
	Djs.PermissionFlagsBits.ViewChannel,
	Djs.PermissionFlagsBits.SendMessages,
	Djs.PermissionFlagsBits.AttachFiles,
	Djs.PermissionFlagsBits.ReadMessageHistory,
];

export const VARIABLE_NAMES = {
	date: "common.date",
	count: "count.name",
	weather: "weather.name",
} as const;

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Shortest interval between two blocks: the blocks are looked for one by one */
export const MIN_BLOCK_MS = 60 * 1000;

/** Formats accepted by Discord for the cover of an event, to filter the files in the modal:
 * Discord only checks the extension there */
export const BANNER_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif"] as const;

/** Most digits kept after the decimal point: a number has no more precision anyway */
export const MAX_DECIMALS = 15;

export const TEMPLATES = {
	date: /\{{2}date\}{2}/gi,
	count: /\{{2}count\}{2}/gi,
	weather: {
		short: /\{{2}weather:(short)\}{2}/gi,
		emoji: /\{{2}weather:(emoji)\}{2}/gi,
		long: /\{{2}weather:(long)\}{2}/gi,
	},
};

export const CHANNEL_TEMPLATES = {
	date: /§date§/gi,
	count: /§count§/gi,
	weather: {
		short: /§weather-(short)§/gi,
		emoji: /§weather-(emoji)§/gi,
		long: /§weather-(long)§/gi,
	},
};

/** Prefix of every component of the random weather panel: `randomWeather:<action>[:index]` */
export const RANDOM_WEATHER_PREFIX = "randomWeather";
/** Maximum number of entries in a custom random weather list (= select menu limit). */
export const MAX_RANDOM_WEATHER = 25;

/**
 * Prefab list for the random weather. Texts are localized with
 * `randomWeather.preset.<key>.short` / `.long`.
 */
export const RANDOM_WEATHER_PRESET = [
	{ key: "sunny", emoji: "☀️", weight: 4 },
	{ key: "partlyCloudy", emoji: "⛅", weight: 4 },
	{ key: "cloudy", emoji: "☁️", weight: 3 },
	{ key: "fog", emoji: "🌫️", weight: 1 },
	{ key: "drizzle", emoji: "🌦️", weight: 2 },
	{ key: "rain", emoji: "🌧️", weight: 2 },
	{ key: "storm", emoji: "⛈️", weight: 1 },
	{ key: "snow", emoji: "🌨️", weight: 1 },
	{ key: "wind", emoji: "💨", weight: 2 },
	{ key: "heatwave", emoji: "🥵", weight: 1 },
] as const;

export const eventKey = (scheduleId: string, startIso: string): EventKey =>
	`${scheduleId}:${startIso}`;
export const wizardKey = (guildId: string, userId: string): WizardKey =>
	`${guildId}:${userId}`;
