import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { DateTime } from "luxon";
import { labelCover, readBanner } from "@/banners";
import type { EClient } from "@/client";
import { replyError } from "@/commands/components";
import { deleteDiscordEvent } from "@/commands/schedule/events";
import type {
	EventGuildData,
	EventKey,
	EventRow,
	Schedule,
	TemplateContext,
} from "@/interface";
import { publishPending } from "@/logs";
import { ownEntry, updateGuild, withGuildLock } from "@/utils";
import { eventKey, TEMPLATES } from "../interfaces/constant";
import { blockStartAt, labelAt, ongoingBlock, processTemplate } from "./utils";

const FUTURE_MIN_BLOCKS = 2; // number of future events we always want visible

/**
 * Create the missing future events of every schedule of the guild.
 * Two calls never run at the same time: the second waits, then sees the events of the first.
 */
export function ensureBufferForGuild(client: EClient, guildId: string) {
	return withGuildLock(guildId, () => fillBuffer(client, guildId));
}

/** Index of the ongoing block whose creation was approved, if it is still ongoing */
function approvedOngoing(s: Schedule) {
	const ongoing = ongoingBlock(s);
	if (!ongoing) return;
	// Saved as `true` before the approval was bound to a block
	return s.createOngoing === true || s.createOngoing === ongoing.index
		? ongoing.index
		: undefined;
}

/** Failure of the buffer on some schedules; the other ones were filled anyway */
export class BufferError extends Error {
	constructor(readonly failed: Map<string, unknown>) {
		const [first] = failed.values();
		super(first instanceof Error ? first.message : String(first));
	}
}

async function fillBuffer(client: EClient, guildId: string) {
	await retryOrphanDeletions(client, guildId);
	const g = client.settings.get(guildId);
	if (!g?.schedules) return;
	const guild = client.guilds.cache.get(guildId);
	if (!guild) return; // no guild available anymore → stop here cleanly

	// The logs of the schedules saved just before the bot stopped
	for (const [scheduleId, s] of Object.entries(g.schedules))
		if (s.pendingLog)
			await publishPending(client, guild, scheduleId).catch((err) =>
				console.error(`[${guildId}] Failed to send the log of ${scheduleId}:`, err)
			);

	// A schedule that fails doesn't prevent the others from being filled
	const failed = new Map<string, unknown>();
	for (const scheduleId of Object.keys(g.schedules)) {
		try {
			await fillSchedule(client, guild, scheduleId);
		} catch (err) {
			failed.set(scheduleId, err);
		}
	}
	if (failed.size) throw new BufferError(failed);
}

async function fillSchedule(client: EClient, guild: Djs.Guild, scheduleId: string) {
	const guildId = guild.id;
	// Read again before each schedule: it may have been paused or changed meanwhile
	const live = client.settings.get(guildId);
	let s = live?.schedules?.[scheduleId];
	if (!live || !s?.active) return;
	const FutureMinBlocks = live.settings?.futurMinBlock ?? FUTURE_MIN_BLOCKS;

	const now = DateTime.now().setZone(s.start.zone);

	// An event asked for the ongoing block before the bot stopped may exist without its row
	if (s.ongoingRequest) {
		const isSettled = await adoptOngoing(client, guild, s).catch((err) => {
			console.error(
				`[${guildId}] Failed to look for the ongoing event of ${scheduleId}:`,
				err
			);
			return false;
		});
		s = client.settings.get(guildId)?.schedules?.[scheduleId];
		if (!s?.active) return;
		// Still unknown: neither created again nor declared over, until it is found or not
		if (!isSettled) s = { ...s, createOngoing: undefined };
	}

	// the block already started is only created when asked, and only once
	if (s.createOngoing !== undefined) {
		const index = approvedOngoing(s);
		const start = index === undefined ? undefined : blockStartAt(s, index).toISO()!;
		const events = client.settings.get(guildId)?.events ?? {};
		let isDone = true;
		if (index !== undefined && start && !events[eventKey(scheduleId, start)]) {
			// Optional: Discord refusing it must not prevent the creation of the future events
			try {
				const created = await createBlockEvent(client, guild, live, s, index, true);
				if (created) saveEvent(client, guildId, created);
			} catch (err) {
				console.error(
					`[${guildId}] Failed to create the ongoing event of ${scheduleId}:`,
					err
				);
				// Tried again by the next checks, as long as the block is ongoing
				isDone = false;
			}
			// Refused or saved: there is nothing left to find
			setOngoingRequest(client, guildId, scheduleId, undefined);
		} else if (index === undefined)
			console.info(`[${guildId}] The approved ongoing block of ${scheduleId} is over`);
		// Saved now, so a failure of the next ones can't create it twice
		if (isDone)
			updateGuild(client, guildId, (data) => {
				const schedule = data.schedules[scheduleId];
				if (schedule) delete schedule.createOngoing;
			});
	}

	// 1️⃣ compute once how many future events already exist
	const events = client.settings.get(guildId)?.events ?? {};
	let futureCount = Object.values(events).filter((ev) => {
		if (ev.scheduleId !== scheduleId) return false;
		if (ev.status !== "created") return false;
		const evStart = DateTime.fromISO(ev.start.iso, { zone: ev.start.zone });
		return evStart > now;
	}).length;

	let k = s.nextBlockIndex;

	// 2️⃣ while we haven't reached the quota, attempt to add blocks
	while (futureCount < FutureMinBlocks) {
		const start = blockStartAt(s, k); // theoretical start of block k

		// if this block is already past or ongoing → count it as "consumed"
		if (start <= now) {
			k++;
			continue;
		}

		// if it's already in the events (even if from a previous run), do not recreate it;
		// it is already part of the count made above
		const key = eventKey(scheduleId, start.toISO()!);
		if (events[key]) {
			k++;
			continue;
		}

		// The schedule may have been paused or deleted while the previous event was created
		if (!client.settings.get(guildId)?.schedules?.[scheduleId]?.active) break;
		const created = await createBlockEvent(client, guild, live, s, k);
		// Saved at once: a failure of the next one must not forget it. Also kept in the
		// local rows, as two blocks can start at the same time around a time change
		if (created) {
			saveEvent(client, guildId, created);
			events[created.key] = created.row;
		}

		futureCount++; // we just added a future event
		k++; // move to the next block
	}

	// 3️⃣ Update the schedule pointer if needed
	if (k !== s.nextBlockIndex)
		updateGuild(client, guildId, (data) => {
			const schedule = data.schedules[scheduleId];
			if (schedule) schedule.nextBlockIndex = k;
		});
}

