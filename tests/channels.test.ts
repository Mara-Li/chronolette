import { describe, expect, it, vi } from "vitest";

vi.mock("enmap", () => ({ default: class {} }));
// The templates are given back as they are: only the channels that receive them matter here
vi.mock("../src/buffer/templates", () => ({
	processTemplate: async (text: string) => text,
}));

const { LimitedMap } = await import("../src/interfaces");
const { processTemplateChannels, usesVariable } = await import("../src/cron/channels");

const map = (entries: [string, string][]) => {
	const m = new LimitedMap<string, string>(10);
	for (const [id, text] of entries) m.set(id, text);
	return m;
};

describe("usesVariable", () => {
	it("finds each kind of weather placeholder", () => {
		expect(usesVariable("{{weather:short}}", "weather")).toBe(true);
		expect(usesVariable("{{WEATHER:emoji}}", "weather")).toBe(true);
		expect(usesVariable("{{count}}", "weather")).toBe(false);
	});

	it("finds the date and the counter", () => {
		expect(usesVariable("Day {{date}}", "date")).toBe(true);
		expect(usesVariable("Turn {{count}}", "count")).toBe(true);
		expect(usesVariable("Turn {{count}}", "date")).toBe(false);
	});
});

describe("processTemplateChannels", () => {
	const sent: string[] = [];
	const renamed: string[] = [];
	const channel = (id: string) => ({
		isTextBased: () => true,
		send: async () => sent.push(id),
		setName: async () => renamed.push(id),
	});
	const guild = {
		channels: { cache: { get: (id: string) => channel(id) } },
	} as never;
	const names = map([
		["n-count", "§ {{count}}"],
		["n-weather", "{{weather:emoji}}"],
	]);
	const texts = map([
		["t-count", "Turn {{count}}"],
		["t-both", "Turn {{count}}, {{weather:long}}"],
		["t-date", "{{date}}"],
	]);

	it("only updates the channels that show the variable", async () => {
		sent.length = 0;
		renamed.length = 0;
		await processTemplateChannels(guild, {} as never, names, texts, "count");
		expect(renamed).toEqual(["n-count"]);
		expect(sent.sort()).toEqual(["t-both", "t-count"]);
	});

	it("updates every channel without a variable", async () => {
		sent.length = 0;
		renamed.length = 0;
		await processTemplateChannels(guild, {} as never, names, texts);
		expect(renamed.sort()).toEqual(["n-count", "n-weather"]);
		expect(sent.sort()).toEqual(["t-both", "t-count", "t-date"]);
	});
});
