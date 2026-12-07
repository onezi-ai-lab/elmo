import { describe, expect, it, vi } from "vitest";
import { projectSelectionCostUsd } from "@/components/platform-picker";
import {
	type BrandProjectionInput,
	collectProviderBalances,
	projectSpend,
	summarizeBrandSpend,
	summarizeUsage,
	type UsageRow,
} from "../spend-core";

const NOW = new Date("2026-08-20T15:00:00Z");
const BRANDS = new Map([
	["brand-a", "Acme"],
	["brand-b", "Globex"],
]);

function row(overrides: Partial<UsageRow> & Pick<UsageRow, "day">): UsageRow {
	return { brandId: "brand-a", model: "chatgpt", failed: false, runs: 1, costUsd: 0.01, unpricedRuns: 0, ...overrides };
}

describe("summarizeUsage", () => {
	it("splits this month from the last 30 days on UTC calendar days", () => {
		const summary = summarizeUsage(
			[
				row({ day: "2026-08-20", runs: 2, costUsd: 0.02 }),
				row({ day: "2026-08-01", runs: 1, costUsd: 0.01 }),
				row({ day: "2026-07-31", runs: 3, costUsd: 0.03 }),
				row({ day: "2026-07-22", runs: 4, costUsd: 0.04 }),
				// Outside both windows.
				row({ day: "2026-07-21", runs: 50, costUsd: 0.5 }),
			],
			NOW,
			BRANDS,
		);

		expect(summary.monthStart).toBe("2026-08-01");
		expect(summary.month).toMatchObject({ runs: 3 });
		expect(summary.month.costUsd).toBeCloseTo(0.03, 6);
		expect(summary.last30Days).toMatchObject({ runs: 10 });
		expect(summary.last30Days.costUsd).toBeCloseTo(0.1, 6);
	});

	it("covers the month even when it started more than 30 days ago", () => {
		const endOfLongMonth = new Date("2026-07-31T23:00:00Z");
		const summary = summarizeUsage([row({ day: "2026-07-01", costUsd: 0.05 })], endOfLongMonth, BRANDS);

		expect(summary.month.costUsd).toBeCloseTo(0.05, 6);
		expect(summary.last30Days.costUsd).toBe(0);
	});

	it("gives the chart every one of the last 30 days, ending today, with empty days at zero", () => {
		const summary = summarizeUsage([row({ day: "2026-08-10", costUsd: 0.02, runs: 2 })], NOW, BRANDS);

		expect(summary.daily).toHaveLength(30);
		expect(summary.daily[0]?.date).toBe("2026-07-22");
		expect(summary.daily.at(-1)?.date).toBe("2026-08-20");
		expect(summary.daily.find((day) => day.date === "2026-08-10")).toMatchObject({ runs: 2 });
		expect(summary.daily.find((day) => day.date === "2026-08-11")).toMatchObject({ runs: 0, costUsd: 0 });
	});

	it("counts failed runs and what they cost apart from the rest, without leaving them out of the total", () => {
		const summary = summarizeUsage(
			[
				row({ day: "2026-08-19", runs: 8, costUsd: 0.08 }),
				row({ day: "2026-08-19", runs: 2, costUsd: 0.02, failed: true }),
			],
			NOW,
			BRANDS,
		);

		expect(summary.last30Days).toMatchObject({ runs: 10, failedRuns: 2 });
		expect(summary.last30Days.costUsd).toBeCloseTo(0.1, 6);
		expect(summary.last30Days.failedCostUsd).toBeCloseTo(0.02, 6);
		expect(summary.daily.find((day) => day.date === "2026-08-19")?.failedCostUsd).toBeCloseTo(0.02, 6);
	});

	it("breaks spend down by platform and by brand, most expensive first", () => {
		const summary = summarizeUsage(
			[
				row({ day: "2026-08-19", model: "chatgpt", brandId: "brand-a", costUsd: 0.01 }),
				row({ day: "2026-08-19", model: "google-ai-mode", brandId: "brand-b", costUsd: 0.04 }),
				row({ day: "2026-08-18", model: "google-ai-mode", brandId: "brand-a", costUsd: 0.02 }),
				row({ day: "2026-08-18", model: null, brandId: "brand-gone", costUsd: 0.001 }),
			],
			NOW,
			BRANDS,
		);

		expect(summary.byPlatform.map((platform) => [platform.label, platform.last30Days.runs])).toEqual([
			["Google AI Mode", 2],
			["ChatGPT", 1],
			["Unknown", 1],
		]);
		expect(summary.byBrand.map((brand) => brand.label)).toEqual(["Globex", "Acme", "Deleted Brand"]);
		expect(summary.byBrand[1]?.month.costUsd).toBeCloseTo(0.03, 6);
	});

	it("keeps runs with no price estimate countable", () => {
		const summary = summarizeUsage([row({ day: "2026-08-19", runs: 3, costUsd: 0, unpricedRuns: 3 })], NOW, BRANDS);
		expect(summary.last30Days).toMatchObject({ runs: 3, unpricedRuns: 3, costUsd: 0 });
	});
});

