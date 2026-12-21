import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import type { EClient } from "@/client";
import {
	button,
	buttonRow,
	canManage,
	notice,
	panelMessage,
	replyError,
	separator,
	text,
	truncate,
} from "@/commands/components";
import { processTemplateChannels } from "@/cron/channels";
import {
	COLORS,
	LimitedMap,
	MAX_RANDOM_WEATHER,
	MAX_RANDOM_WEATHER_LENGTH,
	type PanelInteraction,
	RANDOM_WEATHER_DISPLAY_LONG,
	RANDOM_WEATHER_LIMITS,
	RANDOM_WEATHER_PREFIX,
	type RandomWeatherAction,
	type RandomWeatherEntry,
	TEMPLATES,
	type WeatherT,
} from "@/interface";
import { tFn } from "@/localization";
import { log } from "@/logs";
import {
	activePool,
	drawWeather,
	isRandomMode,
	localizePreset,
	mergePools,
	presetPool,
} from "@/randomWeather";
import { fingerprint, getSettings } from "@/utils";

/**
 * Custom ids: `randomWeather:<action>`, `randomWeather:<edit|delete>:<revision>` for the selects,
 * and `randomWeather:save:<new|index:revision>` for the modal.
 * The revision is the fingerprint of the list the panel was built from: an action sent from an
 * outdated panel is refused, as its indexes may point to other entries.
 */
const id = (action: RandomWeatherAction, extra?: string | number) =>
	extra === undefined
		? `${RANDOM_WEATHER_PREFIX}:${action}`
		: `${RANDOM_WEATHER_PREFIX}:${action}:${extra}`;

/**
 * Only the channels whose template shows the weather: the other messages would be sent again
 * and the other names computed again for nothing.
 */
function weatherChannels(channels?: LimitedMap<string, string>) {
	if (!channels) return undefined;
	const kept = new LimitedMap<string, string>(channels.size);
	for (const [channelId, template] of channels)
		if (Object.values(TEMPLATES.weather).some((tpl) => template.search(tpl) !== -1))
			kept.set(channelId, template);
	return kept.size > 0 ? kept : undefined;
}

function savePool(client: EClient, guild: Djs.Guild, pool: RandomWeatherEntry[]) {
	client.settings.set(guild.id, pool, "templates.weather.pool");
	// An empty list draws nothing: the random weather drawn before must not stay displayed
	const settings = client.settings.get(guild.id);
	const weather = settings?.templates.weather;
	if (pool.length === 0 && isRandomMode(weather) && weather?.currentValue) {
		client.settings.delete(guild.id, "templates.weather.currentValue");
		// The cron draws nothing from now on: the channels are refreshed here
		void processTemplateChannels(
			guild,
			client,
			weatherChannels(settings?.renameChannels),
			weatherChannels(settings?.textChannels)
		).catch((err) => console.error(`[${guild.id}] Failed to refresh the channels:`, err));
	}
}

function logPool(
	client: EClient,
	guild: Djs.Guild,
	userId: string,
	line: (ul: TFunction) => string
) {
	void log(client, guild, userId, (ul) => ({
		title: ul("randomWeather.log"),
		lines: [line(ul)],
		color: COLORS.info,
	}));
}

