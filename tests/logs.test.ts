import { EventEmitter } from "node:events";
import { DiscordAPIError, RESTJSONErrorCodes } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BannerSpec, Schedule } from "../src/interfaces";
import { expectValid, flatten } from "./helpers";

vi.mock("enmap", () => ({ default: class {} }));

const { readBanner } = await import("../src/banners");
const { default: onLogsDelete } = await import("../src/events/logsDelete");

const unknown = (code: number) =>
	new DiscordAPIError({ code, message: "Unknown" }, code, 404, "GET", "", {});
const {
	changeLines,
	code,
	logChanges,
	logSchedule,
	publishPending,
	splitLines,
	variableChanges,
} = await import("../src/logs");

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
			fetch: async ({ message: id }: { message: string; force: boolean }) => {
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
				if (id === "flaky") throw new Error("ECONNRESET");
				if (id !== "logs") throw unknown(RESTJSONErrorCodes.UnknownChannel);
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
	const client = { settings: { get: () => data, set: () => undefined } };
	return { guild: guild as never, client: client as never, sent, channel, data };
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

describe("pending log", () => {
	const pending = (logs: string, id = "a") => {
		const env = setup(logs);
		const s = {
			...schedule(["a"], {}),
			pendingLog: { id, kind: "created", userId: "1" },
		};
		(env.data.schedules as Record<string, Schedule>).cycle = s as Schedule;
		const live = () => (env.data.schedules as Record<string, Schedule>).cycle;
		return { ...env, live };
	};

	it("is kept when the log could not be sent", async () => {
		const { guild, client, live } = pending("flaky");
		await publishPending(client, guild, "cycle");
		expect(live().pendingLog?.id).toBe("a");
	});

	it("also sends the log of an edition saved while it was sent, and only forgets the sent ones", async () => {
		const { guild, client, sent, channel, live } = pending("logs");
		const send = channel.send.getMockImplementation()!;
		channel.send.mockImplementationOnce(async (message) => {
			// Another manager edits the schedule meanwhile
			live().pendingLog = { id: "b", kind: "edited", userId: "2" };
			return send(message);
		});
		// Its confirmation can't reserve the sending, held by the first one
		expect(await publishPending(client, guild, "cycle", undefined, false)).toBeDefined();
		expect(sent).toHaveLength(2);
		expect(live().pendingLog).toBeUndefined();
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
		// Discord confirmed it is gone: the reference is forgotten
		expect(lost.stored).toBeUndefined();
	});

	it("forgets a copy whose attachment is missing from the message", async () => {
		const { guild } = setup("logs");
		const lost = {
			...banner("https://cdn/a.png"),
			stored: { channelId: "logs", messageId: "m9", name: "banner-1.png" },
		};
		await readBanner(guild, lost);
		expect(lost.stored).toBeUndefined();
		expect(fetched).toEqual(["https://cdn/a.png"]);
	});

	it("keeps the copy after a temporary failure", async () => {
		const { guild } = setup("logs");
		const stored = { channelId: "flaky", messageId: "m1", name: "banner-1.png" };
		const kept = { ...banner("https://cdn/a.png"), stored };
		await readBanner(guild, kept);
		expect(kept.stored).toEqual(stored);
	});
});

describe("deletions in the logs", () => {
	const stored = (channelId: string, messageId: string) => ({
		...banner("https://cdn/a.png"),
		stored: { channelId, messageId, name: "banner-1.png" },
	});

	function listen() {
		let data = {
			schedules: {
				a: { banners: { x: stored("logs", "m1"), y: stored("logs", "m2") } },
				b: { banners: { z: stored("old", "m3") } },
			},
			settings: { logs: "logs" },
		};
		const client = Object.assign(new EventEmitter(), {
			settings: {
				get: () => structuredClone(data),
				set: vi.fn((_: string, value: typeof data) => {
					data = structuredClone(value);
				}),
				delete: vi.fn(() => {
					data.settings = {} as typeof data.settings;
				}),
			},
		});
		onLogsDelete(client as never);
		const refs = () =>
			Object.values(data.schedules).flatMap((s) =>
				Object.values(s.banners).map((b) => b.stored?.messageId)
			);
		return { client, refs, data: () => data };
	}

	it("forgets the copies of a deleted message", () => {
		const { client, refs } = listen();
		client.emit("messageDelete", { guildId: "g", id: "m1" });
		expect(refs()).toEqual([undefined, "m2", "m3"]);
	});

	it("forgets the copies of several deleted messages", () => {
		const { client, refs } = listen();
		client.emit(
			"messageDeleteBulk",
			new Map([
				["m2", {}],
				["m3", {}],
			]),
			{ guildId: "g" }
		);
		expect(refs()).toEqual(["m1", undefined, undefined]);
	});

	it("saves nothing when no copy is concerned", () => {
		const { client } = listen();
		client.emit("messageDelete", { guildId: "g", id: "other" });
		expect(client.settings.set).not.toHaveBeenCalled();
	});

	it("forgets the copies of a deleted channel, and disables its logs", () => {
		const { client, refs, data } = listen();
		const channel = (id: string) => ({ id, isDMBased: () => false, guild: { id: "g" } });
		client.emit("channelDelete", channel("old"));
		expect(refs()).toEqual(["m1", "m2", undefined]);
		expect(data().settings.logs).toBe("logs");
		client.emit("channelDelete", channel("logs"));
		expect(refs()).toEqual([undefined, undefined, undefined]);
		expect(data().settings.logs).toBeUndefined();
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

	it("describes the changed fields of a variable, for the reply of a command", () => {
		const ul = ((key: string, opts?: Record<string, string>) =>
			key === "logs.change"
				? `${opts?.name}: ${opts?.before} → ${opts?.after}`
				: key) as never;
		const lines = changeLines(
			ul,
			variableChanges(
				{ start: 0, step: 1, cron: "0 0 * * *", computeAtStart: false },
				{ start: 5, step: 1, cron: "0 0 * * *", computeAtStart: true }
			)
		);
		expect(lines).toEqual([
			"start: `0` → `5`",
			"computeAtStart: common.disabled → common.enabled",
		]);
		expect(changeLines(ul, variableChanges({ step: 1 }, { step: 1 }))).toEqual([]);
	});
});

describe("formatting of the logs", () => {
	it("never makes two different values look the same", () => {
		expect(code("`{{count}}`")).not.toBe(code("'{{count}}'"));
		expect(code("a`b")).toBe("``a`b``");
		expect(code("`a`")).toBe("`` `a` ``");
		expect(code("plain")).toBe("`plain`");
		expect(code(" a ")).toBe("`  a  `");
		expect(code(" a ")).not.toBe(code("a"));
	});

	it("compares the values before formatting them", async () => {
		const { guild, client, sent } = setup("logs");
		await logChanges(client, guild, "1", () => "Title", [[() => "same", "a", "a", code]]);
		expect(sent).toHaveLength(0);
		await logChanges(client, guild, "1", () => "Title", [
			[() => "x", "`a`", "'a'", code],
		]);
		expect(sent).toHaveLength(1);
	});

	it("splits the long contents", () => {
		const parts = splitLines(["a".repeat(5), "b".repeat(12), "c"], 10);
		expect(parts).toEqual(["aaaaa", "bbbbbbbbbb", "bb\nc"]);
		expect(parts.every((part) => part.length <= 10)).toBe(true);
	});

	it("sends a change too long for one message in several", async () => {
		const { guild, client, sent } = setup("logs");
		await logChanges(client, guild, "1", () => "Title", [
			[() => "template", code("x".repeat(2000)), code("y".repeat(2000))],
		]);
		expect(sent.length).toBeGreaterThan(1);
		for (const message of sent) expectValid(flatten(message.components));
	});
});
