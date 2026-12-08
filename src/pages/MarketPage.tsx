import { PageHeader } from '../components/ui';

export default function MarketPage(_: { onOpenPipeline: () => void; onOpenData: () => void }) {
  return <PageHeader eyebrow="Market" title="Market explorer" description="Loading the market explorer." />;
}
