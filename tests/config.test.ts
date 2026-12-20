import { globSync, readFileSync } from "node:fs";
import { ChannelType, type Guild, GuildScheduledEventEntityType } from "discord.js";
import { DateTime } from "luxon";
import { describe, expect, it, vi } from "vitest";
import type { EClient } from "../src/client";
import { tryParseDuration } from "../src/duration";
import type { EventGuildData, Schedule } from "../src/interfaces";
import en from "../src/localization/locales/en.json";
import fr from "../src/localization/locales/fr.json";
import { expectValid, flatten, ids, ul } from "./helpers";

vi.mock("enmap", () => ({ default: class {} }));

const { buildConfigModal, configValues, editableDuration, parseAnchor, parseConfig } =
	await import("../src/commands/schedule/config");
const { schedule: command } = await import("../src/commands/schedule");
const { buildSettingsPanel } = await import("../src/commands/settingsPanel");
const { buildVariablesPanel } = await import("../src/commands/template/panel");
const { processTemplate } = await import("../src/commands/template/count");
const { defaultTemplate } = await import("../src/utils");

const schedule = {
	blockMs: 172800000,
	lenMs: 5400000,
	start: { hhmm: "21:00", zone: "Europe/Paris" },
	location: "Online",
	locationType: GuildScheduledEventEntityType.External,
} as Schedule;
const values = {
	block: editableDuration(schedule.blockMs, "fr"),
	len: editableDuration(schedule.lenMs, "fr"),
	start: "21:00 Europe/Paris",
	locationText: "Online",
};
const parse = (changed: object, s = schedule) =>
	parseConfig({ ...values, ...changed }, s, ul, "fr");
const voice = { id: "42", type: ChannelType.GuildVoice as ChannelType };

describe("config of a schedule", () => {
	it.each(["fr", "en-US", "de", "es-ES", "ja"])("reads back its durations in %s", (l) => {
		for (const ms of [172800000, 129600000, 5400000, 61000, 2678400000, 90061000])
			expect(tryParseDuration(editableDuration(ms, l), l)).toBe(ms);
	});

	it("builds a valid modal", () => {
		expect(
			flatten([buildConfigModal("id", configValues(schedule, "fr"), ul)])
		).toHaveLength(11);
		const s = { ...schedule, location: "123456789012345678", locationType: 2 };
		expect(flatten([buildConfigModal("id", configValues(s, "fr"), ul)])).toHaveLength(11);
	});

	it("keeps only the changes", () => {
		expect(parse({})).toEqual({ changes: {} });
		expect(parse({ len: "2h", start: "20:30" })).toEqual({
			changes: { lenMs: 7200000, hhmm: "20:30" },
		});
	});

	it("refuses the blocks shorter than a minute", () => {
		expect(parse({ block: "30s" })).toEqual({
			error: ul("error.blockTooShort", { lenStr: "30s" }),
		});
		expect(parse({ block: "90s" })).toEqual({ changes: { blockMs: 90000 } });
	});

	it("refuses an invalid duration when there was none before", () => {
		const empty = { ...schedule, blockMs: Number.NaN };
		expect(parse({ block: editableDuration(Number.NaN, "fr") }, empty)).toHaveProperty(
			"error"
		);
	});

	it("switches the location", () => {
		expect(parse({ channel: voice })).toEqual({
			changes: { location: "42", locationType: GuildScheduledEventEntityType.Voice },
		});
		const s = { ...schedule, location: "42", locationType: 2 };
		expect(parse({ channel: voice }, s)).toEqual({
			changes: {
				location: "Online",
				locationType: GuildScheduledEventEntityType.External,
			},
		});
	});

	it.each([
		{ len: "abc" },
		{ start: "25:00" },
		{ start: "21:00 Mars/Base" },
		{ locationText: "" },
		{ locationText: "Elsewhere", channel: voice },
	])("refuses %o", (changed) => {
		expect(parse(changed)).toHaveProperty("error");
	});
});

