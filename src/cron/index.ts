import type * as Djs from "discord.js";
import type { EClient } from "@/client";
import { setCount } from "./count";
import { setDate } from "./date";
import { setWeather } from "./weather";

export function initAll(guild: Djs.Guild, client: EClient): void {
	// Initialize all cron CountJobs here
	setCount(guild, client);
	setDate(guild, client);
	setWeather(guild, client);
}

export { setCount } from "./count";
export { setDate } from "./date";
export { setWeather } from "./weather";
