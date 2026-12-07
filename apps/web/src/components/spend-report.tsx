import { IconInfoCircle } from "@tabler/icons-react";
import { DEFAULT_CHART_COLORS } from "@workspace/config/constants";
import { getModelMeta } from "@workspace/config/models";
import { ModelIcon } from "@workspace/ui/brand/model-icon";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { type ChartConfig, ChartContainer, ChartTooltip } from "@workspace/ui/components/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { formatUsd } from "@/components/platform-picker";
import { useLooseRouteContext } from "@/hooks/use-route-context";
import { formatLongDate, formatShortDate } from "@/lib/chart-utils";
import type { SpendBreakdownRow, SpendDay, SpendState } from "@/server/spend-core";

const runs = (count: number) => `${count.toLocaleString()} run${count === 1 ? "" : "s"}`;

/** The cards, note, and chart both Spend pages open with; each page adds its own breakdowns below. */
export function EstimatedSpend({ usage, projection, children }: SpendState & { children: ReactNode }) {
	return (
		<section className="space-y-4">
			<SectionHeading title="Estimated Spend">
				Estimated at a flat price per run, so it won't match provider invoices to the cent. Jev's mention judging isn't
				included. Days are in UTC.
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
					{runs(usage.last30Days.unpricedRuns)} in the last 30 days used a provider with no price estimate and count as
					$0.
				</p>
			)}

			<DailySpendChart days={usage.daily} />

			{children}
		</section>
	);
}

export function SectionHeading({ title, children }: { title: string; children: ReactNode }) {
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

export function BreakdownTable({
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
