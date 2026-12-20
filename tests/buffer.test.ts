import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Schedule } from "../src/interfaces";

vi.mock("enmap", () => ({ default: class {} }));

const { blockStartAt, computeInitialBlockIndex, ongoingBlock } = await import(
	"../src/buffer/utils"
);
const { createEvent, ensureBufferForGuild } = await import("../src/buffer");

const DAY = 86400000;

function starts(anchorISO: string, blockMs: number, count: number, hhmm = "00:00") {
	const s = { anchorISO, blockMs, start: { hhmm, zone: "Europe/Paris" } } as Schedule;
	return Array.from({ length: count }, (_, i) => blockStartAt(s, i));
}

describe("blockStartAt", () => {
	it.each([
		["summer", "2026-07-06"],
		["winter", "2026-12-21"],
	])("keeps the same weekday and hour all year when started in %s", (_, anchor) => {
		for (const start of starts(anchor, 7 * DAY, 60)) {
			expect(start.weekday).toBe(1);
			expect(start.toFormat("HH:mm")).toBe("00:00");
		}
	});

	it("alternates two equal halves of the week, even through a time change", () => {
		const halves = starts("2026-07-06", 3.5 * DAY, 60).map((d) => d.toFormat("c HH:mm"));
		expect(new Set(halves.filter((_, i) => i % 2 === 0))).toEqual(new Set(["1 00:00"]));
		expect(new Set(halves.filter((_, i) => i % 2 === 1))).toEqual(new Set(["4 12:00"]));
	});

	it("keeps the seconds of the interval", () => {
		const times = starts("2026-12-21", 90000, 3, "21:00").map((d) =>
			d.toFormat("HH:mm:ss")
		);
		expect(times).toEqual(["21:00:00", "21:01:30", "21:03:00"]);
	});

	it("handles the blocks that are not a whole number of days", () => {
		const days = starts("2026-12-21", 1.5 * DAY, 4, "21:00").map((d) =>
			d.toFormat("dd HH:mm")
		);
		expect(days).toEqual(["21 21:00", "23 09:00", "24 21:00", "26 09:00"]);
	});
});

