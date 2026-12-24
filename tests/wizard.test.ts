import { ComponentType, type ModalSubmitInteraction } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import type { WizardState } from "../src/interfaces";
import { expectValid, flatten, ids, ul } from "./helpers";

// No database nor gateway in the tests
vi.mock("enmap", () => ({ default: class {} }));

const { wizardKey } = await import("../src/interfaces/constant");
const { buildBlockModal, buildWizardPanel, wizardId } = await import(
	"../src/commands/schedule/create/view"
);
const {
	handleWizard,
	pruneWizards,
	removeBanner,
	removeBlock,
	saveBlock,
	saveSettings,
	startEdition,
} = await import("../src/commands/schedule/create/wizard");

const banner = { url: "https://cdn.discordapp.com/a.png", contentType: "image/png" };

function wizard(labels: string[], extra: Partial<WizardState> = {}) {
	return {
		guildId: "1",
		userId: "123456789012345678",
		view: "blocks",
		current: 1,
		zone: "Europe/Paris",
		settings: {
			blockMs: 172800000,
			lenMs: 7200000,
			start: { hhmm: "21:00", zone: "Europe/Paris" },
			location: "x".repeat(100),
			locationType: 3,
		},
		labels,
		descriptions: {},
		createdBy: "123456789012345678",
		startedAt: 1700000000000,
		banners: {},
		...extra,
	} as WizardState;
}

function submit(label: string, description = "") {
	const values: Record<string, string> = { label, description };
	return {
		fields: {
			getTextInputValue: (id: string) => values[id],
			getUploadedFiles: () => null,
		},
	} as unknown as ModalSubmitInteraction;
}

/** Like the real database, it only stores and gives serialized copies */
function database(...states: WizardState[]) {
	const rows = new Map(
		states.map((s) => [wizardKey(s.guildId, s.userId) as string, JSON.stringify(s)])
	);
	return {
		rows,
		get: (key: string): WizardState | undefined =>
			rows.has(key) ? JSON.parse(rows.get(key)!) : undefined,
		set: (key: string, value: WizardState) => rows.set(key, JSON.stringify(value)),
		delete: (key: string) => rows.delete(key),
		entries: () => [...rows].map(([k, v]) => [k, JSON.parse(v)]),
	};
}

const actions = (state: WizardState) =>
	ids(flatten(buildWizardPanel(state, ul, "fr"))).map((id) => id.split(":")[1]);

