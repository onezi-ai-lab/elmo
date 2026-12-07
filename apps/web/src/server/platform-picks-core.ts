/**
 * Server-only: client routes import platform-picks.ts for its server functions,
 * and a plain export there would carry the database driver into the browser.
 */
import { getDeployment } from "@workspace/deployment";
import { getDefaultDelayHours, getRunsPerPrompt } from "@workspace/lib/constants";
import { db } from "@workspace/lib/db/db";
import { prompts } from "@workspace/lib/db/schema";
import type { ModelConfig } from "@workspace/lib/providers";
import { describeProvider, isGroundedApiTarget, resolveProviderAccess } from "@workspace/lib/providers";
import { estimateRunCostUsd } from "@workspace/lib/usage";
import { and, count, eq } from "drizzle-orm";
import type { ModelPickerState, PlatformOption } from "@/server/platform-picks";

/** `forOperator` gates everything a customer shouldn't see: the deployment's vendors and their cost. */
function toOption(config: ModelConfig, forOperator: boolean): PlatformOption {
	const shared = {
		model: config.model,
		webSearch: config.webSearch,
		access: resolveProviderAccess(config),
	};
	if (!forOperator) return { ...shared, costPerRunUsd: null };
	return {
		...shared,
		providerName: describeProvider(config.provider).name,
		version: config.version,
		costPerRunUsd: estimateRunCostUsd(config.provider, config.webSearch),
	};
}

/**
 * One option per model: picks are stored by model name, so two targets for the
 * same model could only ever be ticked together. In cloud a grounded call comes
 * from the premium pool, not a pick, hence `excludePremium`.
 */
export function optionsByModel(
	configs: ModelConfig[],
	{ forOperator, excludePremium }: { forOperator: boolean; excludePremium: boolean },
): PlatformOption[] {
	const seen = new Set<string>();
	const options: PlatformOption[] = [];
	for (const config of configs) {
		if (excludePremium && isGroundedApiTarget(config)) continue;
		if (seen.has(config.model)) continue;
		seen.add(config.model);
		options.push(toOption(config, forOperator));
	}
	return options;
}

/** Not whitelabel: the agency pays the bills, but the person looking is their customer. */
export async function selfHostedCostBasis(brand: {
	id: string;
	delayOverrideHours: number | null;
}): Promise<ModelPickerState["costBasis"]> {
	if (getDeployment().mode !== "local") return null;

	const [row] = await db
		.select({ value: count() })
		.from(prompts)
		.where(and(eq(prompts.brandId, brand.id), eq(prompts.enabled, true)));

	const delayHours = brand.delayOverrideHours ?? getDefaultDelayHours();
	return {
		enabledPrompts: row?.value ?? 0,
		runsPerDay: 24 / Math.max(1, delayHours),
		replication: getRunsPerPrompt(),
	};
}
