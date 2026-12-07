import { IconInfoCircle } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { DEFAULT_CHART_COLORS } from "@workspace/config/constants";
import { getModelMeta } from "@workspace/config/models";
import { ModelIcon } from "@workspace/ui/brand/model-icon";
import { Badge } from "@workspace/ui/components/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { type ChartConfig, ChartContainer, ChartTooltip } from "@workspace/ui/components/chart";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { formatUsd } from "@/components/platform-picker";
import { useLooseRouteContext } from "@/hooks/use-route-context";
import { formatLongDate, formatShortDate } from "@/lib/chart-utils";
import { pageHead } from "@/lib/route-head";
import { getProviderBalancesFn, getSpendStateFn, type SpendState } from "@/server/spend";
import type { ProviderBalance, SpendBreakdownRow, SpendDay } from "@/server/spend-core";

export const Route = createFileRoute("/_authed/app/org/$org/settings/spend")({
	staticData: { crumb: "Spend" },
	beforeLoad: ({ context }) => {
		if (context.clientConfig && context.clientConfig.mode !== "local") {
			throw notFound();
		}
	},
	loader: ({ context }): Promise<SpendState> => getSpendStateFn({ data: { organizationId: context.organization.id } }),
	head: pageHead({ description: "What tracking costs to run, and what your providers have left." }),
	component: SpendSettingsPage,
});

const runs = (count: number) => `${count.toLocaleString()} run${count === 1 ? "" : "s"}`;

function SpendSettingsPage() {
	const { usage, projection } = Route.useLoaderData();
	const { organization } = Route.useRouteContext();

	return (
		<div className="max-w-6xl space-y-8">
			<div>
				<h1 className="text-3xl font-bold">Spend</h1>
				<p className="text-muted-foreground">
					What tracking costs to run, where it goes, and what your providers have left.
				</p>
			</div>

			<section className="space-y-4">
				<SectionHeading title="Estimated Spend">
					Estimated at a flat price per run, so it won't match provider invoices to the cent. Jev's mention judging
					isn't included. Days are in UTC.
				</SectionHeading>

				<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
					<StatCard label="This Month" value={formatUsd(usage.month.costUsd)} detail={runs(usage.month.runs)} />
					<StatCard
						label="Last 30 Days"
						value={formatUsd(usage.last30Days.costUsd)}
						detail={runs(usage.last30Days.runs)}
					/>
					<StatCard
						label="Failed Runs"
						value={formatUsd(usage.last30Days.failedCostUsd)}
						detail={`${runs(usage.last30Days.failedRuns)} in the last 30 days`}
						tone={usage.last30Days.failedRuns > 0 ? "destructive" : undefined}
					/>
					<StatCard
						label="Projected This Month"
						value={formatUsd(projection.monthEndUsd)}
						detail={`${formatUsd(projection.monthlyUsd)} for a full month`}
					/>
				</div>

				{usage.last30Days.unpricedRuns > 0 && (
					<p className="text-sm text-muted-foreground">
						{runs(usage.last30Days.unpricedRuns)} in the last 30 days used a provider with no price estimate and count
						as $0.
					</p>
				)}

				<DailySpendChart days={usage.daily} />

				<div className="grid gap-4 lg:grid-cols-2">
					<BreakdownTable title="By Platform" column="Platform" rows={usage.byPlatform} platformIcons />
					<BreakdownTable title="By Brand" column="Brand" rows={usage.byBrand} />
				</div>
			</section>

			<section className="space-y-4">
				<SectionHeading title="Projection">
					A full month at each brand's current prompts, cadence, and platforms, priced like the estimate on its LLMs
					page.
					{projection.hasUnpricedPlatforms && " Some tracked platforms have no price estimate, so this is a floor."}
				</SectionHeading>
				<ProjectionCard projection={projection} />
			</section>

			<section className="space-y-4">
				<SectionHeading title="Provider Balances">
					What your providers report for the account behind this deployment's keys: the money actually spent.
				</SectionHeading>
				<ProviderBalances organizationId={organization.id} />
			</section>
		</div>
	);
}

function SectionHeading({ title, children }: { title: string; children: ReactNode }) {
	return (
		<div>
			<h2 className="text-xl font-semibold">{title}</h2>
			<p className="max-w-3xl text-sm text-muted-foreground">{children}</p>
		</div>
	);
}