describe("wizard panel", () => {
	it("stays within the limits of Discord on every step", () => {
		const labels = Array.from({ length: 20 }, (_, i) => `${i}`.padEnd(100, "l"));
		const record = <T>(value: T) => Object.fromEntries(labels.map((l) => [l, value]));
		const extra = {
			descriptions: record("d".repeat(1000)),
			banners: record(banner),
		};
		const states = [
			...labels.map((_, i) => wizard(labels, { ...extra, current: i + 1 })),
			wizard(labels, { ...extra, view: "summary" }),
			wizard(labels, { ...extra, view: "summary", editingScheduleId: "a-long-cycle" }),
			wizard(labels, { ...extra, error: "error" }),
			wizard([]),
			wizard([], { settings: undefined, error: "error" }),
		];
		for (const state of states) expectValid(flatten(buildWizardPanel(state, ul, "fr")));
	});

	it("offers a menu to change the block when there are several", () => {
		const menu = (state: WizardState) =>
			flatten(buildWizardPanel(state, ul, "fr")).find(
				(c) => c.type === ComponentType.StringSelect
			);
		expect(menu(wizard(["a"]))).toBeUndefined();
		expect(menu(wizard(["a", "b"], { current: 2 })).options).toMatchObject([
			{ label: "1. a", value: "1", default: false },
			{ label: "2. b", value: "2", default: true },
		]);
	});

	it("uses the title of the block as its edit button, and the losing actions in a menu", () => {
		const components = flatten(buildWizardPanel(wizard(["a"]), ul, "fr"));
		const actionsOf = (list: Parameters<typeof ids>[0]) =>
			ids(list).map((id) => id.split(":")[1]);
		const menu = components.find((c) => c.type === ComponentType.OverflowMenu);
		expect(components.find((c) => c.type === ComponentType.Button).label).toBe("a");
		expect(menu.groups[0].label).toBe("Supprimer");
		expect(
			menu.groups.map((g: { components: never[] }) => actionsOf(g.components))
		).toEqual([["remove"], ["cancel"]]);
		expect(actionsOf(components)).toEqual([
			"modify",
			"add",
			"summary",
			"remove",
			"cancel",
		]);
	});

	it("shows the title in full when it is too long for the button", () => {
		const content = (label: string) =>
			flatten(buildWizardPanel(wizard([label]), ul, "fr"))
				.map((c) => c.content ?? "")
				.join();
		expect(content("a".repeat(80))).not.toContain("a".repeat(80));
		expect(content("a".repeat(81))).toContain(`### ${"a".repeat(81)}`);
	});

	it("only asks for a block when there are none", () => {
		expect(actions(wizard([]))).toEqual(["add", "settings", "cancel"]);
	});

	it("only changes the settings from the summary of a creation", () => {
		const view = "summary";
		expect(actions(wizard(["a"], { view }))).toContain("startDate");
		expect(actions(wizard(["a"], { view, editingScheduleId: "id" }))).toEqual([
			"blocks",
			"confirm",
			"cancel",
		]);
	});

	it("only offers to create the current block when there is one", () => {
		vi.useFakeTimers({ now: new Date("2026-12-19T21:00:00Z") });
		const start = { hhmm: "00:00", zone: "Europe/Paris" };
		const settings = { ...wizard([]).settings!, lenMs: 172740000, start };
		const summary = (extra: Partial<WizardState>) =>
			wizard(["{{date}} Day", "Night"], { view: "summary", settings, ...extra });
		const content = (state: WizardState) =>
			JSON.stringify(flatten(buildWizardPanel(state, ul, "fr")));

		expect(actions(summary({}))).toContain("ongoing");
		expect(content(summary({}))).toContain("`{{date}} Day` a déjà commencé");
		expect(content(summary({ createOngoing: 0 }))).toContain("une minute après");
		// Only the displayed block is approved
		expect(content(summary({ createOngoing: 1 }))).not.toContain("une minute après");
		expect(actions(summary({ anchorISO: "2026-12-20" }))).not.toContain("ongoing");
		expect(actions(summary({ editingScheduleId: "id" }))).not.toContain("ongoing");

		const labels = Array.from({ length: 20 }, (_, i) => `${i}`.padEnd(100, "l"));
		const descriptions = Object.fromEntries(labels.map((l) => [l, "d".repeat(1000)]));
		const banners = Object.fromEntries(labels.map((l) => [l, banner]));
		expectValid(
			flatten(buildWizardPanel(summary({ labels, descriptions, banners }), ul, "fr"))
		);
		vi.useRealTimers();
	});

	it("only offers to remove the banner of a block which has one", () => {
		const state = wizard(["a", "b"], { banners: { a: banner } });
		expect(actions(state)).toContain("removeBanner");
		expect(actions({ ...state, current: 2 })).not.toContain("removeBanner");
	});

	it("builds the modal of a block", () => {
		const empty = flatten([buildBlockModal(wizard([]), 1, ul)]);
		expect(empty.find((c) => c.type === ComponentType.FileUpload).file_types).toEqual([
			".png",
			".jpg",
			".jpeg",
			".gif",
		]);
		const filled = flatten([
			buildBlockModal(wizard(["a"], { banners: { a: banner } }), 1, ul),
		]);
		// The banner is removed from the panel, not from the modal
		expect(filled.some((c) => c.type === ComponentType.Checkbox)).toBe(false);
	});
});

describe("saveBlock", () => {
	it("keeps the banner of a renamed block", () => {
		const state = wizard(["a", "b"], {
			banners: { a: banner },
			descriptions: { a: "old" },
		});
		expect(saveBlock(submit("c", "new"), state, 1, ul)).toBeUndefined();
		expect(state.labels).toEqual(["c", "b"]);
		expect(state.banners).toEqual({ c: banner });
		expect(state.descriptions).toEqual({ c: "new" });
	});

	it("removes an emptied description, but keeps the banner", () => {
		const state = wizard(["a"], {
			banners: { a: banner },
			descriptions: { a: "old" },
		});
		saveBlock(submit("a", ""), state, 1, ul);
		expect(state.banners).toEqual({ a: banner });
		expect(state.descriptions).toEqual({});
	});

	it("refuses a duplicate label without changing anything", () => {
		const state = wizard(["a", "b"]);
		expect(saveBlock(submit("b"), state, 1, ul)).toContain("`b`");
		expect(state.labels).toEqual(["a", "b"]);
	});
});

