import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Schedule } from "../src/interfaces";

vi.mock("enmap", () => ({ default: class {} }));

const { blockStartAt, ongoingBlock } = await import("../src/buffer/utils");
const { ensureBufferForGuild } = await import("../src/buffer");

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

	function setup(schedule: Schedule, create = vi.fn(async () => ({ id: "1" }))) {
		let saved = { schedules: { id: schedule }, events: {}, templates: {} };
		const guild = { id: "1", scheduledEvents: { create, cache: new Map() } };
		const client = {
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
		const events = () =>
			(create.mock.calls as unknown as Record<string, string>[][]).map(([e]) => [
				e.name,
				new Date(e.scheduledStartTime).toISOString(),
				new Date(e.scheduledEndTime).toISOString(),
			]);
		return { run, events, create };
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

	it("is only found between its start and its end", () => {
		expect(ongoingBlock(cycle())?.index).toBe(0);
		expect(ongoingBlock(cycle({ anchorISO: "2026-12-12" }))?.index).toBe(2);
		expect(ongoingBlock(cycle({ anchorISO: "2026-12-20" }))).toBeUndefined();
		expect(ongoingBlock(cycle({ lenMs: 7200000 }))).toBeUndefined();
	});
});
