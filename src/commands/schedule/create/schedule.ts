import humanId from "human-id";
import { DateTime } from "luxon";
import { computeInitialBlockIndex } from "@/buffer/utils";
import type { EventGuildData, Schedule, ScheduleSettings } from "@/interface";

/** Id of a new schedule, unused in the guild */
export function newScheduleId(g: EventGuildData) {
	let id: string;
	do id = humanId({ separator: "-", capitalize: false });
	while (g.schedules?.[id]);
	return id;
}

export function createSchedule(
	g: EventGuildData,
	args: {
		labels: string[]; // ["A","B"] ou ["A","A","B","B"] etc.
		settings: ScheduleSettings;
		anchorISO?: string; // "YYYY-MM-DD"
		createOngoing?: number; // index of the block already started to create too
		createdBy: string;
		scheduleId?: string; // reserved beforehand
	}
) {
	const { labels, settings, createdBy } = args;
	const { blockMs, start } = settings;
	const anchorISO = args.anchorISO ?? DateTime.now().setZone(start.zone).toISODate()!;

	const scheduleId = args.scheduleId ?? newScheduleId(g);
	const s: Schedule = {
		...settings,
		scheduleId,
		labels,
		anchorISO,
		nextBlockIndex: computeInitialBlockIndex(anchorISO, blockMs, start.zone, start.hhmm),
		createOngoing: args.createOngoing,
		active: true,
		createdBy,
		createdAt: Date.now(),
	};

	g.schedules[scheduleId] = s;

	return { scheduleId, schedule: s };
}
