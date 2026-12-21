import { describe, expect, it, vi } from "vitest";

vi.mock("enmap", () => ({ default: class {} }));

const { replaceCity } = await import("../src/buffer/templates");

describe("replaceCity", () => {
	it("ignores the case of the city typed by the user", () => {
		expect(replaceCity("Sunny in London today", "london", "Gotham")).toBe(
			"Sunny in Gotham today"
		);
	});

	it("inserts the new name literally", () => {
		expect(replaceCity("Rain in Paris", "Paris", "$& $$")).toBe("Rain in $& $$");
	});

	it("treats the city as plain text", () => {
		expect(replaceCity("Snow in St. Louis, not in StX Louis", "St. Louis", "Here")).toBe(
			"Snow in Here, not in StX Louis"
		);
	});

	it("leaves the text unchanged without a city", () => {
		expect(replaceCity("Sunny", " ", "Gotham")).toBe("Sunny");
	});
});