/** Panel listing the entries of the random weather, with the actions to manage them */
export function buildRandomWeatherPanel(weather: WeatherT, ul: TFunction, info?: string) {
	// Undefined: the prefab list is in use. Empty: the list was cleared
	const custom = weather.pool !== undefined;
	const pool = weather.pool ?? [];
	const random = weather.mode === "random";
	const shown = activePool(weather, ul);
	const head = (entry: RandomWeatherEntry, i: number) =>
		`**${i + 1}.** ${entry.emoji} **${entry.short}** · ×${entry.weight ?? 1}`;
	let entries = shown
		.map(
			(entry, i) =>
				`${head(entry, i)}\n-# ${truncate(entry.long, RANDOM_WEATHER_DISPLAY_LONG)}`
		)
		.join("\n");
	// Discord limits the text of a whole message: drop the long texts if needed
	if (entries.length > MAX_RANDOM_WEATHER_LENGTH)
		entries = truncate(shown.map(head).join("\n"), MAX_RANDOM_WEATHER_LENGTH);

	const container = new Djs.ContainerBuilder()
		.setAccentColor(random ? COLORS.active : COLORS.paused)
		.addTextDisplayComponents(
			text(`## ${ul("randomWeather.panel.title")}`),
			text(
				[
					random ? ul("randomWeather.panel.modeOn") : ul("randomWeather.panel.modeOff"),
					!custom
						? ul("randomWeather.panel.usingPreset")
						: pool.length > 0
							? ul("randomWeather.panel.custom", { count: pool.length })
							: ul("randomWeather.panel.cleared"),
					`-# ${pool.length}/${MAX_RANDOM_WEATHER} · ${ul("randomWeather.panel.noRepeat")} : ${
						weather.noRepeat ? "✅" : "❌"
					}`,
				].join("\n")
			)
		);
	// A cleared list has nothing to display, and Discord refuses an empty text
	if (entries)
		container.addSeparatorComponents(separator()).addTextDisplayComponents(text(entries));

	if (info) container.addTextDisplayComponents(text(`-# ${info}`));

	container.addActionRowComponents(
		buttonRow(
			button(id("add"), ul("randomWeather.button.add"))
				.setEmoji("➕")
				.setStyle(Djs.ButtonStyle.Primary)
				.setDisabled(pool.length >= MAX_RANDOM_WEATHER),
			button(id("import"), ul("randomWeather.button.import")).setEmoji("📥"),
			button(id("repeat"), ul("randomWeather.panel.noRepeat"))
				.setEmoji("🔁")
				.setStyle(weather.noRepeat ? Djs.ButtonStyle.Success : Djs.ButtonStyle.Secondary),
			button(id("test"), ul("randomWeather.button.test")).setEmoji("🎲"),
			button(id("clear"), ul("randomWeather.button.clear"))
				.setEmoji("🗑️")
				.setStyle(Djs.ButtonStyle.Danger)
				.setDisabled(custom && pool.length === 0)
		)
	);

	if (pool.length > 0) {
		const revision = fingerprint(pool);
		const options = () =>
			pool.map((entry, i) =>
				new Djs.StringSelectMenuOptionBuilder()
					.setLabel(truncate(`${i + 1}. ${entry.short}`, 100))
					.setDescription(truncate(entry.long, 100))
					.setValue(String(i))
			);
		container.addActionRowComponents(
			new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(
				new Djs.StringSelectMenuBuilder()
					.setCustomId(id("edit", revision))
					.setPlaceholder(ul("randomWeather.select.edit"))
					.addOptions(options())
			),
			new Djs.ActionRowBuilder<Djs.StringSelectMenuBuilder>().addComponents(
				new Djs.StringSelectMenuBuilder()
					.setCustomId(id("delete", revision))
					.setPlaceholder(ul("randomWeather.select.delete"))
					.setMinValues(1)
					.setMaxValues(pool.length)
					.addOptions(options())
			)
		);
	}
	container.addActionRowComponents(
		buttonRow(
			button(id("done"), ul("randomWeather.button.done"))
				.setEmoji("✅")
				.setStyle(Djs.ButtonStyle.Success)
		)
	);
	return [container];
}

function buildConfirmClear(ul: TFunction, revision: string) {
	return [
		notice(ul("randomWeather.clear.confirm"), COLORS.danger).addActionRowComponents(
			buttonRow(
				button(id("confirmClear", revision), ul("randomWeather.button.clear")).setStyle(
					Djs.ButtonStyle.Danger
				),
				button(id("back"), ul("common.cancel"))
			)
		),
	];
}