describe("projectSpend", () => {
	const options = [
		{ model: "chatgpt", costPerRunUsd: 0.01 },
		{ model: "gemini", costPerRunUsd: 0.005 },
		{ model: "new-surface", costPerRunUsd: null },
	];
	const costBasis = { enabledPrompts: 10, runsPerDay: 1, replication: 1 };

	it("prices each brand's tracked platforms for a month and adds the rest of this month to what it has cost", () => {
		const projection = projectSpend(
			[{ brandId: "brand-a", name: "Acme", enabledModels: ["chatgpt", "gemini"], options, costBasis }],
			1,
			NOW,
		);

		// 10 prompts x 30 days at 1.5 cents across both platforms.
		expect(projection.monthlyUsd).toBeCloseTo(4.5, 6);
		// August 20th leaves 11 days at 4.5 / 30 a day.
		expect(projection.monthEndUsd).toBeCloseTo(1 + 0.15 * 11, 6);
		expect(projection.hasUnpricedPlatforms).toBe(false);
	});

	it("follows every configured platform when a brand has no picks, and flags the unpriced one", () => {
		const projection = projectSpend(
			[{ brandId: "brand-a", name: "Acme", enabledModels: null, options, costBasis }],
			0,
			NOW,
		);
		expect(projection.monthlyUsd).toBeCloseTo(4.5, 6);
		expect(projection.hasUnpricedPlatforms).toBe(true);
	});
});

describe("summarizeBrandSpend", () => {
	const costBasis = { enabledPrompts: 12, runsPerDay: 2, replication: 1 };
	const acme: BrandProjectionInput = {
		brandId: "brand-a",
		name: "Acme",
		enabledModels: ["chatgpt", "gemini"],
		options: [
			{ model: "chatgpt", costPerRunUsd: 0.01 },
			{ model: "gemini", costPerRunUsd: 0.005 },
			{ model: "perplexity", costPerRunUsd: 0.02 },
		],
		costBasis,
	};
	const rows = [
		row({ day: "2026-08-19", brandId: "brand-a", model: "chatgpt", runs: 4, costUsd: 0.04 }),
		row({ day: "2026-08-19", brandId: "brand-a", model: "gemini", runs: 2, costUsd: 0.01, failed: true }),
		row({ day: "2026-07-25", brandId: "brand-a", model: "gemini", runs: 6, costUsd: 0.03 }),
		row({ day: "2026-08-19", brandId: "brand-b", model: "chatgpt", runs: 50, costUsd: 0.5 }),
		row({ day: "2026-08-02", brandId: "brand-b", model: "perplexity", runs: 10, costUsd: 0.2, failed: true }),
	];

	it("counts only the brand's own runs in every total, the chart, and the platform breakdown", () => {
		const { usage } = summarizeBrandSpend(rows, acme, NOW);

		expect(usage.month).toMatchObject({ runs: 6, failedRuns: 2 });
		expect(usage.month.costUsd).toBeCloseTo(0.05, 6);
		expect(usage.last30Days).toMatchObject({ runs: 12, failedRuns: 2 });
		expect(usage.last30Days.costUsd).toBeCloseTo(0.08, 6);
		expect(usage.daily.find((day) => day.date === "2026-08-19")).toMatchObject({ runs: 6, failedRuns: 2 });
		expect(usage.daily.find((day) => day.date === "2026-08-02")).toMatchObject({ runs: 0, costUsd: 0 });
		expect(usage.byPlatform.map((platform) => platform.key)).toEqual(["chatgpt", "gemini"]);
		expect(usage.byBrand.map((brand) => brand.label)).toEqual(["Acme"]);
	});

	it("projects a full month at the same figure the brand's LLMs page shows", () => {
		const { projection } = summarizeBrandSpend(rows, acme, NOW);
		const llmsPageEstimate = projectSelectionCostUsd(
			acme.options.map((option) => ({ ...option, webSearch: false, access: "api" as const })),
			new Set(acme.enabledModels),
			costBasis,
		);

		// 12 prompts twice a day for 30 days at 1.5 cents across the two picked platforms.
		expect(projection.monthlyUsd).toBeCloseTo(10.8, 6);
		expect(projection.monthlyUsd).toBeCloseTo(llmsPageEstimate, 6);
		expect(projection.byBrand).toEqual([{ brandId: "brand-a", name: "Acme", monthlyUsd: projection.monthlyUsd }]);
	});

	it("finishes the month from the brand's own spend so far, not the organization's", () => {
		const { usage, projection } = summarizeBrandSpend(rows, acme, NOW);

		// August 20th leaves 11 days at 10.8 / 30 a day.
		expect(projection.monthEndUsd).toBeCloseTo(usage.month.costUsd + 0.36 * 11, 6);
		expect(projection.monthEndUsd).toBeCloseTo(0.05 + 3.96, 6);
	});
});

