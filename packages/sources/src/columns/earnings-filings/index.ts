import type { EarningsFiling, EarningsListing } from '@sheepfold/domain';
import type { FetchContext } from '../../http';
import { fetchCninfoEarnings } from './cninfo';
import { fetchHkexEarnings } from './hkex';
import { fetchSecEarnings } from './sec';

const FETCHERS: Record<
  EarningsListing['market'],
  (listing: EarningsListing, ctx: FetchContext, since: Date) => Promise<EarningsFiling[]>
> = {
  us: fetchSecEarnings,
  hk: fetchHkexEarnings,
  cn: fetchCninfoEarnings,
};

export function fetchEarningsFilings(
  listing: EarningsListing,
  ctx: FetchContext,
  since: Date,
): Promise<EarningsFiling[]> {
  return FETCHERS[listing.market](listing, ctx, since);
}
