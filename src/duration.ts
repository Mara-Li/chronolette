import parse from "parse-duration";
import { DURATION_LOCALE_KEYS, DURATION_LOCALES } from "@/interface/constant";

export function normalizeLocale(discordLocale?: string): keyof typeof DURATION_LOCALES {
	const raw = (discordLocale ?? "").toLowerCase(); // ex: "fr", "en-US", "pt-BR"
	const base = raw.split("-")[0]; // "fr", "en", "pt"
	return base in DURATION_LOCALES ? (base as keyof typeof DURATION_LOCALES) : "en";
}

export function parseDurationLocalized(input: string, discordLocale?: string): number {
	const prevUnit = parse.unit;
	const localeKey = normalizeLocale(discordLocale);
	const tryLocales = [
		localeKey,
		...DURATION_LOCALE_KEYS.filter((key) => key !== localeKey),
	];
	try {
		for (const key of tryLocales) {
			parse.unit = DURATION_LOCALES[key];
			const ms = parse(input);
			if (ms != null) return ms;
		}
		throw new Error(`Invalid duration: "${input}"`);
	} finally {
		parse.unit = prevUnit; // restore to avoid affecting other calls
	}
}

/** Same as `parseDurationLocalized`, but gives null if the duration is invalid or not positive. */
export function tryParseDuration(input: string, discordLocale?: string): number | null {
	try {
		const ms = parseDurationLocalized(input, discordLocale);
		return ms > 0 ? ms : null;
	} catch {
		return null;
	}
}
