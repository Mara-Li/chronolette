import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import type { EClient } from "@/client";
import { canManage, panelMessage, replyError } from "@/commands/components";
import { setCount, setDate, setWeather } from "@/cron";
import {
	COLORS,
	CountJobs,
	DateJobs,
	type PanelInteraction,
	type Variable,
	WeatherJobs,
} from "@/interface";
import { t, tFn } from "@/localization";
import { log, variableName } from "@/logs";
import { getSettings } from "@/utils";
import { buildVariablesPanel, displayVariables } from "./panel";

const CRONS = {
	date: { jobs: DateJobs, start: setDate },
	count: { jobs: CountJobs, start: setCount },
	weather: { jobs: WeatherJobs, start: setWeather },
};

export function setVariablePaused(
	client: EClient,
	guild: Djs.Guild,
	variable: Variable,
	paused: boolean,
	userId: string
) {
	const { jobs, start } = CRONS[variable];
	// Saved first, as a cron doesn't start when its variable is stopped
	client.settings.set(guild.id, paused, `templates.${variable}.stopped`);
	if (paused) {
		jobs.get(guild.id)?.stop();
		jobs.delete(guild.id);
	} else start(guild, client);
	void log(client, guild, userId, (ul) => ({
		title: ul(paused ? "logs.paused" : "logs.resumed", {
			variable: variableName(variable, ul),
		}),
		color: paused ? COLORS.paused : COLORS.active,
	}));
}

export async function pauseTemplateVariable(
	client: EClient,
	interaction: Djs.ChatInputCommandInteraction
) {
	const guild = interaction.guild!;
	const settings = getSettings(client, guild, interaction.locale);
	const { ul } = tFn(interaction.locale, guild, settings);
	const choice = interaction.options.getString(t("template.name")) as
		| Variable
		| "all"
		| null;
	if (!choice) return displayVariables(interaction, client);
	const user = interaction.user.id;

	const content =
		choice === "all"
			? (["date", "count", "weather"] as const)
					.map((variable) => `- ${toggle(client, guild, variable, ul, user)}`)
					.join("\n")
			: toggle(client, guild, choice, ul, user);
	return interaction.reply({ content, flags: Djs.MessageFlags.Ephemeral });
}

function toggle(
	client: EClient,
	guild: Djs.Guild,
	variable: Variable,
	ul: TFunction,
	userId: string
) {
	const { cron, stopped } = client.settings.get(guild.id)!.templates[variable];
	if (variable === "weather" && !cron)
		return ul("template.weather.not_set", { variable: ul("weather.name") });
	setVariablePaused(client, guild, variable, !stopped, userId);
	return ul(`template.${variable}.${stopped ? "resume" : "pause"}`);
}

/** Buttons of the panel */
export async function handleVariables(interaction: PanelInteraction, client: EClient) {
	if (!interaction.isButton()) return;
	const guild = interaction.guild!;
	const data = getSettings(client, guild, interaction.locale);
	const { ul, locale } = tFn(interaction.locale, guild, data);
	if (!(await canManage(interaction, ul))) return;

	const [, action, variable] = interaction.customId.split(":") as [
		string,
		"pause" | "resume",
		Variable,
	];
	// The cron may have been removed since the panel was sent
	if (!data.templates[variable].cron)
		return replyError(
			interaction,
			ul("template.weather.not_set", { variable: ul("weather.name") })
		);
	setVariablePaused(client, guild, variable, action === "pause", interaction.user.id);
	const updated = client.settings.get(guild.id)!;
	await interaction.update(panelMessage(buildVariablesPanel(updated, ul, locale)));
}
