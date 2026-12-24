import type * as Djs from "discord.js";
import type { ParseKeys, TFunction } from "i18next";
import type parse from "parse-duration";
import type { LimitedMap } from "./limitedMap";

/** Click on a button, or on an action of a menu */
export type ClickInteraction = Djs.ButtonInteraction | Djs.MenuActionItemInteraction;

/** Interactions triggered by a component or a modal of the bot */
export type PanelInteraction =
	ClickInteraction | Djs.StringSelectMenuInteraction | Djs.ModalSubmitInteraction;

export type PanelAction =
	| "select"
	| "show"
	| "pause"
	| "resume"
	| "config"
	| "edit"
	| "delete"
	| "confirm"
	// close the panel
	| "done"
	// on every schedule
	| "pauseAll"
	| "resumeAll"
	| "deleteAll"
	| "confirmAll";

export type WizardAction =
	| "select"
	| "modify"
	| "add"
	| "remove"
	| "removeBanner"
	| "blocks"
	| "summary"
	| "settings"
	| "startDate"
	| "ongoing"
	| "ignore"
	| "confirm"
	| "cancel"
	// modals
	| "block"
	| "saveSettings"
	| "saveStartDate";

export type Variable = "date" | "count" | "weather";

/** Any key of the translation files */
export type TranslationKey = ParseKeys;

/** Banner downloaded in memory, ready to be sent in the logs */
export type BannerFile = { label: string; file: Djs.AttachmentBuilder };

/**
 * A setting that may have changed: its name, its previous value and its new one, compared as
 * they are, then displayed with `format` if given
 */
export type Change = [
	name: (ul: TFunction) => string,
	before: unknown,
	after: unknown,
	format?: (value: never) => unknown,
];

export type Templates = {
	date: {
		format: string;
		cron: string;
		start: string;
		step: number;
		timezone: string;
		currentValue: string;
		computeAtStart: boolean;
		stopped?: boolean;
	};
	count: {
		start: number;
		step: number;
		decimal: number;
		cron: string;
		currentValue: number;
		computeAtStart: boolean;
		stopped?: boolean;
	};
	weather: {
		location: string;
		computeAtStart: boolean;
		cron?: string;
		currentValue?: WeatherValue;
		stopped?: boolean;
		/**
		 * `real` fetches the weather from the API for `location`,
		 * `random` draws an entry from `pool` (or from the preset when there is no pool).
		 * Undefined means `real`.
		 */
		mode?: WeatherMode;
		/** Custom list for the random mode. Undefined = localized preset, empty = nothing is drawn. */
		pool?: RandomWeatherEntry[];
		/** Avoid drawing the same entry twice in a row in random mode. */
		noRepeat?: boolean;
		/** Last random draw, used by `noRepeat` when there is no cron value. */
		lastDraw?: WeatherValue;
		/**
		 * If the city name rendered by the result should be removed or replaced
		 */
		replaceName?: string;
	};
};

export type WeatherValue = {
	emoji: string;
	long: string;
	short: string;
	/** Key of the prefab entry it comes from: only these are translated when the language changes */
	preset?: string;
};

export type WeatherMode = "real" | "random";

export type RandomWeatherEntry = WeatherValue & {
	/** Relative probability, defaults to 1. */
	weight?: number;
};

/**
 * Values shared between several `processTemplate` calls on the same target
 * (e.g. the name and the description of one event), so that a random draw stays consistent.
 */
export type TemplateContext = {
	weather?: WeatherValue;
};

export type ChannelT = {
	id: string;
	template: string;
};

/**
 * Map of channel IDs to their rename format strings
 * e.g., { "123456789012345678": "New Channel Name {count}" }
 * where {count} is a placeholder for a dynamic value
 * used for renaming channels based on templates
 * @type {Map<string, string>}
 * @max entries 5
 */
export type RenameChannel = LimitedMap<string, string>; // channelId -> Name
export type ChannelTextT = LimitedMap<string, string>; // channelId -> Text
export type WeatherT = Templates["weather"];
export type DateT = Templates["date"];
export type CountT = Templates["count"];

/**
 * Structure for a recurring event
 */
type StartSpec = { hhmm: string; zone: string };

/** Attachment of a message of the logs, whose URL can be refreshed by fetching the message */
export type StoredBanner = {
	channelId: string;
	messageId: string;
	name: string;
};

export type BannerSpec = {
	url: string; // expires after a day
	contentType: string | null;
	stored?: StoredBanner;
};

export type Schedule = {
	scheduleId: string; //uuid or another unique id
	labels: string[]; // ["A","B","C"]
	blockMs: number; // parse-duration
	start: StartSpec; // { hhmm:"21:00", zone:"Europe/Paris" }
	lenMs: number; // parse-duration
	anchorISO: string; // YYYY-MM-DD (start of local day)
	nextBlockIndex: number;
	/** Index of the block already started whose event still has to be created; `true` in older data */
	createOngoing?: number | boolean;
	/**
	 * Set just before asking Discord for the event of the ongoing block, removed once its row is
	 * saved: if it is left, the bot stopped in between and the event may exist without a row.
	 * `name` and `end` find the event; the block is kept as it was asked, as the settings may
	 * change before it is found.
	 */
	ongoingRequest?: {
		index: number;
		name: string;
		end: number;
		start: { iso: string; zone: string };
		label: string;
		lenMs: number;
		bannerUrl?: string;
	};
	/**
	 * The log of the creation or the edition of the schedule has not been sent yet. `id` tells
	 * it from the one of a later edition, saved while it was being sent.
	 */
	pendingLog?: { id: string; kind: "created" | "edited"; userId: string };
	active: boolean;
	createdBy: string;
	createdAt: number;
	location: string;
	locationType: Djs.GuildScheduledEventEntityType;
	description?: Record<string, string>; // label -> description
	banners?: Record<string, BannerSpec>; //cover image hash
};

