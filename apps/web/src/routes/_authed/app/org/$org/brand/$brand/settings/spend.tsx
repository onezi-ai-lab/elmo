import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { BreakdownTable, EstimatedSpend } from "@/components/spend-report";
import { useOrganizationParams } from "@/hooks/use-route-params";
import { pageHead } from "@/lib/route-head";
import { getBrandSpendStateFn, type SpendState } from "@/server/spend";

export const Route = createFileRoute("/_authed/app/org/$org/brand/$brand/settings/spend")({
	staticData: { crumb: "Spend" },
	beforeLoad: ({ context }) => {
		if (context.clientConfig && context.clientConfig.mode !== "local") {
			throw notFound();
		}
	},
	loader: ({ context }): Promise<SpendState> => getBrandSpendStateFn({ data: { brandId: context.brandId } }),
	head: pageHead({ description: "What tracking this brand costs to run." }),
	component: BrandSpendSettingsPage,
});

function BrandSpendSettingsPage() {
	const { usage, projection } = Route.useLoaderData();
	const organizationParams = useOrganizationParams();

	return (
		<div className="max-w-6xl space-y-8">
			<div>
				<h1 className="text-3xl font-bold">Spend</h1>
				<p className="text-muted-foreground">What tracking this brand costs to run, and where it goes.</p>
			</div>

			<EstimatedSpend usage={usage} projection={projection}>
				<BreakdownTable title="By Platform" column="Platform" rows={usage.byPlatform} platformIcons />
				<p className="max-w-3xl text-sm text-muted-foreground">
					The projection runs this brand's current prompts, cadence, and platforms for a month, the same estimate as its
					LLMs page.
					{projection.hasUnpricedPlatforms && " Some tracked platforms have no price estimate, so it is a floor."}
				</p>
			</EstimatedSpend>

			<p className="text-sm text-muted-foreground">
				Provider balances cover every brand in the deployment.{" "}
				<Link
					to="/app/org/$org/settings/spend"
					params={organizationParams}
					className="underline decoration-dotted underline-offset-4 hover:text-foreground"
				>
					See provider balances
				</Link>
			</p>
		</div>
	);
}