function StatCard({
	label,
	value,
	detail,
	tone,
}: {
	label: string;
	value: string;
	detail: string;
	tone?: "destructive";
}) {
	return (
		<Card className="gap-1 px-5 py-4 shadow-none">
			<span className="text-sm font-semibold text-muted-foreground">{label}</span>
			<span className="text-3xl font-bold tracking-tight tabular-nums">{value}</span>
			<span
				className={cn("text-sm tabular-nums", tone === "destructive" ? "text-destructive" : "text-muted-foreground")}
			>
				{detail}
			</span>
		</Card>
	);
}

function DailySpendChart({ days }: { days: SpendDay[] }) {
	const chartColors = useLooseRouteContext().clientConfig?.branding.chartColors ?? DEFAULT_CHART_COLORS;
	const config = {
		succeeded: { label: "Succeeded", color: chartColors[0] ?? DEFAULT_CHART_COLORS[0] },
		failed: { label: "Failed", color: "var(--destructive)" },
	} satisfies ChartConfig;
	const data = days.map((day) => ({
		date: day.date,
		succeeded: day.costUsd - day.failedCostUsd,
		failed: day.failedCostUsd,
		runs: day.runs,
		failedRuns: day.failedRuns,
	}));

	return (
		<Card>
			<CardHeader className="gap-0 pb-2">
				<CardTitle className="flex items-center gap-1.5 text-sm font-medium">
					Daily Estimated Spend
					<Tooltip>
						<TooltipTrigger render={<IconInfoCircle className="h-3.5 w-3.5 cursor-help text-muted-foreground" />} />
						<TooltipContent className="max-w-xs text-sm font-normal">
							Every provider call is priced, including the ones that fail.
						</TooltipContent>
					</Tooltip>
				</CardTitle>
			</CardHeader>
			<CardContent>
				<ChartContainer config={config} className="aspect-auto h-[220px] w-full">
					<BarChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
						<CartesianGrid vertical={false} strokeDasharray="3 3" />
						<XAxis
							dataKey="date"
							tickLine={false}
							axisLine={false}
							tickMargin={8}
							minTickGap={40}
							tick={{ fontSize: 11 }}
							tickFormatter={(value) => formatShortDate(String(value))}
						/>
						<YAxis
							tickLine={false}
							axisLine={false}
							tickMargin={8}
							width={56}
							tick={{ fontSize: 11 }}
							tickFormatter={(value: number) => (value === 0 ? "$0" : `$${value.toFixed(value < 0.1 ? 3 : 2)}`)}
						/>
						<ChartTooltip
							isAnimationActive={false}
							cursor={{ fill: "var(--muted)", opacity: 0.6 }}
							content={({ active, payload, label }) => {
								const point = payload?.[0]?.payload as (typeof data)[number] | undefined;
								if (!active || !point) return null;
								return (
									<div className="grid min-w-[11rem] items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
										<div className="font-medium">{formatLongDate(String(label))}</div>
										<div className="grid gap-1">
											{(["succeeded", "failed"] as const).map((key) => (
												<div key={key} className="flex items-center gap-2">
													<span
														className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
														style={{ backgroundColor: config[key].color }}
													/>
													<span className="text-muted-foreground">{config[key].label}</span>
													<span className="ml-auto font-mono tabular-nums">{formatUsd(point[key])}</span>
												</div>
											))}
										</div>
										<div className="text-muted-foreground tabular-nums">
											{runs(point.runs)}
											{point.failedRuns > 0 && `, ${point.failedRuns.toLocaleString()} failed`}
										</div>
									</div>
								);
							}}
						/>
						<Bar dataKey="succeeded" stackId="spend" fill="var(--color-succeeded)" isAnimationActive={false} />
						<Bar
							dataKey="failed"
							stackId="spend"
							fill="var(--color-failed)"
							radius={[3, 3, 0, 0]}
							isAnimationActive={false}
						/>
					</BarChart>
				</ChartContainer>
			</CardContent>
		</Card>
	);
}

