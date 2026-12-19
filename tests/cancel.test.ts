import { DiscordAPIError, RESTJSONErrorCodes } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ul } from "./helpers";

vi.mock("enmap", () => ({ default: class {} }));

const { cancelAll, deleteSchedule, deletionMessage } = await import(
	"../src/commands/schedule/cancel"
);

const apiError = (code: number) =>
	new DiscordAPIError({ code, message: "" }, code, 403, "DELETE", "", {});

/** Two events of the cycle "a", one of "b" and one created by hand; `errors` are by event */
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
			fetch: async () => ["1", "2", "3", "manual"].map((id) => ({ id })),
			delete: async (id: string) => {
				if (errors[id]) throw errors[id];
				deleted.push(id);
			},
		},
	};
	const client = { settings: { ensure: () => data, set: vi.fn() } };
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

	it("reports an unknown cycle", async () => {
		const { guild, client } = setup();
		expect(await deleteSchedule(guild, "c", client)).toBeUndefined();
	});

	it("counts the refused deletions, but not the events already gone", async () => {
		const { deleted, guild, client } = setup({
			1: apiError(RESTJSONErrorCodes.UnknownGuildScheduledEvent),
			2: apiError(RESTJSONErrorCodes.MissingPermissions),
		});
		expect(await deleteSchedule(guild, "a", client)).toBe(1);
		expect(deleted).toEqual([]);
	});

	it("deletes everything even if an event is refused", async () => {
		const { data, deleted, guild, client } = setup({
			1: apiError(RESTJSONErrorCodes.MissingPermissions),
		});
		expect(await cancelAll(guild, client)).toBe(1);
		expect(deleted).toEqual(["2", "3", "manual"]);
		expect(data).toEqual({ schedules: {}, events: {} });
	});

	it("only mentions the failures when there are some", () => {
		expect(deletionMessage(ul, "a", 0)).not.toContain("⚠️");
		expect(deletionMessage(ul, "a", 1)).toContain("**1** évènement n'a pas pu");
		expect(deletionMessage(ul, "a", 2)).toContain("**2** évènements n'ont pas pu");
	});
});
