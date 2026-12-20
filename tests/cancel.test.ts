import { DiscordAPIError, RESTJSONErrorCodes } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ul } from "./helpers";

vi.mock("enmap", () => ({ default: class {} }));

const { deleteSchedule, deletionMessage } = await import(
	"../src/commands/schedule/cancel"
);

const apiError = (code: number) =>
	new DiscordAPIError({ code, message: "" }, code, 403, "DELETE", "", {});

/** Two events of the cycle "a" and one of "b"; `errors` are by event */
function setup(errors: Record<string, Error> = {}) {
	const event = (scheduleId: string, discordEventId: string) => ({
		scheduleId,
		discordEventId,
	});
	const data = {
		schedules: { a: {}, b: {} },
		events: { "a:1": event("a", "1"), "a:2": event("a", "2"), "b:3": event("b", "3") },
	};
	const deleted: string[] = [];
	const guild = {
		id: "test",
		scheduledEvents: {
			delete: async (id: string) => {
				if (errors[id]) throw errors[id];
				deleted.push(id);
			},
		},
	};
	const client = { settings: { get: () => data, set: vi.fn() } };
	return { data, deleted, guild: guild as never, client: client as never };
}

describe("deletion", () => {
	beforeEach(() => {
		vi.spyOn(console, "error").mockReturnValue(undefined);
	});

	it("only deletes the events of the cycle", async () => {
		const { data, deleted, guild, client } = setup();
		expect(await deleteSchedule(guild, "a", client)).toBe(0);
		expect(deleted).toEqual(["1", "2"]);
		expect(Object.keys(data.schedules)).toEqual(["b"]);
		expect(Object.keys(data.events)).toEqual(["b:3"]);
	});

	it("also deletes the ongoing event created just before a restart", async () => {
		const { data, deleted, guild, client } = setup();
		const request = {
			index: 0,
			name: "Day",
			end: 1000,
			start: { iso: "2026-12-19T00:00:00.000+01:00", zone: "Europe/Paris" },
			label: "Day",
			lenMs: 1000,
		};
		Object.assign(data.schedules.a, { scheduleId: "a", ongoingRequest: request });
		const lost = { id: "9", name: "Day", creatorId: "bot", scheduledEndTimestamp: 1000 };
		Object.assign((guild as { scheduledEvents: object }).scheduledEvents, {
			fetch: async () => [lost],
		});
		Object.assign(client as object, { user: { id: "bot" } });
		expect(await deleteSchedule(guild, "a", client)).toBe(0);
		expect(deleted.sort()).toEqual(["1", "2", "9"]);
		expect(Object.keys(data.events)).toEqual(["b:3"]);
	});

	it("reports an unknown cycle", async () => {
		const { guild, client } = setup();
		expect(await deleteSchedule(guild, "c", client)).toBeUndefined();
	});

	it("counts the refused deletions, but not the events already gone", async () => {
		const { data, deleted, guild, client } = setup({
			1: apiError(RESTJSONErrorCodes.UnknownGuildScheduledEvent),
			2: apiError(RESTJSONErrorCodes.MissingPermissions),
		});
		expect(await deleteSchedule(guild, "a", client)).toBe(1);
		expect(deleted).toEqual([]);
		// Kept to be deleted again later
		expect(Object.keys(data.schedules)).toEqual(["b"]);
		expect(Object.keys(data.events)).toEqual(["a:2", "b:3"]);
	});

	it("only mentions the failures when there are some", () => {
		expect(deletionMessage(ul, "a", 0)).not.toContain("⚠️");
		expect(deletionMessage(ul, "a", 1)).toContain("**1** évènement n'a pas pu");
		expect(deletionMessage(ul, "a", 2)).toContain("**2** évènements n'ont pas pu");
	});
});

describe("deletion of the future events", async () => {
	const { deleteFutureEvents } = await import("../src/commands/schedule/events");

	it("keeps the refused ones, and lets the buffer create again the others", async () => {
		const start = (day: number) => ({
			iso: `2099-01-0${day}T21:00:00.000+01:00`,
			zone: "Europe/Paris",
		});
		const row = (id: string, day: number) => ({
			scheduleId: "a",
			discordEventId: id,
			status: "created",
			start: start(day),
		});
		const data = {
			schedules: {
				a: {
					anchorISO: "2026-01-01",
					blockMs: 86400000,
					start: { hhmm: "21:00", zone: "Europe/Paris" },
					nextBlockIndex: 100000,
				},
			},
			events: { "a:1": row("1", 1), "a:2": row("2", 2) },
		};
		const guild = {
			id: "test",
			scheduledEvents: {
				delete: async (id: string) => {
					if (id === "2") throw apiError(RESTJSONErrorCodes.MissingPermissions);
				},
			},
		};
		const client = { settings: { get: () => data, set: vi.fn() } };
		vi.spyOn(console, "error").mockReturnValue(undefined);
		expect(await deleteFutureEvents(client as never, guild as never, "a")).toBe(1);
		expect(Object.keys(data.events)).toEqual(["a:2"]);
		expect(data.schedules.a.nextBlockIndex).toBeLessThan(100000);
	});
});
