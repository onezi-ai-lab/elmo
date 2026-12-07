import type { Meta, StoryObj } from "@storybook/react";
import { TooltipProvider } from "@workspace/ui/components/tooltip";
import type { ComponentType, ReactNode } from "react";
import { expect, within } from "storybook/test";
import { Route } from "@/routes/_authed/app/org/$org/brand/$brand/settings/spend";
import { type BrandProjectionInput, summarizeBrandSpend, type UsageRow } from "@/server/spend-core";
import { setMockLoaderData } from "./_mocks/tanstack-router";

// The route file exports only `Route`; render its component via route options.
const BrandSpendSettingsPage = (Route as unknown as { options: { component: ComponentType } }).options.component;

const NOW = new Date("2026-08-20T15:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const PLATFORMS = [
	{ model: "chatgpt", perRun: 0.005, runs: 40 },
	{ model: "google-ai-mode", perRun: 0.005, runs: 40 },
	{ model: "gemini", perRun: 0.005, runs: 24 },
	{ model: "google-ai-overview", perRun: 0.005, runs: 24 },
];

const ACME: BrandProjectionInput = {
	brandId: "mock-brand-id",
	name: "Acme Corp",
	enabledModels: null,
	options: PLATFORMS.map((platform) => ({ model: platform.model, costPerRunUsd: platform.perRun })),
	costBasis: { enabledPrompts: 40, runsPerDay: 1, replication: 1 },
};

/** Placeholder volumes: steady weekday runs, a quiet weekend, and a few Gemini failure spikes. */
function usageRows(): UsageRow[] {
	const rows: UsageRow[] = [];
	for (let offset = 0; offset < 45; offset++) {
		const day = new Date(NOW.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
		const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
		const scale = weekday === 0 || weekday === 6 ? 0.6 : 1;
		for (const platform of PLATFORMS) {
			const count = Math.round(platform.runs * scale);
			const base = { day, brandId: ACME.brandId, model: platform.model, unpricedRuns: 0 };
			rows.push({ ...base, failed: false, runs: count, costUsd: count * platform.perRun });
			if (platform.model === "gemini" && offset % 9 === 2) {
				const failures = Math.round(count * 0.4);
				rows.push({ ...base, failed: true, runs: failures, costUsd: failures * platform.perRun });
			}
		}
	}
	return rows;
}

function Shell({ children }: { children: ReactNode }) {
	return (
		<TooltipProvider>
			<div className="bg-background text-foreground antialiased min-h-svh p-4 md:p-6">{children}</div>
		</TooltipProvider>
	);
}

function renderWith(rows: UsageRow[]) {
	setMockLoaderData(summarizeBrandSpend(rows, ACME, NOW));
	return <BrandSpendSettingsPage />;
}

const meta = {
	title: "Settings/Brand Spend",
	component: BrandSpendSettingsPage,
	parameters: { layout: "fullscreen" },
	decorators: [
		(Story) => (
			<Shell>
				<Story />
			</Shell>
		),
	],
} satisfies Meta<typeof BrandSpendSettingsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SelfHosted: Story = {
	render: () => renderWith(usageRows()),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("Projected This Month")).toBeVisible();
		await expect(await canvas.findByText("Google AI Mode")).toBeVisible();
		await expect(await canvas.findByText("See provider balances")).toBeVisible();
		await expect(canvas.queryByText("Provider Balances")).toBeNull();
		await expect(canvas.queryByText("By Brand")).toBeNull();
	},
};

export const NoRunsYet: Story = {
	render: () => renderWith([]),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText("No runs yet.")).toBeVisible();
	},
};
