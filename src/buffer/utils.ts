/** biome-ignore-all lint/suspicious/noExplicitAny: simplification */
import type * as Djs from "discord.js";
import { DateTime } from "luxon";
import type { EClient } from "@/client";
import * as count from "@/commands/template/count";
import * as date from "@/commands/template/date";
import * as weather from "@/commands/template/weather";
import type { Schedule } from "@/interface";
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

/**
 * Last block started, if it is not over yet. `start` is its theoretical start, and
 * `eventStart` the one to give to Discord.
 */
function ongoingBlock(
	s: Pick<Schedule, "anchorISO" | "blockMs" | "lenMs" | "start">,
	now = DateTime.now()
) {
	// The time skipped when the clock goes forward moves the blocks inside it to the next
	// hour: there, a block can start after the next one. Every start up to an hour ahead is
	// looked at, so a block already started is not hidden by a later one still to come.
	const horizon = now.plus({ milliseconds: HOUR_MS });
	let index: number | undefined;
	for (
		let i = computeInitialBlockIndex(
			s.anchorISO,
			s.blockMs,
			s.start.zone,
			s.start.hhmm,
			now
		);
		blockStartAt(s, i) <= horizon;
		i++
	)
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
	templatesRegex = TEMPLATES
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
					templatesRegex
				);
		}
	}

	return result;
}

export { blockStartAt, computeInitialBlockIndex, labelAt, ongoingBlock, processTemplate };
