/** biome-ignore-all lint/suspicious/noExplicitAny: simplification */
import type * as Djs from "discord.js";
import { DateTime } from "luxon";
import type { EClient } from "@/client";
import * as count from "@/commands/template/count";
import * as date from "@/commands/template/date";
import * as weather from "@/commands/template/weather";
import type { Schedule, TemplateContext } from "@/interface";
import { TEMPLATES } from "@/interface/constant";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Discord refuses the events starting in the past: an ongoing block starts a bit later */
const ONGOING_DELAY = MINUTE_MS;

/** Time displayed by the clock of the zone, counted as if there were no time change */
function wallClock(date: DateTime) {
	return DateTime.fromObject(date.toObject(), { zone: "utc" }).toMillis();
}

function computeInitialBlockIndex(
	anchorISO: string,
	blockMs: number,
	zone: string,
	startHHMM: string,
	now = DateTime.now()
) {
	const [hh, mm] = startHHMM.split(":").map(Number);
	const firstStart = DateTime.fromISO(anchorISO, { zone }).set({
		hour: hh ?? 0,
		minute: mm ?? 0,
		second: 0,
		millisecond: 0,
	});

	// The blocks follow the clock of the zone, not the elapsed time. The margin starts a bit
	// earlier rather than skip a block around a time change, as the blocks already started
	// are ignored later.
	const elapsed = wallClock(now.setZone(zone)) - wallClock(firstStart);
	return Math.floor(Math.max(0, elapsed - HOUR_MS) / blockMs);
}

function blockStartAt(
	s: Pick<Schedule, "anchorISO" | "blockMs" | "start">,
	blockIndex: number
): DateTime {
	const anchor = DateTime.fromISO(s.anchorISO, { zone: s.start.zone }).startOf("day");
	const [hh, mm] = s.start.hhmm.split(":").map(Number);
	// Count in days and in time of the clock rather than in elapsed time, which would
	// shift the blocks at each time change
	const total = ((hh ?? 0) * 60 + (mm ?? 0)) * MINUTE_MS + s.blockMs * blockIndex;
	const time = ((total % DAY_MS) + DAY_MS) % DAY_MS;
	return anchor.plus({ days: Math.floor(total / DAY_MS) }).set({
		hour: Math.floor(time / HOUR_MS),
		minute: Math.floor((time % HOUR_MS) / MINUTE_MS),
		second: Math.floor((time % MINUTE_MS) / 1000),
		millisecond: Math.floor(time % 1000),
	});
}

/** Time on the clock of the zone at which the block starts, before any time change moves it */
function blockWallClock(s: Pick<Schedule, "anchorISO" | "blockMs" | "start">, i: number) {
	const [hh, mm] = s.start.hhmm.split(":").map(Number);
	const day = DateTime.fromISO(s.anchorISO, { zone: "utc" }).startOf("day").toMillis();
	return day + ((hh ?? 0) * 60 + (mm ?? 0)) * MINUTE_MS + s.blockMs * i;
}

/**
 * Last block started, if it is not over yet. `start` is its theoretical start, and
 * `eventStart` the one to give to Discord.
 */
function ongoingBlock(
	s: Pick<Schedule, "anchorISO" | "blockMs" | "lenMs" | "start">,
	now = DateTime.now()
) {
	// The time skipped when the clock goes forward moves the blocks inside it to the next
	// hour: there, a block can start after the next one. Their time on the clock before that
	// move always grows: the search starts from the last block whose time on the clock is
	// past, and goes back to the first one already started, at most an hour before.
	const last = Math.floor(
		(wallClock(now.setZone(s.start.zone)) - blockWallClock(s, 0)) / s.blockMs
	);
	const span = Math.ceil(HOUR_MS / s.blockMs);
	let index: number | undefined;
	// When the clock goes back, the blocks of the repeated hour started at its first pass:
	// their time on the clock can be ahead of the current one by up to an hour. Past `last`,
	// the starts grow with the index, so a binary search finds the last one already started.
	let lo = Math.max(0, last + 1);
	let hi = last + span;
	while (lo <= hi) {
		const mid = Math.floor((lo + hi) / 2);
		if (blockStartAt(s, mid) <= now) {
			index = mid;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	const first = Math.max(0, last - span);
	for (let i = last; i >= first && index === undefined; i--)
		if (blockStartAt(s, i) <= now) index = i;
	if (index === undefined) return;
	const start = blockStartAt(s, index);
	const end = start.plus({ milliseconds: s.lenMs });
	const eventStart = now.plus({ milliseconds: ONGOING_DELAY });
	// Not worth an event when there is almost nothing left
	if (end <= eventStart.plus({ milliseconds: ONGOING_DELAY })) return;
	return { index, start, end, eventStart };
}

function labelAt(s: Pick<Schedule, "labels">, blockIndex: number) {
	const i = ((blockIndex % s.labels.length) + s.labels.length) % s.labels.length;
	return s.labels[i];
}

async function processTemplate(
	text: string,
	client: EClient,
	guild: Djs.Guild,
	start = false,
	templatesRegex = TEMPLATES,
	context?: TemplateContext
): Promise<string> {
	function getAllValues(obj: Record<string, any>): any[] {
		return Object.values(obj).flatMap((v) =>
			typeof v === "object" && !(v instanceof RegExp) ? getAllValues(v) : [v]
		);
	}

	const templates: RegExp[] = getAllValues(templatesRegex);
	let result = text;
	for (const tpl of templates) {
		switch (tpl) {
			case templatesRegex.date:
				result = date.processTemplate(client, guild, result, start, templatesRegex);
				continue;

			case templatesRegex.count:
				result = count.processTemplate(client, guild, result, start, templatesRegex);
				continue;

			case templatesRegex.weather.emoji:
			case templatesRegex.weather.short:
			case templatesRegex.weather.long:
				result = await weather.processTemplate(
					client,
					guild,
					result,
					start,
					templatesRegex,
					context
				);
		}
	}

	return result;
}

export { blockStartAt, computeInitialBlockIndex, labelAt, ongoingBlock, processTemplate };