type CreatedEvent = { key: EventKey; row: EventRow };

function saveEvent(client: EClient, guildId: string, { key, row }: CreatedEvent) {
	updateGuild(client, guildId, (data) => {
		data.events ??= {};
		data.events[key] = row;
	});
}

/** Create the event of the block `k` on Discord, and return its row without saving it. */
async function createBlockEvent(
	client: EClient,
	guild: Djs.Guild,
	g: EventGuildData,
	s: Schedule,
	k: number,
	isOngoing = false
): Promise<CreatedEvent | undefined> {
	const { scheduleId } = s;
	const start = blockStartAt(s, k);
	const label = labelAt(s, k);
	const rawDescription = ownEntry(s.description, label);
	const banner = ownEntry(s.banners, label);

	// prepare fields related to the type of discord event
	const entityType = Number(s.locationType) as Djs.GuildScheduledEventEntityType;
	const needsChannel =
		entityType === Djs.GuildScheduledEventEntityType.Voice ||
		entityType === Djs.GuildScheduledEventEntityType.StageInstance;
	const entityMetadata =
		entityType === Djs.GuildScheduledEventEntityType.External
			? { location: s.location }
			: undefined;

	// shared between name and description so a random weather stays the same
	const templateContext: TemplateContext = {};
	const name = await processTemplate(
		label,
		client,
		guild,
		false,
		TEMPLATES,
		templateContext
	);
	const description = rawDescription
		? await processTemplate(
				rawDescription,
				client,
				guild,
				false,
				TEMPLATES,
				templateContext
			)
		: undefined;
	const image = await readBanner(
		guild,
		banner,
		labelCover(guild, g, scheduleId, label, banner)
	);
	// Computed last, as the weather and the banner may take some time to load: the block
	// may be over, or the next one may have started meanwhile
	let eventStart = start;
	if (isOngoing) {
		const ongoing = ongoingBlock(s);
		if (ongoing?.index !== k) return;
		eventStart = ongoing.eventStart;
	}

	// Kept until the row is saved, to find the event if the bot stops in between
	if (isOngoing)
		setOngoingRequest(client, guild.id, scheduleId, {
			index: k,
			name,
			end: start.plus({ milliseconds: s.lenMs }).toMillis(),
			start: { iso: start.toISO()!, zone: s.start.zone },
			label,
			lenMs: s.lenMs,
			bannerUrl: banner?.url,
		});
	const ev = await guild.scheduledEvents.create({
		name,
		scheduledStartTime: eventStart.toISO()!,
		scheduledEndTime: start.plus({ milliseconds: s.lenMs }).toISO()!,
		privacyLevel: 2,
		entityType,
		entityMetadata,
		channel: needsChannel ? s.location : undefined,
		image,
		description,
	});
	return eventRow(
		s,
		{
			start: { iso: start.toISO()!, zone: s.start.zone },
			label,
			lenMs: s.lenMs,
			bannerUrl: banner?.url,
		},
		ev
	);
}

type Block = Pick<
	NonNullable<Schedule["ongoingRequest"]>,
	"start" | "label" | "lenMs" | "bannerUrl"