function buildModal(
	ul: TFunction,
	index?: number,
	entry?: RandomWeatherEntry,
	revision?: string
) {
	const field = (
		key: keyof typeof RANDOM_WEATHER_LIMITS,
		style: Djs.TextInputStyle,
		value?: string
	) => {
		const input = new Djs.TextInputBuilder()
			.setCustomId(key)
			.setStyle(style)
			.setMaxLength(RANDOM_WEATHER_LIMITS[key])
			.setRequired(key === "emoji" || key === "short");
		if (value) input.setValue(value);
		return new Djs.LabelBuilder()
			.setLabel(ul(`randomWeather.modal.${key}.label`))
			.setDescription(
				ul(`randomWeather.modal.${key}.description`, {
					placeholder: `{{weather:${key}}}`,
				})
			)
			.setTextInputComponent(input);
	};

	return new Djs.ModalBuilder()
		.setCustomId(id("save", index === undefined ? "new" : `${index}:${revision}`))
		.setTitle(
			index === undefined
				? ul("randomWeather.modal.addTitle")
				: ul("randomWeather.modal.editTitle")
		)
		.setLabelComponents(
			field("emoji", Djs.TextInputStyle.Short, entry?.emoji),
			field("short", Djs.TextInputStyle.Short, entry?.short),
			field("long", Djs.TextInputStyle.Paragraph, entry?.long),
			field(
				"weight",
				Djs.TextInputStyle.Short,
				entry?.weight !== undefined ? String(entry.weight) : undefined
			)
		);
}

/** `/variables random_weather`: display the panel, only to the user */
export function randomWeatherPanel(
	client: EClient,
	interaction: Djs.ChatInputCommandInteraction
) {
	const data = getSettings(client, interaction.guild!, interaction.locale);
	const { ul } = tFn(interaction.locale, interaction.guild!, data);
	const message = panelMessage(buildRandomWeatherPanel(data.templates.weather, ul));
	return interaction.reply({
		...message,
		flags: message.flags | Djs.MessageFlags.Ephemeral,
	});
}

export async function handleRandomWeather(
	interaction: PanelInteraction,
	client: EClient
) {
	const guild = interaction.guild!;
	const data = getSettings(client, guild, interaction.locale);
	const { ul } = tFn(interaction.locale, guild, data);
	if (!(await canManage(interaction, ul))) return;

	const weather = data.templates.weather;
	const pool = weather.pool ?? [];
	const [, action, extra, revision] = interaction.customId.split(":") as [
		string,
		RandomWeatherAction,
		string?,
		string?,
	];
	const userId = interaction.user.id;
	const update = (w: WeatherT, info?: string) => {
		const panel = panelMessage(buildRandomWeatherPanel(w, ul, info));
		if (interaction.isModalSubmit() && !interaction.isFromMessage())
			return interaction.reply({
				...panel,
				flags: panel.flags | Djs.MessageFlags.Ephemeral,
			});
		return (interaction as Djs.MessageComponentInteraction).update(panel);
	};

	if (interaction.isModalSubmit()) {
		if (action !== "save") return;
		return saveEntry(interaction, client, weather, ul, extra, revision, update);
	}

	if (interaction.isStringSelectMenu()) {
		// The panel is outdated: its indexes may point to other entries
		if (extra !== fingerprint(pool))
			return update(weather, ul("randomWeather.error.notFound"));
		const indexes = interaction.values.map(Number).filter((i) => pool[i] !== undefined);
		if (action === "edit") {
			const index = indexes[0];
			if (index === undefined) return update(weather);
			return interaction.showModal(
				buildModal(ul, index, localizePreset(pool[index]!, ul), extra)
			);
		}
		if (action === "delete") {
			const newPool = pool.filter((_, i) => !indexes.includes(i));
			savePool(client, guild, newPool);
			const removed = pool.filter((_, i) => indexes.includes(i)).map((e) => e.short);
			logPool(
				client,
				guild,
				userId,
				(l) =>
					`${l("randomWeather.delete.success", { count: removed.length })} (${removed.join(", ")})`
			);
			return update(
				{ ...weather, pool: newPool },
				ul("randomWeather.delete.success", { count: removed.length })
			);
		}
		return;
	}
	if (!interaction.isButton()) return;

	switch (action) {
		case "add":
			return interaction.showModal(buildModal(ul));
		case "import": {
			// Prefab entries saved in another language are translated, so they aren't added twice
			const current = pool.map((entry) => localizePreset(entry, ul));
			const merged = mergePools(current, presetPool(ul), MAX_RANDOM_WEATHER);
			savePool(client, guild, merged.pool);
			const message = (l: TFunction) =>
				[
					l("randomWeather.import.success", { count: merged.added }),
					merged.overflow > 0
						? l("randomWeather.import.overflow", { count: merged.overflow })
						: "",
				]
					.filter(Boolean)
					.join(" ");
			if (merged.added > 0) logPool(client, guild, userId, message);
			return update({ ...weather, pool: merged.pool }, message(ul));
		}
		case "repeat": {
			const noRepeat = !weather.noRepeat;
			client.settings.set(guild.id, noRepeat, "templates.weather.noRepeat");
			return update({ ...weather, noRepeat });
		}
		case "test": {
			const drawn = drawWeather(activePool(weather, ul));
			return replyError(
				interaction,
				drawn
					? ul("randomWeather.test", {
							emoji: drawn.emoji,
							short: drawn.short,
							long: drawn.long,
						})
					: ul("randomWeather.empty")
			);
		}
		case "done": {
			// Close the panel: the list is saved on each change already
			const count = (weather.pool ?? activePool(weather, ul)).length;
			return interaction.update(
				panelMessage([notice(ul("randomWeather.done", { count }), COLORS.active)])
			);
		}
		case "clear":
			return interaction.update(
				panelMessage(buildConfirmClear(ul, fingerprint(weather.pool)))
			);
		case "confirmClear":
			// The list changed since the confirmation was displayed: show it again before clearing
			if (extra !== fingerprint(weather.pool))
				return update(weather, ul("randomWeather.clear.outdated"));
			savePool(client, guild, []);
			logPool(client, guild, userId, (l) => l("randomWeather.clear.success"));
			return update({ ...weather, pool: [] }, ul("randomWeather.clear.success"));
		default:
			return update(weather);
	}
}