describe("parseAnchor", () => {
	const zone = "Europe/Paris";
	const today = DateTime.now().setZone(zone).toISODate()!;

	it("accepts today and the custom format", () => {
		expect(parseAnchor(today, zone, ul, "fr")).toEqual({ anchorISO: today });
		expect(parseAnchor("25/12/2099", zone, ul, "fr", "dd/MM/yyyy")).toEqual({
			anchorISO: "2099-12-25",
		});
	});

	it("falls back to ISO when Luxon can't read the format", () => {
		expect(parseAnchor("2099-12-25", zone, ul, "fr", "dd/MM/yyyy HH:mm a")).toEqual({
			anchorISO: "2099-12-25",
		});
		expect(parseAnchor("nope", zone, ul, "fr", "dd/MM/yyyy HH:mm a")).toEqual({
			error: expect.stringContaining("YYYY-MM-DD"),
		});
	});

	it.each(["2020-01-01", "tomorrow"])("refuses %s", (day) => {
		expect(parseAnchor(day, zone, ul, "fr")).toHaveProperty("error");
	});
});

describe("other panels", () => {
	const data = {
		templates: defaultTemplate(),
		schedules: {},
		events: {},
	} as EventGuildData;

	it("builds the settings", () => {
		const all = flatten(buildSettingsPanel(data, ul, "fr"));
		expectValid(all);
		expect(ids(all)).toContain("settings:renameOn");
	});

	it("builds the variables", () => {
		data.templates.count.stopped = true;
		const all = flatten(buildVariablesPanel(data, ul, "fr"));
		expectValid(all);
		expect(ids(all)).toEqual([
			"variables:pause:date",
			"variables:resume:count",
			"variables:pause:weather",
		]);
	});

	it("still displays a counter saved with too many decimals", () => {
		const data = { templates: defaultTemplate() } as EventGuildData;
		data.templates.count.decimal = 101;
		expect(() => buildVariablesPanel(data, ul, "fr")).not.toThrow();
	});

	it("replaces {{count}} but not {{date}}", () => {
		const templates = defaultTemplate();
		Object.assign(templates.count, { currentValue: 3, decimal: 0 });
		const client = { settings: { ensure: () => ({ templates }) } };
		const result = processTemplate(
			client as unknown as EClient,
			{ id: "1" } as Guild,
			"{{count}} {{date}}"
		);
		expect(result).toBe("3 {{date}}");
	});
});

describe("translations", () => {
	const keys = (o: object, prefix = ""): string[] =>
		Object.entries(o).flatMap(([k, v]) =>
			typeof v === "string" ? `${prefix}${k}` : keys(v, `${prefix}${k}.`)
		);
	const sources = globSync("src/**/*.ts").map((file) => readFileSync(file, "utf8"));

	it("has the same keys in every language", () => {
		expect(keys(fr).sort()).toEqual(keys(en).sort());
	});

	it("defines every key used by the code", () => {
		expect(sources.length).toBeGreaterThan(0);
		const used = sources.flatMap((s) =>
			[...s.matchAll(/\b(?:ul|t|name|setNames|setDescriptions)\(\s*"([\w.]+)"/g)].map(
				(m) => m[1]
			)
		);
		expect(used.length).toBeGreaterThan(100);
		const defined = new Set(keys(en));
		// A plural needs both of its forms
		const isDefined = (key: string) =>
			defined.has(key) || (defined.has(`${key}_one`) && defined.has(`${key}_other`));
		expect(used.filter((k) => !isDefined(k))).toEqual([]);
	});
});

describe("/schedule", () => {
	it("is a valid command", () => {
		const { options } = command.data.toJSON();
		const names = ["create", "manage"];
		expect(options?.map((o) => o.name)).toEqual(names);
		expect(options?.[1].name_localizations?.fr).toBe("gérer");
	});
});