describe("collectProviderBalances", () => {
	const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
	const DATAFORSEO_OK = {
		tasks: [
			{
				status_code: 20000,
				result: [{ money: { total: 50, balance: 41.37, statistics: { day: { value: "2026-08-20", total: 0.62 } } } }],
			},
		],
	};

	it("reads the DataForSEO balance and the OpenRouter key's usage", async () => {
		const fetchImpl = vi.fn(async (url: string) =>
			url.includes("dataforseo")
				? json(DATAFORSEO_OK)
				: json({ data: { usage: 7.6, usage_daily: 0.18, usage_monthly: 2.6, limit: 20, limit_remaining: 12.4 } }),
		);

		const balances = await collectProviderBalances(
			{ dataforseo: { login: "user", password: "secret" }, openrouter: "sk-or-test" },
			new Set(),
			fetchImpl,
		);

		expect(balances).toEqual([
			expect.objectContaining({
				id: "dataforseo",
				status: "ok",
				headline: { label: "Balance", valueUsd: 41.37 },
				figures: expect.arrayContaining([{ label: "Spent Today", valueUsd: 0.62 }]),
			}),
			expect.objectContaining({
				id: "openrouter",
				status: "ok",
				headline: { label: "Limit Remaining", valueUsd: 12.4 },
			}),
		]);
	});

	it("marks only the failing provider unavailable, whether it errors or never answers", async () => {
		const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
			if (url.includes("dataforseo")) return json(DATAFORSEO_OK);
			return new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
			});
		});
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

		const balances = await collectProviderBalances(
			{ dataforseo: { login: "user", password: "secret" }, openrouter: "sk-or-test" },
			new Set(),
			fetchImpl,
			20,
		);

		expect(balances.map((balance) => [balance.id, balance.status])).toEqual([
			["dataforseo", "ok"],
			["openrouter", "unavailable"],
		]);
		warn.mockRestore();
	});

	it("treats an error status from the provider as unavailable rather than a zero balance", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const balances = await collectProviderBalances(
			{ dataforseo: { login: "user", password: "wrong" }, openrouter: null },
			new Set(),
			async () => json({ tasks: [{ status_code: 40100, result: null }] }),
		);
		expect(balances).toEqual([{ id: "dataforseo", name: "DataForSEO", status: "unavailable", reason: "error" }]);
		warn.mockRestore();
	});

	it("lists a provider tracking uses but has no key as unavailable, and leaves out unused ones", async () => {
		const fetchImpl = vi.fn();
		const balances = await collectProviderBalances(
			{ dataforseo: null, openrouter: null },
			new Set(["dataforseo", "olostep"]),
			fetchImpl,
		);

		expect(balances).toEqual([
			{ id: "dataforseo", name: "DataForSEO", status: "unavailable", reason: "not-configured" },
		]);
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it("never sends credentials anywhere but the provider they belong to", async () => {
		const fetchImpl = vi.fn(async (url: string) =>
			json(url.includes("dataforseo") ? DATAFORSEO_OK : { data: { usage: 1 } }),
		);
		await collectProviderBalances(
			{ dataforseo: { login: "user", password: "secret" }, openrouter: "sk-or-test" },
			new Set(),
			fetchImpl,
		);

		const calls = fetchImpl.mock.calls as unknown as [string, RequestInit][];
		const headerFor = (host: string) =>
			(calls.find(([url]) => url.includes(host))?.[1].headers as Record<string, string> | undefined)?.Authorization;
		expect(headerFor("api.dataforseo.com")).toBe(`Basic ${btoa("user:secret")}`);
		expect(headerFor("openrouter.ai")).toBe("Bearer sk-or-test");
	});
});