describe("current block", () => {
	// 22:00 in Paris, during the first block of the cycle
	beforeEach(() => {
		vi.useFakeTimers({ now: new Date("2026-12-19T21:00:00Z") });
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	const cycle = (extra: Partial<Schedule> = {}) =>
		({
			scheduleId: "id",
			labels: ["Day", "Night"],
			blockMs: 3.5 * DAY,
			lenMs: 3.5 * DAY - 60000,
			anchorISO: "2026-12-19",
			start: { hhmm: "00:00", zone: "Europe/Paris" },
			nextBlockIndex: 0,
			active: true,
			location: "Online",
			locationType: 3,
			...extra,
		}) as Schedule;

	function setup(
		schedule: Schedule,
		create = vi.fn(async () => ({ id: "1" })),
		existing: object[] = []
	) {
		let saved = { schedules: { id: schedule }, events: {}, templates: {} };
		const fetch = async () => existing;
		const guild = { id: "1", scheduledEvents: { create, fetch, cache: new Map() } };
		const client = {
			user: { id: "bot" },
			guilds: { cache: new Map([["1", guild]]) },
			settings: {
				get: () => structuredClone(saved),
				ensure: (_: string, data: unknown) => data,
				set: (_: string, data: typeof saved) => {
					saved = structuredClone(data);
				},
			},
		};
		const run = () => ensureBufferForGuild(client as never, "1");
		const afterWizard = async (createdAt?: number) => {
			const followUp = vi.fn();
			const interaction = { deferred: true, followUp };
			createEvent(
				"1",
				"id",
				client as never,
				interaction as never,
				((k: string) => k) as never,
				createdAt
			);
			await vi.advanceTimersByTimeAsync(2000);
			return followUp;
		};
		const events = () =>
			(create.mock.calls as unknown as Record<string, string>[][]).map(([e]) => [
				e.name,
				new Date(e.scheduledStartTime).toISOString(),
				new Date(e.scheduledEndTime).toISOString(),
			]);
		const change = (fn: (data: typeof saved) => void) => fn(saved);
		return { run, events, create, change, afterWizard, data: () => saved };
	}

	const day = ["Day", "2026-12-19T21:01:00.000Z", "2026-12-22T10:59:00.000Z"];
	const night = ["Night", "2026-12-22T11:00:00.000Z", "2026-12-25T22:59:00.000Z"];
	const nextDay = ["Day", "2026-12-25T23:00:00.000Z", "2026-12-29T10:59:00.000Z"];

	it("is skipped by default", async () => {
		const { run, events } = setup(cycle());
		await run();
		expect(events()).toEqual([night, nextDay]);
	});

	it("is created once when asked, without moving the next ones", async () => {
		const { run, events } = setup(cycle({ createOngoing: true }));
		await run();
		await run();
		expect(events()).toEqual([day, night, nextDay]);
	});

	it("is not created twice when the next one fails", async () => {
		const create = vi
			.fn(async () => ({ id: "1" }))
			.mockResolvedValueOnce({ id: "1" })
			.mockRejectedValueOnce(new Error("Discord"));
		const { run, events } = setup(cycle({ createOngoing: true }), create);
		await expect(run()).rejects.toThrow("Discord");
		await run();
		expect(events().map(([name]) => name)).toEqual(["Day", "Night", "Night", "Day"]);
	});

	it("still creates the future events when Discord refuses the ongoing one", async () => {
		const create = vi
			.fn(async () => ({ id: "1" }))
			.mockRejectedValueOnce(new Error("Discord"));
		const { run, events, data } = setup(cycle({ createOngoing: 0 }), create);
		await run();
		expect(events()).toEqual([day, night, nextDay]);
		const s = data().schedules.id as Schedule;
		// Tried again by the next check while the block is ongoing
		expect(s.createOngoing).toBe(0);
		expect(s.ongoingRequest).toBeUndefined();
	});

	const request = (extra = {}) => ({
		index: 0,
		name: "Day",
		end: Date.parse(day[2]),
		start: { iso: "2026-12-19T00:00:00.000+01:00", zone: "Europe/Paris" },
		label: "Day",
		lenMs: 3.5 * DAY - 60000,
		...extra,
	});

	it("adopts the ongoing event created just before the bot stopped", async () => {
		const end = Date.parse(day[2]);
		const lost = {
			id: "9",
			name: "Day",
			creatorId: "bot",
			scheduledEndTimestamp: end,
			entityType: 3,
		};
		const { run, events, data } = setup(
			// The settings changed since: the row keeps the block as it was asked
			cycle({
				createOngoing: 0,
				ongoingRequest: request(),
				start: { hhmm: "01:00", zone: "Europe/Paris" },
			}),
			undefined,
			[
				{ ...lost, id: "8", creatorId: "someone" },
				// Lost by another schedule, with the same end
				{ ...lost, id: "7", name: "Other" },
				lost,
			]
		);
		await run();
		const rows = data().events as Record<
			string,
			{ discordEventId: string; label: string }
		>;
		const adopted = Object.entries(rows).find(([, ev]) => ev.discordEventId === "9");
		expect(adopted?.[0]).toBe("id:2026-12-19T00:00:00.000+01:00");
		expect(adopted?.[1].label).toBe("Day");
		expect(Object.values(rows).map((ev) => ev.discordEventId)).not.toContain("7");
		expect(events().map(([name]) => name)).not.toContain(undefined);
		const s = data().schedules.id as Schedule;
		expect(s.createOngoing).toBeUndefined();
		expect(s.ongoingRequest).toBeUndefined();
	});

	it("creates the ongoing event when the interrupted one was not created", async () => {
		const { run, events } = setup(cycle({ createOngoing: 0, ongoingRequest: request() }));
		await run();
		expect(events()).toEqual([day, night, nextDay]);
	});

	it("sends the log left pending by a confirmation", async () => {
		const { run, data } = setup(
			cycle({ pendingLog: { id: "a", kind: "created", userId: "1" } })
		);
		await run();
		expect((data().schedules.id as Schedule).pendingLog).toBeUndefined();
	});

	it("only removes the schedule created by the wizard, not one found again by a replay", async () => {
		const refuse = () => vi.fn(async () => Promise.reject(new Error("Discord")));
		const replay = setup(cycle({ createdAt: 1 }), refuse());
		expect(await replay.afterWizard()).toHaveBeenCalledOnce();
		expect(replay.data().schedules.id).toBeDefined();
		const created = setup(cycle({ createdAt: 1 }), refuse());
		await created.afterWizard(1);
		expect(created.data().schedules.id).toBeUndefined();
	});

	it("counts the existing events only once", async () => {
		const { run, events, create, change } = setup(cycle());
		await run();
		// The last event is gone, and the pointer went back before the first one
		change((data) => {
			const rows = data.events as Record<string, { label: string }>;
			const last = Object.keys(rows).find((key) => key.includes("2026-12-26"))!;
			delete rows[last];
			(data.schedules.id as Schedule).nextBlockIndex = 0;
		});
		create.mockClear();
		await run();
		expect(events()).toEqual([nextDay]);
	});

	it("is not created when another block was approved", async () => {
		const { run, events } = setup(cycle({ createOngoing: 1 }));
		await run();
		expect(events()).toEqual([night, nextDay]);
	});

	it("is not created twice by two checks at the same time", async () => {
		const create = vi.fn(async () => {
			await new Promise((resolve) => setTimeout(resolve, 10));
			return { id: "1" };
		});
		vi.useRealTimers();
		vi.useFakeTimers({ now: new Date("2026-12-19T21:00:00Z"), toFake: ["Date"] });
		const { run, events } = setup(cycle({ createOngoing: 0 }), create);
		await Promise.all([run(), run()]);
		expect(events()).toEqual([day, night, nextDay]);
	});

	it("is only found between its start and its end", () => {
		expect(ongoingBlock(cycle())?.index).toBe(0);
		expect(ongoingBlock(cycle({ anchorISO: "2026-12-12" }))?.index).toBe(2);
		expect(ongoingBlock(cycle({ anchorISO: "2026-12-20" }))).toBeUndefined();
		expect(ongoingBlock(cycle({ lenMs: 7200000 }))).toBeUndefined();
	});
});

describe("time changes", () => {
	const quarter = {
		anchorISO: "2027-03-28",
		blockMs: 45 * 60000,
		lenMs: 30 * 60000,
		start: { hhmm: "00:00", zone: "Europe/Paris" },
	} as Schedule;

	it("finds the block moved after the next one by the skipped hour", () => {
		// 02:15 doesn't exist: the block 3 starts at 03:15, after the block 4 at 03:00
		const now = DateTime.fromISO("2027-03-28T03:05", { zone: "Europe/Paris" });
		expect(ongoingBlock(quarter, now)?.index).toBe(4);
	});

	it("finds the current block at once, even with very short blocks", () => {
		const s = { ...quarter, anchorISO: "2026-01-01", blockMs: 10, lenMs: 3600000 };
		const now = DateTime.fromISO("2026-12-20T12:00:00", { zone: "Europe/Paris" });
		const begin = performance.now();
		expect(ongoingBlock(s, now)?.start.toMillis()).toBe(now.toMillis());
		expect(performance.now() - begin).toBeLessThan(100);
	});

	it("doesn't skip the current block when the clock goes back", () => {
		const s = { ...quarter, anchorISO: "2027-10-30", blockMs: 30 * 60000 };
		// 02:40 for the second time, an hour after the first one
		const now = DateTime.fromISO("2027-10-31T01:40:00Z").setZone("Europe/Paris");
		const index = computeInitialBlockIndex(
			s.anchorISO,
			s.blockMs,
			s.start.zone,
			"00:00",
			now
		);
		expect(blockStartAt(s, index) <= now).toBe(true);
		// The next block found from there is the one of 03:00, none is skipped
		let next = index;
		while (blockStartAt(s, next) <= now) next++;
		expect(blockStartAt(s, next).toFormat("HH:mm")).toBe("03:00");
	});

	it("finds the block started in the repeated hour, ahead of the clock", () => {
		const s = {
			...quarter,
			anchorISO: "2027-10-30",
			blockMs: 30 * 60000,
			lenMs: 7200000,
		};
		// 02:10 for the second time: the block of 02:30 started at its first pass
		const now = DateTime.fromISO("2027-10-31T01:10:00Z").setZone("Europe/Paris");
		const block = ongoingBlock(s, now);
		expect(block?.start.toFormat("HH:mm")).toBe("02:30");
		expect(block?.start.toMillis()).toBeLessThan(now.toMillis());
	});
});