async function saveEntry(
	interaction: Djs.ModalSubmitInteraction,
	client: EClient,
	weather: WeatherT,
	ul: TFunction,
	target: string | undefined,
	revision: string | undefined,
	update: (w: WeatherT, info?: string) => Promise<unknown>
) {
	const guild = interaction.guild!;
	// read again: the list may have changed since the modal was opened
	const saved = client.settings.get(guild.id)?.templates.weather.pool;
	// Without a custom list, the prefab one is in use: start from it rather than replace it
	const pool = saved ? [...saved] : presetPool(ul);
	const value = (key: keyof typeof RANDOM_WEATHER_LIMITS) =>
		interaction.fields.getTextInputValue(key).trim();
	const emoji = value("emoji");
	const short = value("short");
	const long = value("long") || short;
	const rawWeight = value("weight");
	const weight = rawWeight ? Number(rawWeight) : 1;

	if (!emoji || !short)
		return replyError(interaction, ul("randomWeather.error.required"));
	if (!Number.isInteger(weight) || weight < 1 || weight > 100)
		return replyError(interaction, ul("randomWeather.error.weight"));

	const entry: RandomWeatherEntry = { emoji, short, long, weight };
	let message: (l: TFunction) => string;
	if (target === "new") {
		if (pool.length >= MAX_RANDOM_WEATHER)
			return replyError(
				interaction,
				ul("randomWeather.error.full", { max: MAX_RANDOM_WEATHER })
			);
		pool.push(entry);
		message = (l) => l("randomWeather.add.success", { short });
	} else {
		const index = Number(target);
		// The list changed since the modal was opened: the index may point to another entry
		if (
			!Number.isInteger(index) ||
			pool[index] === undefined ||
			revision !== fingerprint(saved)
		)
			return replyError(interaction, ul("randomWeather.error.notFound"));
		const before = pool[index]!.short;
		pool[index] = entry;
		message = (l) =>
			l("randomWeather.edit.success", { short }) +
			(before !== short ? ` (${before})` : "");
	}
	savePool(client, guild, pool);
	logPool(client, guild, interaction.user.id, message);
	return update({ ...weather, pool }, message(ul));
}
