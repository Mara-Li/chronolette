import { GuildScheduledEventStatus } from "discord.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("enmap", () => ({ default: class {} }));

const { catchUpEventTemplates, hasTemplates, updateEventTemplates } = await import(
	"../src/events/eventUpdate"
);

type FakeEvent = {
	id: string;
	name: string;
	description: string | null;
	status: GuildScheduledEventStatus;
	guild?: unknown;
	edit: ReturnType<typeof vi.fn>;
};

/** Guild whose date template is only computed at the start of the events */
function setup(
	events: Omit<FakeEvent, "edit" | "guild">[],
	templates: unknown = undefined
) {
	const settings = {
		templates: templates ?? {
			date: {
				currentValue: "2026-12-21T10:00:00",
				timezone: "Europe/Paris",
				format: "dd/MM/yyyy",
				computeAtStart: true,
			},
		},
	};
	const list: FakeEvent[] = events.map((ev) => ({ ...ev, edit: vi.fn(async () => ev) }));
	const guild = {
		id: "1",
		scheduledEvents: { fetch: async () => new Map(list.map((ev) => [ev.id, ev])) },
	};
	for (const ev of list) ev.guild = guild;
	const client = { settings: { get: () => settings, ensure: () => settings } };
	// biome-ignore lint/suspicious/noExplicitAny: partial discord.js objects
	return { client: client as any, guild: guild as any, list };
}

const { Active, Scheduled } = GuildScheduledEventStatus;

describe("hasTemplates", () => {
	it("finds the templates, even after a previous search with the global regex", () => {
		expect(hasTemplates("Day {{date}}")).toBe(true);
		expect(hasTemplates("Day {{date}}")).toBe(true);
		expect(hasTemplates("{{weather:emoji}} rain")).toBe(true);
		expect(hasTemplates("Day 21/12/2026")).toBe(false);
		expect(hasTemplates(null)).toBe(false);
	});
});

describe("catchUpEventTemplates", () => {
	it("replaces the templates computed at the start of the ongoing events only", async () => {
		const { client, guild, list } = setup([
			{ id: "a", name: "Day {{date}}", description: "On {{date}}", status: Active },
			{ id: "b", name: "Day {{date}}", description: null, status: Scheduled },
			{ id: "c", name: "Day 20/12/2026", description: null, status: Active },
		]);
		expect(await catchUpEventTemplates(client, guild)).toBe(1);
		expect(list[0].edit).toHaveBeenCalledWith({
			name: "Day 21/12/2026",
			description: "On 21/12/2026",
		});
		expect(list[1].edit).not.toHaveBeenCalled();
		expect(list[2].edit).not.toHaveBeenCalled();
	});

	it("keeps updating the other events when Discord refuses one", async () => {
		const { client, guild, list } = setup([
			{ id: "a", name: "Day {{date}}", description: null, status: Active },
			{ id: "b", name: "Night {{date}}", description: null, status: Active },
		]);
		list[0].edit.mockRejectedValueOnce(new Error("Missing Permissions"));
		vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
		expect(await catchUpEventTemplates(client, guild)).toBe(1);
		expect(list[1].edit).toHaveBeenCalledWith({
			name: "Night 21/12/2026",
			description: undefined,
		});
	});

	it("does nothing when the guild has no template", async () => {
		const { client, guild, list } = setup(
			[{ id: "a", name: "Day {{date}}", description: null, status: Active }],
			null
		);
		client.settings.get = () => ({});
		expect(await catchUpEventTemplates(client, guild)).toBe(0);
		expect(list[0].edit).not.toHaveBeenCalled();
	});
});

describe("updateEventTemplates", () => {
	it("doesn't edit an event whose templates are already replaced", async () => {
		const { client, list } = setup([
			{ id: "a", name: "Day 21/12/2026", description: "Text", status: Active },
		]);
		// biome-ignore lint/suspicious/noExplicitAny: partial discord.js object
		expect(await updateEventTemplates(client, list[0] as any)).toBe(false);
		expect(list[0].edit).not.toHaveBeenCalled();
	});
});
