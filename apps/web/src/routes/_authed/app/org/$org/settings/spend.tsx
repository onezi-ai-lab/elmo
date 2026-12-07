import { useQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { Badge } from "@workspace/ui/components/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { formatUsd } from "@/components/platform-picker";
import { BreakdownTable, EstimatedSpend, SectionHeading } from "@/components/spend-report";
import { pageHead } from "@/lib/route-head";
import { getProviderBalancesFn, getSpendStateFn, type SpendState } from "@/server/spend";
import type { ProviderBalance } from "@/server/spend-core";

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

			<EstimatedSpend usage={usage} projection={projection}>
				<div className="grid gap-4 lg:grid-cols-2">
					<BreakdownTable title="By Platform" column="Platform" rows={usage.byPlatform} platformIcons />
					<BreakdownTable title="By Brand" column="Brand" rows={usage.byBrand} />
				</div>
			</EstimatedSpend>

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
