import { getModelMeta } from "@workspace/config/models";
import { PROJECTION_DAYS_PER_MONTH, projectMonthlyTargetCostUsd } from "@workspace/lib/usage";

/** One group of usage_events: a UTC day, brand, platform, and outcome. */
export type UsageRow = {
	day: string;
	brandId: string;
	model: string | null;
	failed: boolean;
	runs: number;
	costUsd: number;
	/** Runs whose provider has no price estimate, so they add nothing to `costUsd`. */
	unpricedRuns: number;
};

export type SpendTotals = {
	costUsd: number;
	runs: number;
	failedRuns: number;
	failedCostUsd: number;
	unpricedRuns: number;
};

export type SpendDay = { date: string; costUsd: number; failedCostUsd: number; runs: number; failedRuns: number };

export type SpendBreakdownRow = { key: string; label: string; month: SpendTotals; last30Days: SpendTotals };

export type UsageSummary = {
	today: string;
	monthStart: string;
	month: SpendTotals;
	last30Days: SpendTotals;
	daily: SpendDay[];
	byPlatform: SpendBreakdownRow[];
	byBrand: SpendBreakdownRow[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 30;

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** Days are UTC, like the providers' own daily and monthly figures. */
export function usageWindow(now: Date) {
	const today = isoDay(now);
	const monthStart = `${today.slice(0, 7)}-01`;
	const last30Start = isoDay(new Date(Date.parse(`${today}T00:00:00Z`) - (WINDOW_DAYS - 1) * DAY_MS));
	return { today, monthStart, last30Start, queryStart: monthStart < last30Start ? monthStart : last30Start };
}

const emptyTotals = (): SpendTotals => ({ costUsd: 0, runs: 0, failedRuns: 0, failedCostUsd: 0, unpricedRuns: 0 });

function add(totals: SpendTotals, row: UsageRow) {
	totals.costUsd += row.costUsd;
	totals.runs += row.runs;
	totals.unpricedRuns += row.unpricedRuns;
	if (row.failed) {
		totals.failedRuns += row.runs;
		totals.failedCostUsd += row.costUsd;
	}
}

function breakdown(
	rows: UsageRow[],
	window: ReturnType<typeof usageWindow>,
	keyOf: (row: UsageRow) => string,
	labelOf: (key: string) => string,
): SpendBreakdownRow[] {
	const groups = new Map<string, SpendBreakdownRow>();
	for (const row of rows) {
		const key = keyOf(row);
		let group = groups.get(key);
		if (!group) {
			group = { key, label: labelOf(key), month: emptyTotals(), last30Days: emptyTotals() };
			groups.set(key, group);
		}
		if (row.day >= window.monthStart) add(group.month, row);
		if (row.day >= window.last30Start) add(group.last30Days, row);
	}
	return [...groups.values()].sort(
		(a, b) => b.last30Days.costUsd - a.last30Days.costUsd || b.month.costUsd - a.month.costUsd,
	);
}

const UNKNOWN_PLATFORM = "unknown";

export function summarizeUsage(rows: UsageRow[], now: Date, brandNames: ReadonlyMap<string, string>): UsageSummary {
	const window = usageWindow(now);
	const inWindow = rows.filter((row) => row.day >= window.queryStart && row.day <= window.today);

	const month = emptyTotals();
	const last30Days = emptyTotals();
	const days = new Map<string, SpendDay>();
	for (let offset = WINDOW_DAYS - 1; offset >= 0; offset--) {
		const date = isoDay(new Date(Date.parse(`${window.today}T00:00:00Z`) - offset * DAY_MS));
		days.set(date, { date, costUsd: 0, failedCostUsd: 0, runs: 0, failedRuns: 0 });
	}

	for (const row of inWindow) {
		if (row.day >= window.monthStart) add(month, row);
		if (row.day < window.last30Start) continue;
		add(last30Days, row);
		const day = days.get(row.day);
		if (day) {
			day.costUsd += row.costUsd;
			day.runs += row.runs;
			if (row.failed) {
				day.failedCostUsd += row.costUsd;
				day.failedRuns += row.runs;
			}
		}
	}

	return {
		today: window.today,
		monthStart: window.monthStart,
		month,
		last30Days,
		daily: [...days.values()],
		byPlatform: breakdown(
			inWindow,
			window,
			(row) => row.model ?? UNKNOWN_PLATFORM,
			(key) => (key === UNKNOWN_PLATFORM ? "Unknown" : getModelMeta(key).label),
		),
		byBrand: breakdown(
			inWindow,
			window,
			(row) => row.brandId,
			(key) => brandNames.get(key) ?? "Deleted Brand",
		),
	};
}

export type BrandProjectionInput = {
	brandId: string;
	name: string;
	/** Null follows every configured platform, as `brands.enabled_models` does. */
	enabledModels: string[] | null;
	options: { model: string; costPerRunUsd: number | null }[];
	costBasis: { enabledPrompts: number; runsPerDay: number; replication: number };
};

export type SpendProjection = {
	monthlyUsd: number;
	/** What the rest of the month adds at the projected pace, on top of what it has cost so far. */
	monthEndUsd: number;
	/** A tracked platform has no price estimate, so the figures are a floor. */
	hasUnpricedPlatforms: boolean;
	byBrand: { brandId: string; name: string; monthlyUsd: number }[];
};

export function projectSpend(brands: BrandProjectionInput[], monthToDateUsd: number, now: Date): SpendProjection {
	let hasUnpricedPlatforms = false;
	const byBrand = brands.map((brand) => {
		const tracked = brand.options.filter((option) => brand.enabledModels?.includes(option.model) ?? true);
		const monthlyUsd = tracked.reduce((total, option) => {
			const projected = projectMonthlyTargetCostUsd({ costPerRunUsd: option.costPerRunUsd, ...brand.costBasis });
			if (projected === null) hasUnpricedPlatforms = true;
			return total + (projected ?? 0);
		}, 0);
		return { brandId: brand.brandId, name: brand.name, monthlyUsd };
	});
	const monthlyUsd = byBrand.reduce((total, brand) => total + brand.monthlyUsd, 0);

	const year = now.getUTCFullYear();
	const monthIndex = now.getUTCMonth();
	const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
	const daysLeft = daysInMonth - now.getUTCDate();

	return {
		monthlyUsd,
		monthEndUsd: monthToDateUsd + (monthlyUsd / PROJECTION_DAYS_PER_MONTH) * daysLeft,
		hasUnpricedPlatforms,
		byBrand: byBrand.sort((a, b) => b.monthlyUsd - a.monthlyUsd),
	};
}

export type SpendState = { usage: UsageSummary; projection: SpendProjection };

/**
 * One brand's share: its own usage, and a projection priced exactly like the
 * estimate on its LLMs page, which counts the brand whether or not it is paused.
 */
export function summarizeBrandSpend(rows: UsageRow[], brand: BrandProjectionInput, now: Date): SpendState {
	const usage = summarizeUsage(
		rows.filter((row) => row.brandId === brand.brandId),
		now,
		new Map([[brand.brandId, brand.name]]),
	);
	return { usage, projection: projectSpend([brand], usage.month.costUsd, now) };
}

export type BalanceFigure = { label: string; valueUsd: number | null };

export type ProviderBalance =
	| { id: string; name: string; status: "ok"; headline: BalanceFigure; figures: BalanceFigure[]; note?: string }
	| { id: string; name: string; status: "unavailable"; reason: "not-configured" | "error" };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const BALANCE_TIMEOUT_MS = 5000;

async function getJson(fetchImpl: FetchLike, url: string, headers: Record<string, string>, timeoutMs: number) {
	const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return (await response.json()) as unknown;
}

const numberOrNull = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

type DataforseoUserData = {
	tasks?: {
		status_code?: number;
		result?: {
			money?: { total?: unknown; balance?: unknown; statistics?: { day?: { total?: unknown } } };
		}[];
	}[];
};

async function dataforseoBalance(
	credentials: { login: string; password: string },
	fetchImpl: FetchLike,
	timeoutMs: number,
): Promise<ProviderBalance> {
	const token = btoa(`${credentials.login}:${credentials.password}`);
	const body = (await getJson(
		fetchImpl,
		"https://api.dataforseo.com/v3/appendix/user_data",
		{ Authorization: `Basic ${token}` },
		timeoutMs,
	)) as DataforseoUserData;
	const task = body.tasks?.[0];
	const money = task?.result?.[0]?.money;
	const balance = numberOrNull(money?.balance);
	if (task?.status_code !== 20000 || balance === null) throw new Error(`DataForSEO status ${task?.status_code}`);

	return {
		id: "dataforseo",
		name: "DataForSEO",
		status: "ok",
		headline: { label: "Balance", valueUsd: balance },
		figures: [
			{ label: "Spent Today", valueUsd: numberOrNull(money?.statistics?.day?.total) },
			{ label: "Total Deposited", valueUsd: numberOrNull(money?.total) },
		],
	};
}

type OpenrouterKey = {
	data?: {
		usage?: unknown;
		usage_daily?: unknown;
		usage_monthly?: unknown;
		limit?: unknown;
		limit_remaining?: unknown;
	};
};

async function openrouterBalance(apiKey: string, fetchImpl: FetchLike, timeoutMs: number): Promise<ProviderBalance> {
	const body = (await getJson(
		fetchImpl,
		"https://openrouter.ai/api/v1/key",
		{ Authorization: `Bearer ${apiKey}` },
		timeoutMs,
	)) as OpenrouterKey;
	const usage = numberOrNull(body.data?.usage);
	if (usage === null) throw new Error("OpenRouter returned no usage");
	const limit = numberOrNull(body.data?.limit);

	return {
		id: "openrouter",
		name: "OpenRouter",
		status: "ok",
		headline:
			limit === null
				? { label: "Used This Month", valueUsd: numberOrNull(body.data?.usage_monthly) }
				: { label: "Limit Remaining", valueUsd: numberOrNull(body.data?.limit_remaining) },
		figures: [
			{ label: "Today", valueUsd: numberOrNull(body.data?.usage_daily) },
			...(limit === null ? [] : [{ label: "This Month", valueUsd: numberOrNull(body.data?.usage_monthly) }]),
			{ label: "All Time", valueUsd: usage },
			...(limit === null ? [] : [{ label: "Key Limit", valueUsd: limit }]),
		],
		note: `${limit === null ? "This key has no spending limit. " : ""}Usage covers everything billed to the key, Jev included when it judges through OpenRouter.`,
	};
}

export type BalanceCredentials = {
	dataforseo: { login: string; password: string } | null;
	openrouter: string | null;
};

/**
 * A provider is listed when the deployment has its credentials or tracks
 * through it. Each one fails on its own, so a slow or broken provider never
 * takes the others, or the page, with it.
 */
export async function collectProviderBalances(
	credentials: BalanceCredentials,
	providersInUse: ReadonlySet<string>,
	fetchImpl: FetchLike = fetch,
	timeoutMs = BALANCE_TIMEOUT_MS,
): Promise<ProviderBalance[]> {
	const { dataforseo, openrouter } = credentials;
	const providers = [
		{
			id: "dataforseo",
			name: "DataForSEO",
			load: dataforseo ? () => dataforseoBalance(dataforseo, fetchImpl, timeoutMs) : null,
		},
		{
			id: "openrouter",
			name: "OpenRouter",
			load: openrouter ? () => openrouterBalance(openrouter, fetchImpl, timeoutMs) : null,
		},
	];

	return Promise.all(
		providers
			.filter((provider) => provider.load || providersInUse.has(provider.id))
			.map(async ({ id, name, load }): Promise<ProviderBalance> => {
				if (!load) return { id, name, status: "unavailable", reason: "not-configured" };
				try {
					return await load();
				} catch (error) {
					console.warn(`Could not load the ${name} balance:`, error instanceof Error ? error.message : error);
					return { id, name, status: "unavailable", reason: "error" };
				}
			}),
	);
}
