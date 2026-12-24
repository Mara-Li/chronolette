import type { CronJob } from "cron";
import * as Djs from "discord.js";
import de from "parse-duration/locale/de.js";
import en from "parse-duration/locale/en.js";
import es from "parse-duration/locale/es.js";
import fr from "parse-duration/locale/fr.js";
import ja from "parse-duration/locale/ja.js";
import pt from "parse-duration/locale/pt.js";
import ru from "parse-duration/locale/ru.js";
import zh from "parse-duration/locale/zh.js";
import type { DurationUnits, EventKey, PanelAction, WizardKey } from "./types";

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
export type VariableName = keyof typeof VARIABLE_NAMES;

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Shortest interval between two blocks: the blocks are looked for one by one */
export const MIN_BLOCK_MS = 60 * 1000;

export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
/** Discord refuses the events starting in the past: an ongoing block starts a bit later */
export const ONGOING_DELAY = MINUTE_MS;
/** Number of future events we always want visible */
export const FUTURE_MIN_BLOCKS = 2;

/** Starting values of the modal of a new schedule */
export const DEFAULT_BLOCK = 86400000;
export const DEFAULT_LENGTH = 7200000;
export const DEFAULT_START = "21:00";

/** Lifetime of a wizard: the images sent on Discord expire after a day */
export const WIZARD_LIFETIME = 24 * 60 * 60 * 1000;

/** Actions that only change what is displayed, hence allowed to everyone */
export const NAVIGATION_ACTIONS: PanelAction[] = ["select", "show"];
/** Actions on every schedule, whichever is displayed */
export const BULK_ACTIONS: PanelAction[] = [
	"pauseAll",
	"resumeAll",
	"deleteAll",
	"confirmAll",
];

/** Upcoming events displayed in the panel of a schedule */
export const MAX_UPCOMING = 5;
/** Characters allowed by Discord in the label of a button */
export const MAX_BUTTON_LABEL = 80;
/** Options allowed by Discord in a select menu */
export const MAX_SELECT_OPTIONS = 25;
/** A V2 message holds at most 4000 characters, shared by all its text components. */
export const MAX_LABELS_LENGTH = 2200;
/** Items allowed by Discord in a gallery */
export const MAX_GALLERY_ITEMS = 10;

/** Discord allows at most 10 files by message, and 10 items by gallery */
export const MAX_FILES = 10;
/** Characters allowed in all the text components of a V2 message */
export const MAX_TEXT = 4000;
/** Kept for the number of the part added to the title, and the separators between lines */
export const TEXT_MARGIN = 50;

/** Formats accepted by Discord for the cover of an event, to filter the files in the modal:
 * Discord only checks the extension there */
export const BANNER_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif"] as const;
/** Formats accepted by Discord for the cover of an event */
export const BANNER_TYPES = ["image/png", "image/jpeg", "image/gif"];
/** Extension of the copy of a banner in the logs, by content type */
export const BANNER_TYPE_EXTENSIONS: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/gif": "gif",
};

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
/** Maximum length of the fields of an entry of the random weather */
export const RANDOM_WEATHER_LIMITS = { emoji: 64, short: 50, long: 200, weight: 3 };
/** Length of the long text of an entry, once displayed in the list */
export const RANDOM_WEATHER_DISPLAY_LONG = 80;
/** Discord allows 4000 characters of text in a message, the rest is for the header */
export const MAX_RANDOM_WEATHER_LENGTH = 3000;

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

/** Units of `parse-duration`, by language */
export const DURATION_LOCALES: Record<string, DurationUnits> = {
	en,
	fr,
	es,
	de,
	pt,
	ru,
	ja,
	zh,
};
export const DURATION_LOCALE_KEYS = Object.keys(DURATION_LOCALES) as Array<
	keyof typeof DURATION_LOCALES
>;

export enum LocalePrimary {
	// noinspection JSUnusedGlobalSymbols
	French = "Français",
	English = "English",
}

export const eventKey = (scheduleId: string, startIso: string): EventKey =>
	`${scheduleId}:${startIso}`;
export const wizardKey = (guildId: string, userId: string): WizardKey =>
	`${guildId}:${userId}`;
