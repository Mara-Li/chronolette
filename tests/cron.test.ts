import { afterEach, describe, expect, it, vi } from "vitest";

// No database in the tests
vi.mock("enmap", () => ({ default: class {} }));

const { CountJobs, DateJobs, WeatherJobs } = await import("../src/interfaces/constant");
const { setCount } = await import("../src/cron/count");
const { setDate } = await import("../src/cron/date");
const { setWeather } = await import("../src/cron/weather");

const cron = "0 12 * * *";
const zone = "Asia/Tokyo";
const settings = {
	settings: { zone },
	templates: {
		count: { cron },
		date: { cron, timezone: zone },
		weather: { cron },
	},
};
const client = { settings: { get: () => settings, has: () => true } } as never;
const guild = { id: "1" } as never;

describe("cron jobs", () => {
	afterEach(() => vi.restoreAllMocks());

	it.each([
		["count", setCount, CountJobs],
		["date", setDate, DateJobs],
		["weather", setWeather, WeatherJobs],
	])("starts the job of %s in its time zone, without any warning", (_, set, jobs) => {
		const warnings = (["warn", "log", "error"] as const).map((level) =>
			vi.spyOn(console, level).mockReturnValue(undefined)
		);
		set(guild, client);
		const job = jobs.get("1");
		try {
			expect(job?.isActive).toBe(true);
			expect(job?.nextDate().setZone(zone).toFormat("HH:mm")).toBe("12:00");
			for (const spy of warnings) expect(spy).not.toHaveBeenCalled();
		} finally {
			job?.stop();
			jobs.clear();
		}
	});
});
