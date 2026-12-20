import { GuildScheduledEventEntityType } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import type { EventGuildData, Schedule } from "../src/interfaces";

vi.mock("enmap", () => ({ default: class {} }));
const ensureBufferForGuild = vi.fn();
vi.mock("../src/buffer", () => ({ ensureBufferForGuild }));

const { applyConfig, staleEvents } = await import("../src/commands/schedule/config");

const schedule = {
	scheduleId: "a",
	labels: ["Day"],
	blockMs: 86400000,
	lenMs: 3600000,
	start: { hhmm: "21:00", zone: "Europe/Paris" },
	anchorISO: "2099-01-01",
	active: true,
	location: "Online",
	locationType: GuildScheduledEventEntityType.External,
} as unknown as Schedule;
const event = (discordEventId: string, day: string) => ({
	scheduleId: "a",
	discordEventId,
	label: "Day",
	status: "created",
	lenMs: 3600000,
	locationSnapshot: "Online",
	locationTypeSnapshot: GuildScheduledEventEntityType.External,
	start: { iso: `2099-01-${day}T21:00:00.000+01:00`, zone: "Europe/Paris" },
});

function setup() {
	let saved = {
		schedules: { a: schedule },
		events: { "a:1": event("1", "01"), "a:2": event("2", "02") },
		templates: {},
	} as unknown as EventGuildData;
	const settings = {
		get: () => structuredClone(saved),
		set: (_: string, data: EventGuildData) => {
			saved = structuredClone(data);
		},
	};
	const refused = new Set(["2"]);
	const edited: string[] = [];
	const guild = {
		id: "test",
		scheduledEvents: {
			delete: async () => undefined,
			fetch: async (id: string) => ({
				edit: async () => {
					if (refused.has(id)) throw new Error("Missing permissions");
					edited.push(id);
				},
			}),
		},
	};
	const apply = (changes: object) =>
		applyConfig(guild as never, { settings } as never, "a", changes, "1");
	return { apply, refused, edited, data: () => saved };
}

describe("applyConfig", () => {
	it("keeps the previous settings of the events Discord refused to edit, and retries them", async () => {
		const { apply, refused, edited, data } = setup();
		expect(await apply({ lenMs: 7200000 })).toEqual({ notEdited: 1 });
		expect(data().schedules.a.lenMs).toBe(7200000);
		expect(data().events["a:1"].lenMs).toBe(7200000);
		expect(data().events["a:2"].lenMs).toBe(3600000);
		expect(staleEvents(data(), "a", data().schedules.a).map(([key]) => key)).toEqual([
			"a:2",
		]);

		// The same settings submitted again only retry the refused event
		refused.clear();
		expect(await apply({})).toBeUndefined();
		expect(edited).toEqual(["1", "2"]);
		expect(data().events["a:2"].lenMs).toBe(7200000);
		expect(staleEvents(data(), "a", data().schedules.a)).toEqual([]);
	});

	it("forgets the approved ongoing block when the times change", async () => {
		const { apply, data } = setup();
		data().schedules.a.createOngoing = 0;
		await apply({ hhmm: "22:00" });
		expect(data().schedules.a.createOngoing).toBeUndefined();
	});
});