function BreakdownTable({
	title,
	column,
	rows,
	platformIcons = false,
}: {
	title: string;
	column: string;
	rows: SpendBreakdownRow[];
	platformIcons?: boolean;
}) {
	return (
		<Card className="gap-0 overflow-hidden py-0">
			<CardHeader className="border-b px-4 py-3 [.border-b]:pb-3">
				<CardTitle className="text-sm font-medium">{title}</CardTitle>
			</CardHeader>
			<Table className="[&_td]:px-4 [&_th]:px-4">
				<TableHeader>
					<TableRow className="hover:bg-transparent">
						<TableHead>{column}</TableHead>
						<TableHead className="text-right">Runs (30 Days)</TableHead>
						<TableHead className="text-right">This Month</TableHead>
						<TableHead className="text-right">Last 30 Days</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.length === 0 && (
						<TableRow className="hover:bg-transparent">
							<TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
								No runs yet.
							</TableCell>
						</TableRow>
					)}
					{rows.map((row) => (
						<TableRow key={row.key}>
							<TableCell className="font-medium">
								<span className="flex items-center gap-2">
									{platformIcons && <ModelIcon iconId={getModelMeta(row.key).iconId} />}
									{row.label}
								</span>
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{row.last30Days.runs.toLocaleString()}
								{row.last30Days.failedRuns > 0 && (
									<span className="block text-xs text-destructive">
										{row.last30Days.failedRuns.toLocaleString()} failed
									</span>
								)}
							</TableCell>
							<TableCell className="text-right tabular-nums">{formatUsd(row.month.costUsd)}</TableCell>
							<TableCell className="text-right tabular-nums">{formatUsd(row.last30Days.costUsd)}</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</Card>
	);
}

function ProjectionCard({ projection }: { projection: SpendState["projection"] }) {
	return (
		<Card className="gap-0 py-0">
			<div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
				<div className="flex flex-col gap-4 p-6">
					<div>
						<span className="text-sm text-muted-foreground">Full Month</span>
						<div className="text-3xl font-bold tracking-tight tabular-nums">≈{formatUsd(projection.monthlyUsd)}</div>
					</div>
					<div>
						<span className="text-sm text-muted-foreground">By the End of This Month</span>
						<div className="text-xl font-semibold tabular-nums">≈{formatUsd(projection.monthEndUsd)}</div>
						<p className="text-sm text-muted-foreground">
							Spent so far, plus the remaining days at the projected pace.
						</p>
					</div>
				</div>
				<div className="border-t p-6 md:border-t-0 md:border-l">
					<h3 className="mb-3 font-semibold">By Brand</h3>
					{projection.byBrand.length === 0 ? (
						<p className="text-sm text-muted-foreground">No enabled brands.</p>
					) : (
						<ul className="divide-y text-sm">
							{projection.byBrand.map((brand) => (
								<li key={brand.brandId} className="flex items-baseline justify-between gap-3 py-2">
									<span>{brand.name}</span>
									<span className="font-medium tabular-nums">≈{formatUsd(brand.monthlyUsd)}/mo</span>
								</li>
							))}
						</ul>
					)}
				</div>
			</div>
		</Card>
	);
}

function ProviderBalances({ organizationId }: { organizationId: string }) {
	const { data, isLoading } = useQuery({
		queryKey: ["provider-balances", organizationId],
		queryFn: () => getProviderBalancesFn({ data: { organizationId } }),
		staleTime: 60_000,
	});

	if (isLoading) {
		return (
			<div className="grid gap-4 md:grid-cols-2">
				<Skeleton className="h-40 rounded-xl" />
				<Skeleton className="h-40 rounded-xl" />
			</div>
		);
	}

	if (!data || data.length === 0) {
		return (
			<p className="text-sm text-muted-foreground">
				None of this deployment's providers report a balance Elmo can read. DataForSEO and OpenRouter appear here once
				their keys are set.
			</p>
		);
	}

	return (
		<div className="grid gap-4 md:grid-cols-2">
			{data.map((provider) => (
				<ProviderBalanceCard key={provider.id} provider={provider} />
			))}
		</div>
	);
}

function ProviderBalanceCard({ provider }: { provider: ProviderBalance }) {
	const amount = (value: number | null) => (value === null ? "—" : `$${value.toFixed(2)}`);
	return (
		<Card className="gap-4">
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					{provider.name}
					{provider.status === "unavailable" && <Badge variant="secondary">Unavailable</Badge>}
				</CardTitle>
				{provider.status === "unavailable" && (
					<CardDescription>
						{provider.reason === "not-configured"
							? "Tracking uses this provider, but its key isn't set where Elmo can read it."
							: "The provider didn't answer in time or returned an error. Try again later."}
					</CardDescription>
				)}
			</CardHeader>
			{provider.status === "ok" && (
				<CardContent className="space-y-4">
					<div>
						<span className="text-sm text-muted-foreground">{provider.headline.label}</span>
						<div className="text-3xl font-bold tracking-tight tabular-nums">{amount(provider.headline.valueUsd)}</div>
					</div>
					<dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
						{provider.figures.map((figure) => (
							<div key={figure.label}>
								<dt className="text-muted-foreground">{figure.label}</dt>
								<dd className="font-medium tabular-nums">{amount(figure.valueUsd)}</dd>
							</div>
						))}
					</dl>
					{provider.note && <p className="text-xs text-muted-foreground">{provider.note}</p>}
				</CardContent>
			)}
		</Card>
	);
}
