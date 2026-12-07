import type { Meta, StoryObj } from "@storybook/react";
import { TooltipProvider } from "@workspace/ui/components/tooltip";
import type { ComponentType, ReactNode } from "react";
import { expect, within } from "storybook/test";
import { Route } from "@/routes/_authed/app/org/$org/settings/spend";
import type { SpendState } from "@/server/spend";
import { type ProviderBalance, projectSpend, summarizeUsage, type UsageRow } from "@/server/spend-core";
import { setMockProviderBalances } from "./_mocks/server-spend";
import { setMockLoaderData } from "./_mocks/tanstack-router";

// The route file exports only `Route`; render its component via route options.
const SpendSettingsPage = (Route as unknown as { options: { component: ComponentType } }).options.component;

const NOW = new Date("2026-08-20T15:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const BRANDS = new Map([
	["brand-acme", "Acme Corp"],
	["brand-globex", "Globex"],
]);
const PLATFORMS = [
	{ model: "chatgpt", perRun: 0.005, runs: 40 },
	{ model: "google-ai-mode", perRun: 0.005, runs: 40 },
	{ model: "gemini", perRun: 0.005, runs: 24 },
	{ model: "google-ai-overview", perRun: 0.005, runs: 24 },
];

function dayRows(day: string, offset: number, brandId: string, scale: number): UsageRow[] {
	return PLATFORMS.flatMap((platform) => {
		const count = Math.round(platform.runs * scale);
		const base = { day, brandId, model: platform.model, unpricedRuns: 0 };
		const failures = platform.model === "gemini" && offset % 9 === 2 ? Math.round(count * 0.4) : 0;
		return [
			{ ...base, failed: false, runs: count, costUsd: count * platform.perRun },
			...(failures > 0 ? [{ ...base, failed: true, runs: failures, costUsd: failures * platform.perRun }] : []),
		];
	});
}

/** Placeholder volumes: steady daily runs, a quiet weekend, and a few failure spikes. */
function usageRows(): UsageRow[] {
	const rows: UsageRow[] = [];
	for (let offset = 0; offset < 45; offset++) {
		const day = new Date(NOW.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
		const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
		const scale = weekday === 0 || weekday === 6 ? 0.6 : 1;
		rows.push(...dayRows(day, offset, "brand-acme", scale), ...dayRows(day, offset, "brand-globex", scale * 0.5));
	}
	return rows;
}

function spendState(rows: UsageRow[]): SpendState {
	const usage = summarizeUsage(rows, NOW, BRANDS);
	const options = PLATFORMS.map((platform) => ({ model: platform.model, costPerRunUsd: platform.perRun }));
	const projection = projectSpend(
		[
			{
				brandId: "brand-acme",
				name: "Acme Corp",
				enabledModels: null,
				options,
				costBasis: { enabledPrompts: 40, runsPerDay: 1, replication: 1 },
			},
			{
				brandId: "brand-globex",
				name: "Globex",
				enabledModels: ["chatgpt", "google-ai-mode"],
				options,
				costBasis: { enabledPrompts: 20, runsPerDay: 1, replication: 1 },
			},
		],
		usage.month.costUsd,
		NOW,
	);
	return { usage, projection };
}

const BALANCES: ProviderBalance[] = [
	{
		id: "dataforseo",
		name: "DataForSEO",
		status: "ok",
		headline: { label: "Balance", valueUsd: 41.37 },
		figures: [
			{ label: "Spent Today", valueUsd: 0.62 },
			{ label: "Total Deposited", valueUsd: 50 },
		],
	},
	{
		id: "openrouter",
		name: "OpenRouter",
		status: "ok",
		headline: { label: "Limit Remaining", valueUsd: 12.4 },
		figures: [
			{ label: "Today", valueUsd: 0.18 },
			{ label: "This Month", valueUsd: 2.6 },
			{ label: "All Time", valueUsd: 7.6 },
			{ label: "Key Limit", valueUsd: 20 },
		],
		note: "Usage covers everything billed to the key, Jev included when it judges through OpenRouter.",
	},
];

function Shell({ children }: { children: ReactNode }) {
	return (
		<TooltipProvider>
			<div className="bg-background text-foreground antialiased min-h-svh p-4 md:p-6">{children}</div>
		</TooltipProvider>
	);
}

function renderWith(rows: UsageRow[], balances: ProviderBalance[], options: { pending?: boolean } = {}) {
	setMockLoaderData(spendState(rows));
	setMockProviderBalances(balances, options);
	return <SpendSettingsPage />;
}

const meta = {
	title: "Settings/Spend",
	component: SpendSettingsPage,
	parameters: { layout: "fullscreen" },
	decorators: [
		(Story) => (
			<Shell>
				<Story />
			</Shell>
		),
	],
} satisfies Meta<typeof SpendSettingsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SelfHosted: Story = {
	render: () => renderWith(usageRows(), BALANCES),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("Estimated Spend")).toBeVisible();
		await expect(await canvas.findByText(/Jev's mention judging isn't included/)).toBeVisible();
		await expect(await canvas.findByText("$41.37")).toBeVisible();
		await expect(await canvas.findByText("Google AI Mode")).toBeVisible();
	},
};

/**
 * A provider that errors or has no key shows as unavailable on its own card;
 * the estimate above it and the other provider still render.
 */
export const ProviderUnavailable: Story = {
	render: () =>
		renderWith(usageRows(), [
			BALANCES[0] as ProviderBalance,
			{ id: "openrouter", name: "OpenRouter", status: "unavailable", reason: "error" },
		]),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("Unavailable")).toBeVisible();
		await expect(await canvas.findByText("$41.37")).toBeVisible();
	},
};

export const LoadingBalances: Story = {
	render: () => renderWith(usageRows(), [], { pending: true }),
};

export const NoRunsYet: Story = {
	render: () => renderWith([], []),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect((await canvas.findAllByText("No runs yet.")).length).toBe(2);
	},
};
