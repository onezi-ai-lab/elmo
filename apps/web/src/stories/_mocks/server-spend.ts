/**
 * Mock for @/server/spend used in Storybook stories. The real module reads
 * usage_events and calls the providers' balance APIs; stories set the
 * balances the page loads after it renders.
 */
import type { ProviderBalance } from "@/server/spend-core";

let _balances: ProviderBalance[] = [];
let _pending = false;

export function setMockProviderBalances(balances: ProviderBalance[], options: { pending?: boolean } = {}) {
	_balances = balances;
	_pending = options.pending ?? false;
}

export const getSpendStateFn = async (_args?: { data: unknown }) => undefined;

export const getBrandSpendStateFn = async (_args?: { data: unknown }) => undefined;

export const getProviderBalancesFn = async (_args?: { data: unknown }): Promise<ProviderBalance[]> => {
	if (_pending) return new Promise(() => {});
	return _balances;
};