export type EventRow = {
	scheduleId: string; // link to Schedule
	discordEventId?: string;
	label: string;
	start: { iso: string; zone: string };
	lenMs: number;
	status: "created" | "done" | "canceled";
	createdAt: number;
	locationSnapshot?: string; // to keep track of location at creation time
	descriptionSnapshot?: string; // to keep track of description at creation time
	locationTypeSnapshot?: Djs.GuildScheduledEventEntityType;
	bannerHash?: string;
	bannerUrl?: string; // upload the event cover was made from, to know if it is still the banner
};
/*
	key = `${scheduleId}:${start.iso}`
*/
export type EventKey = `${string}:${string}`; // scheduleId:startISO

export type EventGuildData = {
	schedules: Record<string, Schedule>; // scheduleId -> Schedule records
	events: Record<EventKey, EventRow>; // scheduleId -> EventRow records
	settings?: {
		zone?: string;
		futurMinBlock: number;
		language?: Djs.Locale;
		autoRenameChannel?: boolean;
		logs?: string; // channel of the logs, disabled when unset
	};
	templates: Templates;
	renameChannels?: RenameChannel;
	textChannels?: ChannelTextT;
};

/** Part of a schedule edited by the modal of the settings */
export type ScheduleSettings = Pick<
	Schedule,
	"blockMs" | "lenMs" | "start" | "location" | "locationType"
>;

export type ConfigChanges = Partial<
	Pick<Schedule, "blockMs" | "lenMs" | "location" | "locationType">
> & { hhmm?: string; zone?: string };

/**
 * Why the settings were not applied: the schedule was deleted, its settings changed since
 * `revision`, or some events could not be deleted (their number). `notEdited`: the settings
 * were saved, but some events could not be edited on Discord and keep the previous ones.
 */
export type ConfigFailure = "missing" | "outdated" | number | { notEdited: number };

/** Raw content of the modal of the settings */
export type ConfigValues = {
	block: string;
	len: string;
	start: string; // "21:00 Europe/Paris"
	locationText: string;
	channel?: { id: string; type: Djs.ChannelType };
};

export type WizardState = {
	guildId: string;
	userId: string;
	view: "blocks" | "summary";
	current: number; // displayed block (1-based)
	zone: string; // used when the settings don't give any
	settings?: ScheduleSettings; // undefined until valid ones are given
	draft?: ConfigValues; // last input, kept to be corrected
	error?: string; // why the draft is invalid
	anchorISO?: string; // today by default
	createOngoing?: number; // index of the block already started to create too, as displayed
	revision?: number; // incremented when the blocks change, to detect the outdated modals
	labels: string[];
	descriptions: Record<string, string>;
	banners: Record<string, BannerSpec>;
	createdBy: string;
	startedAt: number;
	editingScheduleId?: string; // If set, we're editing an existing schedule
	scheduleId?: string; // id reserved for the schedule created, once a confirmation started
};

/**
 * key = `${guildId}:${userId}`
 */
export type WizardKey = `${string}:${string}`;

/** Part of the state of a wizard that identifies it in the custom ids */
export type WizardId = Pick<WizardState, "userId" | "startedAt">;

/** Result of the confirmation of a wizard */
export type CommittedWizard = {
	scheduleId: string;
	schedule: Schedule;
	files: BannerFile[];
	ongoingExpired: boolean;
	/** Saved by a previous confirmation, interrupted before the draft was consumed */
	isReplay?: boolean;
	/**
	 * The log can be sent by this confirmation. Otherwise another one is sending the log of the
	 * same schedule, and sends this one next.
	 */
	isReserved: boolean;
};

/** Event created on Discord, whose row still has to be saved */
export type CreatedEvent = { key: EventKey; row: EventRow };

/** Options of the panel of the schedules */
export type PanelOptions = {
	data: EventGuildData;
	scheduleId: string;
	ul: TFunction;
	locale: string;
	/** Gives the cover of an event of this label, whose URL never expires. */
	getCover?: (label: string) => string | null | undefined;
	/** Replace the actions by a confirmation of the deletion of this schedule, or of all */
	confirmDelete?: "one" | "all";
	/** Opened for a given schedule: hide the actions on all of them */
	isSingle?: boolean;
};

/** Settings of a schedule, as displayed in the panels */
export type DisplayedSettings = ScheduleSettings &
	Pick<Schedule, "createdBy"> & { anchor?: string };

/** Line of the panel of the variables */
export type VariableField = [name: string, value: string | number | undefined];

export type RandomWeatherAction =
	| "add"
	| "import"
	| "repeat"
	| "test"
	| "clear"
	| "confirmClear"
	| "back"
	| "edit"
	| "delete"
	| "save"
	| "done";

/** Content of a message of the logs */
export type LogContent = { title: string; lines?: string[]; color?: number };

/** Units recognized by `parse-duration` */
export type DurationUnits = typeof parse.unit;
