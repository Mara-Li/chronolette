import * as Djs from "discord.js";
import type { EventGuildData, TranslationKey } from "@/interface";
import i18next, { resources } from "./init";

export const t = i18next.getFixedT("en");

/** A translation function for each language of the bot */
export function allLn() {
	return Object.keys(resources).map((lang) => i18next.getFixedT(lang));
}

export function ln(userLang: Djs.Locale) {
	if (userLang === Djs.Locale.EnglishUS || userLang === Djs.Locale.EnglishGB)
		return i18next.getFixedT("en");
	const localeName = Object.entries(Djs.Locale).find(([name, abbr]) => {
		return name === userLang || abbr === userLang;
	});
	return i18next.getFixedT(localeName?.[1] ?? "en");
}

export function cmdLn(key: TranslationKey, toTitle?: boolean) {
	const localized: Djs.LocalizationMap = {};
	const allValidLocale = Object.entries(Djs.Locale);
	const allTranslatedLanguages = Object.keys(resources).filter(
		(lang) => !lang.includes("en")
	);
	for (const [name, Locale] of allValidLocale) {
		if (allTranslatedLanguages.includes(Locale)) {
			const ul = ln(name as Djs.Locale);
			const result = toTitle ? ul(key).toTitle() : ul(key);
			localized[Locale as Djs.Locale] = result;
		}
	}
	return localized;
}

export function tFn(
	interactionLocale: Djs.Locale,
	guild: Djs.Guild,
	settings?: EventGuildData
) {
	const locale = getLocale(interactionLocale, guild, settings);
	return { ul: ln(locale), locale };
}

function getLocale(
	interactionLocale: Djs.Locale,
	guild: Djs.Guild,
	settings?: EventGuildData
) {
	return (
		settings?.settings?.language ??
		guild.preferredLocale ??
		interactionLocale ??
		Djs.Locale.EnglishUS
	);
}
