import { COLUMN_DOMAINS, columnDomains, ossCategoriesOf, type Column } from '@sheepfold/domain';
import type { Metadata } from 'next';
import { CompetitionsPanel, ModelsPanel, OssPanel } from '@/components/column-panels/ai';
import { FreebiesPanel, GamesPanel, MiniGamesPanel } from '@/components/column-panels/games';
import {
  EarningsPanel,
  LicensesPanel,
  MobileRevenuePanel,
  PcPartsPanel,
} from '@/components/column-panels/market';
import { PageHeader } from '@/components/page-header';
import { activeDomains } from '@/lib/domains';

export const metadata: Metadata = { title: '专栏' };
export const dynamic = 'force-dynamic';

export default async function ColumnsPage() {
  const domains = await activeDomains();
  const domainOf = (column: Column) =>
    domains
      .filter((domain) => columnDomains(column).includes(domain.slug))
      .map((domain) => domain.name)
      .join(' · ');
  const ossDomain = domains
    .filter((domain) => ossCategoriesOf(domain.slug).length > 0)
    .map((domain) => domain.name)
    .join(' · ');
  const name = (slug: string) => domains.find((domain) => domain.slug === slug)?.name;

  const ai = name(COLUMN_DOMAINS.rankings);
  const contests = name(COLUMN_DOMAINS.competitions);
  const earnings = domainOf('earnings');
  const pcParts = domainOf('pc_parts');
  const indie = name(COLUMN_DOMAINS.indie);
  const major = name(COLUMN_DOMAINS.major_games);
  const mini = name(COLUMN_DOMAINS.mini_games);
  const mobile = name(COLUMN_DOMAINS.mobile_revenue);
  const freebies = name(COLUMN_DOMAINS.giveaways);
  const licenses = name(COLUMN_DOMAINS.licenses);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="专栏" description={<>持续更新的结构化数据</>} />
      <div className="grid gap-6 lg:auto-rows-fr lg:grid-cols-12">
        {ai ? <ModelsPanel domain={ai} /> : null}
        {contests ? <CompetitionsPanel domain={contests} /> : null}
        {ossDomain ? <OssPanel domain={ossDomain} /> : null}
        {earnings ? <EarningsPanel domain={earnings} /> : null}
        {pcParts ? <PcPartsPanel domain={pcParts} /> : null}
        {indie ? <GamesPanel domain={indie} kind="indie" /> : null}
        {major ? <GamesPanel domain={major} kind="major" /> : null}
        {mini ? <MiniGamesPanel domain={mini} /> : null}
        {mobile ? <MobileRevenuePanel domain={mobile} /> : null}
        {freebies ? <FreebiesPanel domain={freebies} /> : null}
        {licenses ? <LicensesPanel domain={licenses} /> : null}
      </div>
    </div>
  );
}
