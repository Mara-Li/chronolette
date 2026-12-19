import * as Djs from "discord.js";
import type { TFunction } from "i18next";
import { DateTime } from "luxon";
import { labelCover, readBanner } from "@/banners";
import type { EClient } from "@/client";
import { replyError } from "@/commands/components";
import type { EventGuildData, Schedule } from "@/interface";
import { eventKey } from "../interfaces/constant";
import { blockStartAt, labelAt, ongoingBlock, processTemplate } from "./utils";

const FUTURE_MIN_BLOCKS = 2; // number of future events we always want visible

export async function ensureBufferForGuild(client: EClient, guildId: string) {
	const g = client.settings.get(guildId);
	if (!g || !g.schedules) return;

	const FutureMinBlocks = g.settings?.futurMinBlock ?? FUTURE_MIN_BLOCKS;

	for (const [scheduleId, s] of Object.entries(g.schedules)) {
		if (!s.active) continue;

		const zone = s.start.zone;
		const now = DateTime.now().setZone(zone);

		// 1️⃣ compute once how many future events already exist
		let futureCount = Object.values(g.events ?? {}).filter((ev) => {
			if (ev.scheduleId !== scheduleId) return false;
			if (ev.status !== "created") return false;
			const evStart = DateTime.fromISO(ev.start.iso, { zone: ev.start.zone });
			return evStart > now;
		}).length;

		let k = s.nextBlockIndex;
		let changed = false;

		// the block already started is only created when asked, and only once
		if (s.createOngoing) {
			const guild = client.guilds.cache.get(guildId);
			if (!guild) continue;
			const ongoing = ongoingBlock(s);
			if (ongoing && !g.events[eventKey(scheduleId, ongoing.start.toISO()!)])
				await createBlockEvent(client, guild, g, s, ongoing.index, true);
			delete s.createOngoing;
			// Saved now, so a failure of the next ones can't create it twice
			client.settings.set(guildId, g);
		}

		// 2️⃣ while we haven't reached the quota, attempt to add blocks
		while (futureCount < FutureMinBlocks) {
			const start = blockStartAt(s, k); // theoretical start of block k

			// if this block is already past or ongoing → count it as "consumed"
			if (start <= now) {
				k++;
				continue;
			}

			const startIso = start.toISO()!;
			const key = eventKey(scheduleId, startIso);

			// if it's already in g.events (even if from a previous run), do not recreate it
			if (g.events[key]) {
				// it already exists => so it's a valid future block => consider it part of visible future
				futureCount++;
				k++;
				continue;
			}

			// otherwise, create it now
			const guild = client.guilds.cache.get(guildId);
			if (!guild) break; // no guild available anymore → stop here cleanly
			await createBlockEvent(client, guild, g, s, k);

			changed = true;
			futureCount++; // we just added a future event
			k++; // move to the next block
		}

		// 3️⃣ Update the schedule pointer if needed
		if (k !== s.nextBlockIndex) {
			s.nextBlockIndex = k;
			changed = true;
		}

		// 4️⃣ Persist into settings only if there was a change
		if (changed) {
			g.schedules[scheduleId] = s;
			client.settings.set(guildId, g);
		}
	}
}

/** Create the event of the block `k` on Discord, and add it to `g` without saving it. */
async function createBlockEvent(
	client: EClient,
	guild: Djs.Guild,
	g: EventGuildData,
	s: Schedule,
	k: number,
	isOngoing = false
) {
	const { scheduleId } = s;
	const start = blockStartAt(s, k);
	const startIso = start.toISO()!;
	const label = labelAt(s, k);
	const rawDescription = s.description?.[label];

	// prepare fields related to the type of discord event
	const entityType = Number(s.locationType) as Djs.GuildScheduledEventEntityType;
	const needsChannel =
		entityType === Djs.GuildScheduledEventEntityType.Voice ||
		entityType === Djs.GuildScheduledEventEntityType.StageInstance;
	const entityMetadata =
		entityType === Djs.GuildScheduledEventEntityType.External
			? { location: s.location }
			: undefined;

	const name = await processTemplate(label, client, guild);
	const description = rawDescription
		? await processTemplate(rawDescription, client, guild)
		: undefined;
	const image = await readBanner(
		guild.id,
		s.banners?.[label],
		labelCover(guild, g, scheduleId, label)
	);
	// Computed last, as the weather and the banner may take some time to load
	const eventStart = isOngoing ? ongoingBlock(s)?.eventStart : start;
	if (!eventStart) return; // it ended in the meantime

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

	// Save to internal DB, with the theoretical start of the block
	g.events[eventKey(scheduleId, startIso)] = {
		scheduleId,
		discordEventId: ev.id,
		label,
		start: { iso: startIso, zone: s.start.zone },
		lenMs: s.lenMs,
		status: "created",
		createdAt: Date.now(),
		locationSnapshot: ev.entityMetadata?.location ?? s.location ?? undefined,
		descriptionSnapshot: ev.description ?? rawDescription ?? undefined,
		locationTypeSnapshot: ev.entityType,
	};
}

/**
 * Create the events of a schedule, after its wizard.
 * On failure a new schedule is removed, but an edited one is kept.
 */
export function createEvent(
	guildId: string,
	scheduleId: string,
	client: EClient,
	interaction: Djs.RepliableInteraction,
	ul: TFunction,
	isNew: boolean
) {
	setTimeout(async () => {
		try {
			console.info(`[${guildId}] Boot buffer (post-wizard)...`);
			await ensureBufferForGuild(client, guildId);
		} catch (err) {
			console.error(`[${guildId}] ensureBufferForGuild post-wizard failed:`, err);
			if (isNew) client.settings.delete(guildId, `schedules.${scheduleId}`);
			await replyError(
				interaction,
				ul("modals.scheduleEvent.completedError", {
					e: err instanceof Error ? err.message : String(err),
				})
			).catch(console.error);
		}
	}, 2000);
}