describe("uploaded banner", () => {
	const upload = (file: object) => {
		const interaction = submit("a", "new");
		interaction.fields.getUploadedFiles = (() => ({ first: () => file })) as never;
		return interaction;
	};
	const file = { name: "a.png", url: "new", contentType: "image/png", width: 800 };

	it("replaces the banner with a valid image", () => {
		const state = wizard(["a"], { banners: { a: banner } });
		saveBlock(upload(file), state, 1, ul);
		expect(state.banners.a.url).toBe("new");
	});

	it.each([
		["another type of file", { contentType: "application/pdf", width: null }],
		["an unsupported image", { contentType: "image/svg+xml" }],
		["an unreadable image", { width: null }],
		["an unknown type", { contentType: null }],
	])("reports %s, but keeps the text and the previous banner", async (_, change) => {
		const state = wizard(["a"], { banners: { a: banner } });
		const wizards = database(state);
		const update = vi.fn();
		const followUp = vi.fn();
		const interaction = Object.assign(upload({ ...file, ...change }), {
			customId: wizardId("block", state, 1),
			guild: { id: state.guildId },
			guildId: state.guildId,
			user: { id: state.userId },
			locale: "fr",
			replied: true,
			isModalSubmit: () => true,
			isFromMessage: () => true,
			update,
			followUp,
		});
		const client = { settings: { get: () => undefined }, wizards };
		await handleWizard(interaction as never, client as never);
		const saved = wizards.get(wizardKey(state.guildId, state.userId));
		expect(saved?.banners).toEqual({ a: banner });
		expect(saved?.descriptions).toEqual({ a: "new" });
		expect(update).toHaveBeenCalledOnce();
		expect(followUp.mock.calls[0][0].content).toContain("`a.png`");
	});
});

describe("saved wizards", () => {
	const click = async (
		wizards: ReturnType<typeof database>,
		state: WizardState,
		action: "select" | "ongoing" | "remove" | "removeBanner" | "cancel",
		values: string[] = [],
		index?: number,
		revision?: number
	) => {
		const update = vi.fn();
		const interaction = {
			customId: wizardId(action, state, index, revision),
			guild: { id: state.guildId },
			guildId: state.guildId,
			user: { id: state.userId },
			locale: "fr",
			isModalSubmit: () => false,
			isButton: () => action !== "select",
			isStringSelectMenu: () => action === "select",
			values,
			update,
		};
		// Each click gets a new client, as after a restart
		const client = { settings: { get: () => undefined }, wizards };
		await handleWizard(interaction as never, client as never);
		expect(update).toHaveBeenCalledOnce();
	};

	it("keeps every change through a restart", async () => {
		const state = wizard(["a", "b", "c"]);
		const key = wizardKey(state.guildId, state.userId);
		const wizards = database(state);
		await click(wizards, state, "select", ["2"]);
		await click(wizards, state, "remove");
		await click(wizards, state, "ongoing", [], 4);
		expect(wizards.get(key)).toMatchObject({
			labels: ["a", "c"],
			current: 2,
			createOngoing: 4,
		});
		await click(wizards, state, "cancel");
		expect(wizards.rows.size).toBe(0);
	});

	it("removes the banner of the displayed block", async () => {
		const state = wizard(["a", "b"], {
			banners: { a: banner, b: banner },
			descriptions: { a: "text" },
		});
		const key = wizardKey(state.guildId, state.userId);
		const wizards = database(state);
		await click(wizards, state, "removeBanner", [], 1, 0);
		expect(wizards.get(key)).toMatchObject({
			labels: ["a", "b"],
			descriptions: { a: "text" },
			current: 1,
		});
		expect(wizards.get(key)?.banners).toEqual({ b: banner });
	});

	it("doesn't overwrite a draft started during the confirmation", async () => {
		const state = wizard(["a"]);
		const key = wizardKey(state.guildId, state.userId);
		const wizards = database(state);
		const other = wizard(["b"], { startedAt: state.startedAt + 1 });
		const user = { id: state.userId };
		const base = {
			guild: { id: state.guildId },
			guildId: state.guildId,
			user,
			locale: "fr",
		};
		const client = { settings: { get: () => ({ schedules: {}, events: {} }) }, wizards };
		const refused = vi.fn();
		const followUp = vi.fn();
		const interaction = {
			...base,
			customId: wizardId("confirm", state),
			memberPermissions: { has: () => true },
			isModalSubmit: () => false,
			isStringSelectMenu: () => false,
			followUp,
			deferUpdate: async () => {
				// A new wizard can't replace the draft while it is being confirmed
				await startEdition(
					{ ...base, reply: refused } as never,
					client as never,
					{ scheduleId: "x", start: { zone: "Europe/Paris" }, labels: [] } as never
				);
				// It is replaced anyway, as if it happened just before the confirmation
				wizards.set(key, other);
			},
			deferred: true,
		};
		await handleWizard(interaction as never, client as never);
		expect(refused.mock.calls[0][0].content).toBe(ul("error.confirming"));
		expect(followUp.mock.calls[0][0].content).toBe(ul("error.wizardNotFound"));
		expect(wizards.get(key)).toEqual(other);
	});

	it("deletes the abandoned ones, or the ones of a guild", () => {
		const now = Date.now();
		const create = () =>
			database(
				wizard([], { userId: "old" }),
				wizard([], { userId: "new", startedAt: now }),
				wizard([], { guildId: "2", userId: "new", startedAt: now })
			);
		const old = create();
		pruneWizards({ wizards: old } as never);
		expect([...old.rows.keys()]).toEqual(["1:new", "2:new"]);
		const left = create();
		pruneWizards({ wizards: left } as never, "1");
		expect([...left.rows.keys()]).toEqual(["2:new"]);
	});
});

