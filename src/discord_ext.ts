/** biome-ignore-all lint/suspicious/noExplicitAny: Djs simplification */
import * as Djs from "discord.js";
import type { TranslationKey } from "@/interface";
import { cmdLn, t } from "@/localization";

declare module "discord.js" {
	interface SlashCommandBuilder {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandSubcommandBuilder {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	// noinspection JSClassNamingConvention
	interface SlashCommandSubcommandGroupBuilder {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandStringOption {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandBooleanOption {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandChannelOption {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandRoleOption {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandNumberOption {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandIntegerOption {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandMentionableOption {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandUserOption {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}

	interface SlashCommandAttachmentOption {
		setNames(key: TranslationKey): this;
		setDescriptions(key: TranslationKey): this;
	}
}

const SET_NAMES_IMPL = function (this: any, key: TranslationKey) {
	return this.setName(t(key)).setNameLocalizations(cmdLn(key));
};

const SET_DESCRIPTIONS_IMPL = function (this: any, key: TranslationKey) {
	return this.setDescription(t(key)).setDescriptionLocalizations(cmdLn(key, true));
};

/**
 * Generic helper to apply setNames and setDescriptions methods to multiple prototypes.
 * Reduces duplication and ensures consistency across all builder types.
 *
 * @param prototypes - Array of constructor prototypes to extend
 */
function applyLocalizationMethods(prototypes: (object | undefined)[]) {
	for (const prototype of prototypes) {
		if (prototype) {
			Object.defineProperty(prototype, "setNames", { value: SET_NAMES_IMPL });
			Object.defineProperty(prototype, "setDescriptions", {
				value: SET_DESCRIPTIONS_IMPL,
			});
		}
	}
}

// Apply localization methods to all Discord.js builders and options
applyLocalizationMethods([
	// Command builders
	Djs.SlashCommandBuilder.prototype,
	Djs.SlashCommandSubcommandBuilder.prototype,
	Djs.SlashCommandSubcommandGroupBuilder.prototype,
	// Option types
	Djs.SlashCommandStringOption.prototype,
	Djs.SlashCommandBooleanOption.prototype,
	Djs.SlashCommandChannelOption.prototype,
	Djs.SlashCommandRoleOption.prototype,
	Djs.SlashCommandNumberOption.prototype,
	Djs.SlashCommandIntegerOption.prototype,
	Djs.SlashCommandMentionableOption.prototype,
	Djs.SlashCommandUserOption.prototype,
	Djs.SlashCommandAttachmentOption.prototype,
]);
