/**
 * Self-hosted only: the operator is the one paying the providers. In
 * whitelabel the person looking is the agency's customer, and demo is public,
 * so neither may see the deployment's vendors or what they cost.
 */
import { createServerFn } from "@tanstack/react-start";
import { parseScrapeTargets } from "@workspace/config/scrape-targets";
import { getDeployment } from "@workspace/deployment";
import { db } from "@workspace/lib/db/db";
import { brands, usageEvents } from "@workspace/lib/db/schema";
import { getCredential, storedCredentialsLoaded } from "@workspace/lib/secrets";
import { and, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { requireAuthSession, requireBrandSession, requireOrgAccess } from "@/lib/auth/helpers";
import { optionsByModel, selfHostedCostBasis } from "@/server/platform-picks-core";
import {
	type BrandProjectionInput,
	collectProviderBalances,
	type ProviderBalance,
	projectSpend,
	type SpendState,
	summarizeBrandSpend,
	summarizeUsage,
	usageWindow,
} from "@/server/spend-core";

export type { SpendState };

function requireSelfHosted() {
	if (getDeployment().mode !== "local") {
		throw new Error("Spend is only available on self-hosted deployments.");
	}
}

async function requireSelfHostedOrg(organizationId: string) {
	const session = await requireAuthSession();
	await requireOrgAccess(session.user.id, organizationId);
	requireSelfHosted();
}

async function usageRows(organizationId: string, since: string, brandId?: string) {
	const day = sql<string>`to_char(${usageEvents.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
	const failed = sql<boolean>`${usageEvents.eventType} = 'prompt_run_failed'`;
	const rows = await db
		.select({
			day,
			brandId: usageEvents.brandId,
			model: usageEvents.model,
			failed,
			runs: sql<number>`coalesce(sum(${usageEvents.units}), 0)::int`,
			costUsd: sql<string>`coalesce(sum(${usageEvents.estimatedCostUsd}), 0)`,
			unpricedRuns: sql<number>`(count(*) filter (where ${usageEvents.estimatedCostUsd} is null))::int`,
		})
		.from(usageEvents)
		.where(
			and(
				eq(usageEvents.organizationId, organizationId),
				brandId ? eq(usageEvents.brandId, brandId) : undefined,
				gte(usageEvents.createdAt, new Date(`${since}T00:00:00Z`)),
			),
		)
		.groupBy(day, usageEvents.brandId, usageEvents.model, failed);
	return rows.map((row) => ({ ...row, costUsd: Number(row.costUsd) }));
}

function selectBrands() {
	return db
		.select({
			id: brands.id,
			organizationId: brands.organizationId,
			name: brands.name,
			enabled: brands.enabled,
			enabledModels: brands.enabledModels,
			delayOverrideHours: brands.delayOverrideHours,
		})
		.from(brands);
}

function trackedOptions() {
	return optionsByModel(parseScrapeTargets(process.env.SCRAPE_TARGETS), {
		forOperator: true,
		excludePremium: false,
	}).map((option) => ({ model: option.model, costPerRunUsd: option.costPerRunUsd }));
}

async function projectionInput(
	brand: { id: string; name: string; enabledModels: string[] | null; delayOverrideHours: number | null },
	options: BrandProjectionInput["options"],
): Promise<BrandProjectionInput | null> {
	const costBasis = await selfHostedCostBasis(brand);
	if (!costBasis) return null;
	return { brandId: brand.id, name: brand.name, enabledModels: brand.enabledModels, options, costBasis };
}

export const getSpendStateFn = createServerFn({ method: "GET" })
	.validator(z.object({ organizationId: z.string() }))
	.handler(async ({ data }): Promise<SpendState> => {
		await requireSelfHostedOrg(data.organizationId);

		const now = new Date();
		const [rows, orgBrands] = await Promise.all([
			usageRows(data.organizationId, usageWindow(now).queryStart),
			selectBrands().where(eq(brands.organizationId, data.organizationId)),
		]);

		const usage = summarizeUsage(rows, now, new Map(orgBrands.map((brand) => [brand.id, brand.name])));

		const options = trackedOptions();
		const projectionInputs = await Promise.all(
			orgBrands.filter((brand) => brand.enabled).map((brand) => projectionInput(brand, options)),
		);
		const projection = projectSpend(
			projectionInputs.filter((input) => input !== null),
			usage.month.costUsd,
			now,
		);

		return { usage, projection };
	});

export const getBrandSpendStateFn = createServerFn({ method: "GET" })
	.validator(z.object({ brandId: z.string() }))
	.handler(async ({ data }): Promise<SpendState> => {
		await requireBrandSession(data.brandId);
		requireSelfHosted();

		const [brand] = await selectBrands().where(eq(brands.id, data.brandId));
		if (!brand) throw new Error("Brand not found");

		const now = new Date();
		const [rows, input] = await Promise.all([
			usageRows(brand.organizationId, usageWindow(now).queryStart, brand.id),
			projectionInput(brand, trackedOptions()),
		]);
		if (!input) throw new Error("Spend is only available on self-hosted deployments.");

		return summarizeBrandSpend(rows, input, now);
	});

export const getProviderBalancesFn = createServerFn({ method: "GET" })
	.validator(z.object({ organizationId: z.string() }))
	.handler(async ({ data }): Promise<ProviderBalance[]> => {
		await requireSelfHostedOrg(data.organizationId);
		await storedCredentialsLoaded();

		const login = getCredential("DATAFORSEO_LOGIN");
		const password = getCredential("DATAFORSEO_PASSWORD");
		let providersInUse = new Set<string>();
		try {
			providersInUse = new Set(parseScrapeTargets(process.env.SCRAPE_TARGETS).map((target) => target.provider));
		} catch {
			// A malformed SCRAPE_TARGETS is reported by env validation, not here.
		}

		return collectProviderBalances(
			{
				dataforseo: login && password ? { login, password } : null,
				openrouter: getCredential("OPENROUTER_API_KEY") || null,
			},
			providersInUse,
		);
	});
