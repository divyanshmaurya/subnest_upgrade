import { useRef } from 'react';
import { useLeasing } from '../state/LeasingState';
import { LeasingDashboard } from '../leasing/LeasingDashboard';
import { Inbox } from '../leasing/Inbox';
import { InquiryDetail } from '../leasing/InquiryDetail';
import { PortfolioCard } from '../leasing/PortfolioCard';
import { TryInquiry } from '../leasing/TryInquiry';
import { PageHeader } from '../components/ui';

export function Leasing() {
  const l = useLeasing();
  const detailRef = useRef<HTMLDivElement>(null);

  const open = (id: string) => {
    l.select(id);
    // On phones the detail sits below the inbox: bring it into view.
    if (window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        eyebrow="Portfolio"
        title="Leasing"
        description="Inquiries for vacant suites: the AI reads each one, code scores, routes and matches it, and a person approves the drafted reply."
      />
      <LeasingDashboard />
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-[minmax(280px,360px)_1fr]">
        <div className="min-w-0 space-y-4">
          <Inbox onOpen={open} />
          <TryInquiry onAdded={open} />
          <div className="hidden lg:block">
            <PortfolioCard />
          </div>
        </div>
        <div ref={detailRef} className="min-w-0 scroll-mt-28 lg:scroll-mt-20">
          <InquiryDetail />
        </div>
      </div>
      <div className="lg:hidden">
        <PortfolioCard />
      </div>
    </div>
  );
}