>;

/** Row of the event of a block, saved with the theoretical start of the block */
function eventRow(s: Schedule, block: Block, ev: Djs.GuildScheduledEvent): CreatedEvent {
	const { scheduleId } = s;
	const { start, label, lenMs, bannerUrl } = block;
	return {
		key: eventKey(scheduleId, start.iso),
		row: {
			scheduleId,
			discordEventId: ev.id,
			label,
			start,
			lenMs,
			status: "created",
			createdAt: Date.now(),
			locationSnapshot: ev.entityMetadata?.location ?? s.location ?? undefined,
			descriptionSnapshot: ev.description ?? ownEntry(s.description, label) ?? undefined,
			locationTypeSnapshot: ev.entityType,
			bannerUrl,
		},
	};
}

function setOngoingRequest(
	client: EClient,
	guildId: string,
	scheduleId: string,
	request: Schedule["ongoingRequest"]
) {
	updateGuild(client, guildId, (data) => {
		const schedule = data.schedules[scheduleId];
		if (!schedule) return;
		if (request) schedule.ongoingRequest = request;
		else delete schedule.ongoingRequest;
	});
}

/**
 * Look on Discord for the event of the ongoing block asked before the bot stopped, and save
 * its row if it was created. Then the approval is used up, so it is not created twice.
 * @returns false if Discord couldn't tell, to look again at the next check
 */
export async function adoptOngoing(client: EClient, guild: Djs.Guild, s: Schedule) {
	const request = s.ongoingRequest;
	if (!request) return true;
	const tracked = new Set(
		Object.values(client.settings.get(guild.id)?.events ?? {}).map(
			(ev) => ev.discordEventId
		)
	);
	const events = await guild.scheduledEvents.fetch();
	const found = events.find(
		(ev) =>
			ev.creatorId === client.user?.id &&
			ev.name === request.name &&
			ev.scheduledEndTimestamp === request.end &&
			!tracked.has(ev.id)
	);
	// Saved as it was asked: the settings may have changed since
	if (found) saveEvent(client, guild.id, eventRow(s, request, found));
	updateGuild(client, guild.id, (data) => {
		const schedule = data.schedules[s.scheduleId];
		if (!schedule) return;
		delete schedule.ongoingRequest;
		if (found) delete schedule.createOngoing;
	});
	return true;
}

/**
 * Delete again the events kept after a deletion of their schedule refused by Discord, for
 * instance when the bot lacked a permission. The ones that are over are forgotten.
 */
async function retryOrphanDeletions(client: EClient, guildId: string) {
	const data = client.settings.get(guildId);
	const guild = client.guilds.cache.get(guildId);
	if (!data?.events || !guild) return;
	const now = DateTime.now();
	const done: EventKey[] = [];
	for (const [key, ev] of Object.entries(data.events) as [EventKey, EventRow][]) {
		if (data.schedules?.[ev.scheduleId]) continue;
		const end = DateTime.fromISO(ev.start.iso, { zone: ev.start.zone }).plus({
			milliseconds: ev.lenMs,
		});
		if (
			end <= now ||
			!ev.discordEventId ||
			(await deleteDiscordEvent(guild, ev.discordEventId))
		)
			done.push(key);
	}
	if (done.length)
		updateGuild(client, guildId, (g) => {
			for (const key of done) delete g.events[key];
		});
}

/**
 * Create the events of a schedule, after its wizard.
 * On failure a new schedule is removed if none of its events was created; otherwise it is
 * kept, and the next checks create the missing events.
 * @param createdAt `createdAt` of the schedule created by this wizard, which can be removed;
 * undefined for an edited schedule or one found again by a replay, which are always kept
 */
export function createEvent(
	guildId: string,
	scheduleId: string,
	client: EClient,
	interaction: Djs.RepliableInteraction,
	ul: TFunction,
	createdAt?: number
) {
	setTimeout(async () => {
		try {
			console.info(`[${guildId}] Boot buffer (post-wizard)...`);
			await ensureBufferForGuild(client, guildId);
		} catch (err) {
			console.error(`[${guildId}] ensureBufferForGuild post-wizard failed:`, err);
			// Only when this schedule failed, not another one of the guild
			const cause = err instanceof BufferError ? err.failed.get(scheduleId) : err;
			if (cause === undefined) return;
			if (createdAt !== undefined)
				updateGuild(client, guildId, (data) => {
					const s = data.schedules[scheduleId];
					const hasEvents = Object.values(data.events ?? {}).some(
						(ev) => ev.scheduleId === scheduleId
					);
					if (s?.createdAt === createdAt && !hasEvents) delete data.schedules[scheduleId];
				});
			await replyError(
				interaction,
				ul("modals.scheduleEvent.completedError", {
					e: cause instanceof Error ? cause.message : String(cause),
				})
			).catch(console.error);
		}
	}, 2000);
}
