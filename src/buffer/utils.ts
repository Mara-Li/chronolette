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
const DAY_MINUTES = 24 * 60;
/** Discord refuses the events starting in the past: an ongoing block starts a bit later */
const ONGOING_DELAY = MINUTE_MS;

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

	// A time change may add an hour to the elapsed time: start a bit earlier rather than
	// skip a block, as the ones already started are ignored later
	const diffMs = Math.max(0, now.toMillis() - firstStart.toMillis() - HOUR_MS);
	return Math.floor(diffMs / blockMs);
}

function blockStartAt(
	s: Pick<Schedule, "anchorISO" | "blockMs" | "start">,
	blockIndex: number
): DateTime {
	const anchor = DateTime.fromISO(s.anchorISO, { zone: s.start.zone }).startOf("day");
	const [hh, mm] = s.start.hhmm.split(":").map(Number);
	// Count in days and in time of the clock rather than in elapsed time, which would
	// shift the blocks at each time change
	const minutes =
		(hh ?? 0) * 60 + (mm ?? 0) + Math.floor((s.blockMs * blockIndex) / MINUTE_MS);
	const time = minutes % DAY_MINUTES;
	return anchor.plus({ days: Math.floor(minutes / DAY_MINUTES) }).set({
		hour: Math.floor(time / 60),
		minute: time % 60,
		second: 0,
		millisecond: 0,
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
	let index = computeInitialBlockIndex(
		s.anchorISO,
		s.blockMs,
		s.start.zone,
		s.start.hhmm,
		now
	);
	while (blockStartAt(s, index + 1) <= now) index++;
	const start = blockStartAt(s, index);
	const end = start.plus({ milliseconds: s.lenMs });
	const eventStart = now.plus({ milliseconds: ONGOING_DELAY });
	// Not worth an event when there is almost nothing left
	if (start > now || end <= eventStart.plus({ milliseconds: ONGOING_DELAY })) return;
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

export { computeInitialBlockIndex, blockStartAt, ongoingBlock, labelAt, processTemplate };
