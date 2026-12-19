import { ComponentType } from "discord.js";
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
	options: { confirmDelete?: boolean; getCover?: (id: string) => string } = {}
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
		expect(ul("cancel.confirmAll", { count: 1, events: 3 })).toContain("**1** cycle et");
		expect(ul("cancel.confirmAll", { count: 2, events: 3 })).toContain("**2** cycles et");
	});
});

describe("buildSchedulePanel", () => {
	it("stays within the limits of Discord in the worst case", () => {
		const data = guildData(40, 20, "l".repeat(97));
		for (const id of Object.keys(data.schedules)) {
			const all = render(data, id, {
				confirmDelete: true,
				getCover: () => "https://cdn.discordapp.com/cover.png",
			});
			expectValid(all);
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
		expect(ids(render(guildData(1, 2), "cycle-0", { confirmDelete: true }))).toEqual([
			"schedule:confirm:cycle-0",
			"schedule:show:cycle-0",
		]);
	});

	it("ignores the expired banners without cover", () => {
		const types = render(guildData(1, 2), "cycle-0").map((c) => c.type);
		expect(types).not.toContain(ComponentType.MediaGallery);
	});
});