describe("blocks", () => {
	it("refuses a modal opened before the blocks changed", () => {
		const state = wizard(["a", "b", "c"], { current: 1 });
		removeBlock(state);
		// Opened for "b" at the index 2, which is now "c"
		expect(saveBlock(submit("b revised"), state, 2, ul, 0)).toBe(
			ul("error.outdatedBlock")
		);
		expect(state.labels).toEqual(["b", "c"]);
		expect(saveBlock(submit("c revised"), state, 2, ul, 1)).toBeUndefined();
		expect(state.labels).toEqual(["b", "c revised"]);
	});

	it("doesn't remove a banner from an outdated panel", () => {
		const state = wizard(["a", "b"], { banners: { a: banner, b: banner } });
		removeBlock(state);
		// Displayed for "a" at the index 1, which is now "b"
		removeBanner(state, 1, 0);
		expect(state.banners).toEqual({ b: banner });
		removeBanner(state, 1, 1);
		expect(state.banners).toEqual({});
	});

	it("doesn't read the keys inherited by the records", () => {
		const state = wizard([]);
		expect(saveBlock(submit("constructor"), state, 1, ul)).toBeUndefined();
		expect(state.banners).toEqual({});
		expect(state.descriptions).toEqual({});
		expect(() => buildWizardPanel(state, ul, "fr")).not.toThrow();
	});

	it("adds a block at the end", () => {
		const state = wizard(["a"], { view: "summary" });
		expect(saveBlock(submit("b", "text"), state, 2, ul)).toBeUndefined();
		expect(state).toMatchObject({
			labels: ["a", "b"],
			descriptions: { b: "text" },
			current: 2,
			view: "blocks",
		});
	});

	it("removes the displayed block with its content", () => {
		const state = wizard(["a", "b"], { current: 2, banners: { a: banner, b: banner } });
		removeBlock(state);
		expect(state).toMatchObject({ labels: ["a"], current: 1 });
		expect(state.banners).toEqual({ a: banner });
		removeBlock(state);
		expect(state).toMatchObject({ labels: [], current: 1 });
	});
});

describe("saveSettings", () => {
	const values = { block: "2j", len: "2h", start: "21:00", locationText: "Online" };

	it("keeps an invalid input until it is fixed", () => {
		const state = wizard([], { settings: undefined });
		saveSettings(state, { ...values, len: "abc" }, ul, "fr");
		expect(state.error).toContain("abc");
		expect(state.draft?.len).toBe("abc");
		expect(state.settings).toBeUndefined();

		saveSettings(state, values, ul, "fr");
		expect(state.error).toBeUndefined();
		expect(state.draft).toBeUndefined();
		expect(state.settings).toEqual({
			blockMs: 172800000,
			lenMs: 7200000,
			start: { hhmm: "21:00", zone: "Europe/Paris" },
			location: "Online",
			locationType: 3,
		});
	});

	it("keeps the previous settings when the new ones are invalid", () => {
		const state = wizard(["a"]);
		const { settings } = state;
		saveSettings(state, { ...values, start: "99:99" }, ul, "fr");
		expect(state.error).toBeDefined();
		expect(state.settings).toEqual(settings);
	});
});
