import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BannerSpec, Schedule } from "../src/interfaces";
import { expectValid, flatten } from "./helpers";

vi.mock("enmap", () => ({ default: class {} }));

const { readBanner } = await import("../src/banners");
const { logChanges, logSchedule } = await import("../src/logs");

const fetched: string[] = [];
beforeEach(() => {
	fetched.length = 0;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string) => {
			fetched.push(url);
			if (url.includes("expired")) return { ok: false, status: 404 };
			return { ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer };
		})
	);
});
afterEach(() => vi.unstubAllGlobals());

type Sent = { components: { toJSON(): unknown }[]; files: { name: string }[] };

function setup(logs?: string) {
	const sent: Sent[] = [];
	const stored = new Map<string, Record<string, string>>();
	const channel = {
		isSendable: () => true,
		isTextBased: () => true,
		send: vi.fn(async (message: Sent) => {
			const id = `m${sent.length + 1}`;
			sent.push(message);
			stored.set(
				id,
				Object.fromEntries(
					message.files.map((f) => [f.name, `https://fresh/${id}/${f.name}`])
				)
			);
			return { id, channelId: "logs" };
		}),
		messages: {
			fetch: async (id: string) => {
				const files = stored.get(id) ?? {};
				return {
					attachments: {
						find: (fn: (a: { name: string; url: string }) => boolean) =>
							Object.entries(files)
								.map(([name, url]) => ({ name, url }))
								.find(fn),
					},
				};
			},
		},
	};
	const guild = {
		id: "g",
		preferredLocale: "fr",
		channels: {
			fetch: async (id: string) => {
				if (id !== "logs") throw new Error("Unknown Channel");
				return channel;
			},
		},
	};
	const data = {
		schedules: {},
		events: {},
		templates: { date: { format: "yyyy-MM-dd" } },
		settings: { futurMinBlock: 2, logs },
	};
	const client = { settings: { get: () => data } };
	return { guild: guild as never, client: client as never, sent, channel };
}

const banner = (url: string): BannerSpec => ({ url, contentType: "image/png" });

function schedule(labels: string[], banners: Record<string, BannerSpec>): Schedule {
	return {
		scheduleId: "cycle",
		labels,
		blockMs: 86400000,
		lenMs: 7200000,
		start: { hhmm: "21:00", zone: "Europe/Paris" },
		anchorISO: "2026-12-20",
		nextBlockIndex: 0,
		active: true,
		createdBy: "1",
		createdAt: 0,
		location: "Online",
		locationType: 3,
		banners,
	};
}

describe("banners in the logs", () => {
	it("sends nothing when the logs are disabled", async () => {
		const { guild, client, channel } = setup();
		const banners = { a: banner("https://cdn/a.png") };
		expect(
			await logSchedule(client, guild, schedule(["a"], banners), "1", "created")
		).toEqual(banners);
		expect(channel.send).not.toHaveBeenCalled();
		expect(fetched).toEqual([]);
	});

	it("attaches the banners, 10 by message, and points them to their copy", async () => {
		const { guild, client, sent } = setup("logs");
		const labels = Array.from({ length: 12 }, (_, i) => `L${i}`);
		const banners = Object.fromEntries(
			labels.map((l) => [l, banner(`https://cdn/${l}.png`)])
		);
		const result = await logSchedule(
			client,
			guild,
			schedule(labels, banners),
			"1",
			"created"
		);

		expect(sent.map((m) => m.files.length)).toEqual([10, 2]);
		for (const message of sent) {
			const components = flatten(message.components);
			expectValid(components);
			const urls = components.flatMap(
				(c) => c.items?.map((i: { media: { url: string } }) => i.media.url) ?? []
			);
			expect(urls).toEqual(message.files.map((f) => `attachment://${f.name}`));
		}
		expect(result.L0.stored).toEqual({
			channelId: "logs",
			messageId: "m1",
			name: "banner-1.png",
		});
		expect(result.L11.stored).toEqual({
			channelId: "logs",
			messageId: "m2",
			name: "banner-12.png",
		});
		// The URL of the upload is kept as the last resort
		expect(result.L0.url).toBe("https://cdn/L0.png");
	});

	it("keeps the banners as they are if the channel is gone", async () => {
		const { guild, client } = setup("deleted");
		const banners = { a: banner("https://cdn/a.png") };
		expect(
			await logSchedule(client, guild, schedule(["a"], banners), "1", "edited")
		).toEqual(banners);
	});
});

describe("readBanner", () => {
	it("prefers the cover of a previous event", async () => {
		const { guild } = setup("logs");
		await readBanner(guild, banner("https://cdn/a.png"), "https://cover/a.png");
		expect(fetched).toEqual(["https://cover/a.png"]);
	});

	it("gets a fresh URL from the logs once the upload has expired", async () => {
		const { guild, client } = setup("logs");
		const [first] = Object.values(
			await logSchedule(
				client,
				guild,
				schedule(["a"], { a: banner("https://cdn/a.png") }),
				"1",
				"created"
			)
		);
		fetched.length = 0;
		await readBanner(guild, { ...first, url: "https://cdn/expired.png" });
		expect(fetched).toEqual(["https://fresh/m1/banner-1.png"]);
	});

	it("falls back to the upload when the copy is gone, and never throws", async () => {
		const { guild } = setup("logs");
		const lost = {
			...banner("https://cdn/expired.png"),
			stored: { channelId: "deleted", messageId: "m1", name: "banner-1.png" },
		};
		expect(await readBanner(guild, lost, "https://cover/expired.png")).toBeUndefined();
		expect(fetched).toEqual(["https://cover/expired.png", "https://cdn/expired.png"]);
	});
});

describe("logChanges", () => {
	it("only logs what changed", async () => {
		const { guild, client, sent } = setup("logs");
		await logChanges(client, guild, "1", () => "Title", [
			[() => "same", 1, 1],
			[() => "zone", "`UTC`", "`Europe/Paris`"],
		]);
		const content = JSON.stringify(flatten(sent[0].components));
		expect(content).toContain("Europe/Paris");
		expect(content).not.toContain("same");

		await logChanges(client, guild, "1", () => "Title", [[() => "same", 1, 1]]);
		expect(sent).toHaveLength(1);
	});
});
