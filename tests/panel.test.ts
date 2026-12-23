import { ComponentType, MenuActionItemStyle } from "discord.js";
import { describe, expect, it } from "vitest";
import { buildSchedulePanel, scheduleLabels } from "../src/commands/schedule/panel";
import type { EventGuildData, Schedule } from "../src/interfaces";
import { expectValid, flatten, ids, ul } from "./helpers";

const expired = "https://cdn.discordapp.com/attachments/1/2/a.png?ex=5f000000&is=1&hm=1";

function guildData(nbSchedules: number, nbLabels: number, label = "label") {
	const schedules: Record<string, Schedule> = {};
	const events: EventGuildData["events"] = {};
	for (let i = 0; i < nbSchedules; i++) {
		const scheduleId = `cycle-${i}`;
		const labels = Array.from({ length: nbLabels }, (_, n) => `${n}-${label}`);
		schedules[scheduleId] = {
			scheduleId,
			labels,
			blockMs: 172800000,
			start: { hhmm: "21:00", zone: "Europe/Paris" },
			lenMs: 7200000,
			anchorISO: "2025-01-01",
			nextBlockIndex: 0,
			active: i % 2 === 0,
			createdBy: "123456789012345678",
			createdAt: 0,
			location: "x".repeat(100),
			locationType: 3,
			description: Object.fromEntries(labels.map((l) => [l, "d".repeat(1000)])),
			banners: Object.fromEntries(
				labels.map((l) => [l, { url: expired, contentType: "image/png" }])
			),
		};
		for (const [n, l] of labels.entries()) {
			const iso = new Date(Date.now() + (n + 1) * 86400000).toISOString();
			events[`${scheduleId}:${iso}`] = {
				scheduleId,
				discordEventId: `${n}`,
				label: l,
				start: { iso, zone: "Europe/Paris" },
				lenMs: 7200000,
				status: "created",
				createdAt: 0,
			};
		}
	}
	return { schedules, events, templates: {} } as unknown as EventGuildData;
}

function render(
	data: EventGuildData,
	scheduleId: string,
	options: {
		confirmDelete?: "one" | "all";
		isSingle?: boolean;
		getCover?: (id: string) => string;
	} = {}
) {
	return flatten(buildSchedulePanel({ data, scheduleId, ul, locale: "fr", ...options }));
}

describe("scheduleLabels", () => {
	it("puts the label and its description in the same code block", () => {
		const labels = ["{{date}} — Day", "Night"];
		const descriptions = { "{{date}} — Day": "{{weather:long}}\nand `code`" };
		expect(scheduleLabels(labels, descriptions, ul)).toBe(
			"### Labels :\n1. `{{date}} — Day: {{weather:long}} and 'code'`\n2. `Night`"
		);
	});

	it("only uses the plural when needed", () => {
		expect(scheduleLabels(["a"], undefined, ul)).toBe("### Label :\n1. `a`");
		expect(ul("list.more", { count: 1 })).toBe("… et 1 autre");
		expect(ul("list.more", { count: 2 })).toBe("… et 2 autres");
	});
});

describe("buildSchedulePanel", () => {
	it("stays within the limits of Discord in the worst case", () => {
		const data = guildData(40, 20, "l".repeat(97));
		for (const id of Object.keys(data.schedules)) {
			const all = render(data, id, {
				confirmDelete: "all",
				getCover: () => "https://cdn.discordapp.com/cover.png",
			});
			expectValid(all);
			expectValid(render(data, id));
			const select = all.find((c) => c.type === ComponentType.StringSelect);
			expect(select.options).toHaveLength(25);
			expect(select.options.find((o: { default: boolean }) => o.default).value).toBe(id);
			const gallery = all.find((c) => c.type === ComponentType.MediaGallery);
			expect(gallery.items).toHaveLength(10);
		}
	});

	it("hides the navigation when there is only one schedule", () => {
		expect(ids(render(guildData(1, 2), "cycle-0"))).toEqual([
			"schedule:pause:cycle-0",
			"schedule:done:cycle-0",
			"schedule:config:cycle-0",
			"schedule:edit:cycle-0",
			"schedule:delete:cycle-0",
		]);
	});

	it("offers to resume a paused schedule", () => {
		const customIds = ids(render(guildData(2, 2), "cycle-1"));
		expect(customIds).toContain("schedule:resume:cycle-1");
		expect(customIds).not.toContain("schedule:pause:cycle-1");
	});

	it("asks for a confirmation before deleting", () => {
		expect(ids(render(guildData(1, 2), "cycle-0", { confirmDelete: "one" }))).toEqual([
			"schedule:confirm:cycle-0",
			"schedule:show:cycle-0",
		]);
	});

	it("only offers the actions on all the schedules when none was asked", () => {
		const actions = (...args: Parameters<typeof render>) =>
			ids(render(...args)).filter((id) => id.includes("All"));
		expect(actions(guildData(2, 2), "cycle-1")).toEqual([
			"schedule:pauseAll:cycle-1",
			"schedule:resumeAll:cycle-1",
			"schedule:deleteAll:cycle-1",
		]);
		expect(actions(guildData(2, 2), "cycle-1", { confirmDelete: "all" })).toEqual([
			expect.stringMatching(/^schedule:confirmAll:cycle-1:all:\w+$/),
		]);
		expect(actions(guildData(2, 2), "cycle-1", { isSingle: true })).toEqual([]);
		expect(actions(guildData(1, 2), "cycle-0")).toEqual([]);
	});

	it("remembers that a schedule was asked", () => {
		const customIds = ids(render(guildData(2, 2), "cycle-1", { isSingle: true }));
		expect(customIds.every((id) => id.endsWith(":cycle-1:single"))).toBe(true);
	});

	it("groups the other actions in a menu, the irreversible ones being highlighted", () => {
		const menu = render(guildData(2, 2), "cycle-1").find(
			(c) => c.type === ComponentType.OverflowMenu
		);
		expect(menu.groups.map((g: { label: string }) => g.label)).toEqual([
			"cycle-1",
			"Tous les cycles",
		]);
		const danger = menu.groups
			.flatMap((g: { components: unknown[] }) => g.components)
			.filter((c: { style?: number }) => c.style === MenuActionItemStyle.Danger);
		expect(ids(danger)).toEqual([
			"schedule:delete:cycle-1",
			"schedule:deleteAll:cycle-1",
		]);
	});

	it("folds the blocks and the upcoming events, with a summary", () => {
		const items = (data: EventGuildData) =>
			render(data, "cycle-0").find((c) => c.type === ComponentType.Collapsible).items;
		const [blocks, upcoming] = items(guildData(1, 2));
		expect(blocks).toMatchObject({ label: "2 blocs", description: "0-label, 1-label" });
		expect(upcoming).toMatchObject({
			label: "Prochains évènements",
			description: "0-label",
		});
		expect(blocks.expanded || upcoming.expanded).toBeFalsy();
		expect(items({ ...guildData(1, 1), events: {} })).toMatchObject([
			{ label: "1 bloc" },
			{ description: "Aucun évènement à venir." },
		]);
	});

	it("ignores the expired banners without cover", () => {
		const types = render(guildData(1, 2), "cycle-0").map((c) => c.type);
		expect(types).not.toContain(ComponentType.MediaGallery);
	});
});
