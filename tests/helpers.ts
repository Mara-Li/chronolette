import "uniformize";
import { ComponentType } from "discord.js";
import { expect } from "vitest";
import i18n from "../src/localization/init";

export const ul = i18n.getFixedT("fr");

// biome-ignore lint/suspicious/noExplicitAny: generic walk through the components
type Json = any;

/** Serialize the components, which validates them, and list them with their children */
export function flatten(components: { toJSON(): unknown }[]): Json[] {
	const walk = (items: Json[]): Json[] =>
		items.flatMap((c) => [
			c,
			...walk(
				[
					...(c.components ?? []),
					// Groups of an actions menu, and items of a collapsible
					...(c.groups ?? []).flatMap((group: Json) => group.components),
					...(c.type === ComponentType.Collapsible ? c.items : []).flatMap(
						(item: Json) => item.components
					),
					c.accessory,
					c.component,
				].filter(Boolean)
			),
		]);
	return walk(components.map((c) => c.toJSON()));
}

export const ids = (components: Json[]): string[] =>
	components.flatMap((c) => c.custom_id ?? []);

/** Check the limits of a V2 message */
export function expectValid(components: Json[]) {
	const length = components
		.filter((c) => c.type === ComponentType.TextDisplay)
		.reduce((sum, c) => sum + c.content.length, 0);
	expect(components.length).toBeLessThanOrEqual(40);
	expect(length).toBeLessThanOrEqual(4000);
	expect(new Set(ids(components)).size).toBe(ids(components).length);
}
