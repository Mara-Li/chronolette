import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventGuildData } from "../src/interfaces";
import { flatten, ids, ul } from "./helpers";

vi.mock("enmap", () => ({ default: class {} }));
const ensureBufferForGuild = vi.fn();
vi.mock("../src/buffer", () => ({ ensureBufferForGuild, createEvent: vi.fn() }));

const { handleList, handleListComponent } = await import("../src/commands/schedule/list");

const schedule = (scheduleId: string, active = true) => ({
	scheduleId,
	labels: ["Day"],
	blockMs: 86400000,
	lenMs: 7200000,
	start: { hhmm: "21:00", zone: "Europe/Paris" },
	anchorISO: "2026-12-19",
	active,
	createdBy: "1",
	location: "Online",
	locationType: 3,
});
const event = (scheduleId: string, discordEventId: string) => ({
	scheduleId,
	discordEventId,
	start: { iso: "2026-12-19T21:00:00.000+01:00", zone: "Europe/Paris" },
});

function setup(isAllowed = true) {
	let saved = {
		schedules: { a: schedule("a"), b: schedule("b", false) },
		events: { "a:1": event("a", "1"), "b:2": event("b", "2") },
		templates: {},
	} as unknown as EventGuildData;
	const settings = {
		get: () => structuredClone(saved),
		ensure: () => structuredClone(saved),
		set: (_: string, data: EventGuildData) => {
			saved = structuredClone(data);
		},
	};
	const deleted: string[] = [];
	const guild = {
		id: "test",
		scheduledEvents: {
			cache: new Map(),
			delete: async (id: string) => deleted.push(id),
		},
	};
	const reply = vi.fn();
	const base = { guild, guildId: "test", locale: "fr", reply, user: { id: "1" } };
	const open = (id: string | null) =>
		handleList(
			{ ...base, options: { getString: () => id } } as never,
			{ settings } as never
		);
	const wizards = new Map();
	const click = async (customId: string, values?: string[]) => {
		const calls = { update: vi.fn(), editReply: vi.fn(), followUp: vi.fn() };
		const interaction = {
			...base,
			...calls,
			customId,
			deferUpdate: vi.fn(),
			memberPermissions: { has: () => isAllowed },
			isModalSubmit: () => false,
			isStringSelectMenu: () => !!values,
			isButton: () => false,
			isMenuActionItem: () => !values,
			values,
		};
		await handleListComponent(interaction as never, { settings, wizards } as never);
		return calls;
	};
	return { open, click, reply, deleted, data: () => saved };
}

const shown = (call: ReturnType<typeof vi.fn>) =>
	ids(flatten(call.mock.calls[0][0].components));
const active = (data: EventGuildData) =>
	Object.values(data.schedules).map((s) => s.active);

describe("/schedule manage", () => {
	beforeEach(() => {
		ensureBufferForGuild.mockClear();
	});

	it("only offers the actions on all the cycles without id, even after a navigation", async () => {
		const all = setup();
		await all.open(null);
		expect(shown(all.reply)).toContain("schedule:deleteAll:a");
		expect(shown((await all.click("schedule:select:a", ["b"])).update)).toContain(
			"schedule:deleteAll:b"
		);

		const single = setup();
		await single.open("a");
		expect(shown(single.reply).join()).not.toContain("All");
		const next = shown((await single.click("schedule:select:a:single", ["b"])).update);
		expect(next).toContain("schedule:resume:b:single");
		expect(next.join()).not.toContain("All");
	});

	it("pauses and resumes all the cycles", async () => {
		const { click, data } = setup();
		await click("schedule:pauseAll:a");
		expect(active(data())).toEqual([false, false]);
		await click("schedule:resumeAll:a");
		expect(active(data())).toEqual([true, true]);
		expect(ensureBufferForGuild).toHaveBeenCalledOnce();
	});

	it("edits the blocks from the actions menu", async () => {
		const { click, reply } = setup();
		await click("schedule:edit:a");
		expect(shown(reply).join()).toContain("wizard:");
	});

	const confirmAllId = (customIds: string[]) =>
		customIds.find((id) => id.startsWith("schedule:confirmAll:a:all:"))!;

	it("deletes all the cycles only once confirmed", async () => {
		const { click, data, deleted } = setup();
		const confirm = confirmAllId(shown((await click("schedule:deleteAll:a")).update));
		expect(confirm).toBeDefined();
		expect(deleted).toEqual([]);
		const { editReply, followUp } = await click(confirm);
		expect(deleted).toEqual(["1", "2"]);
		expect(data()).toMatchObject({ schedules: {}, events: {} });
		expect(shown(editReply)).toEqual([]);
		expect(followUp.mock.calls[0][0].content).toContain("Tous les cycles");
	});

	it("refuses the members without permission", async () => {
		// A valid confirmation, displayed to someone allowed, with the same cycles
		const confirm = confirmAllId(
			shown((await setup().click("schedule:deleteAll:a")).update)
		);
		const { click, data, deleted, reply } = setup(false);
		await click("schedule:pauseAll:a");
		await click(confirm);
		expect(active(data())).toEqual([true, false]);
		expect(deleted).toEqual([]);
		expect(reply).toHaveBeenCalledTimes(2);
		for (const [message] of reply.mock.calls)
			expect(message.content).toBe(ul("error.missingPermission"));
	});

	it("doesn't delete the cycles added since the confirmation was displayed", async () => {
		const { click, deleted } = setup();
		const confirm = confirmAllId(shown((await click("schedule:deleteAll:a")).update));
		await click(confirm.replace(/:[^:]+$/, ":outdated"));
		expect(deleted).toEqual([]);
	});
});
