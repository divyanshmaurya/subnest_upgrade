import { useEffect, type ReactNode } from 'react';
import { Wordmark } from '../components/Header';

// Terms of Service and Privacy Policy. Plain language; reviewed facts about how the app
// actually handles data (Supabase for accounts and workspace data, Google Gemini for AI).

const CONTACT = (import.meta.env.VITE_SALES_EMAIL as string | undefined)?.trim() || '';
const UPDATED = 'December 7, 2026';

function H({ children }: { children: ReactNode }) {
  return <h2 className="mt-8 font-serif text-[21px] font-medium text-slate-900">{children}</h2>;
}
function P({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-[14.5px] leading-relaxed text-slate-700">{children}</p>;
}
function L({ items }: { items: ReactNode[] }) {
  return (
    <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[14.5px] leading-relaxed text-slate-700">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

const contactLine = CONTACT ? (
  <>
    Questions: <a className="font-semibold text-ink-700 underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.
  </>
) : (
  'Questions: contact the SubNest team through the address on our website.'
);

function Terms() {
  return (
    <>
      <P>These terms govern your use of SubNest, software for commercial real estate teams to source, underwrite and review deals. By creating an account or using SubNest you agree to them on behalf of yourself and the firm you represent.</P>
      <H>Your account and workspace</H>
      <L
        items={[
          'You must give accurate account information and keep your password private. You are responsible for activity under your account.',
          'Workspace admins decide who joins their workspace and what role they have. Admins can remove members at any time.',
          'You may stop using SubNest at any time. Ask us to delete your account and your workspace data.',
        ]}
      />
      <H>Your content</H>
      <P>Documents, deals, memos and notes you add stay yours. You grant us only the rights needed to host, process and display them to your workspace, including sending document text to our AI provider to produce extractions, answers and drafts. Only upload material you have the right to use.</P>
      <H>Public records</H>
      <P>Building, ownership, deed, mortgage, benchmarking, lien, filing and securitized-loan facts come from public sources and are shown as published, with their source and the date they were checked. Public records can be late, incomplete or wrong; verify anything you rely on with the original record. Listings and asking rents you import stay in your workspace.</P>
      <H>Not investment advice</H>
      <P>SubNest is an analysis tool. AI-generated text can be wrong; every figure is computed in code and traced to its source so you can check it. Investment decisions, and verifying the data behind them, remain your responsibility. Nothing in SubNest is investment, legal, tax or financial advice.</P>
      <H>Acceptable use</H>
      <L
        items={[
          'Don’t attempt to access other workspaces’ data, probe or overload the service, or get around usage limits.',
          'Don’t use SubNest for anything unlawful, or upload malware or content you don’t have rights to.',
        ]}
      />
      <H>Availability and changes</H>
      <P>We work to keep SubNest available and your data safe, but the service is provided “as is” without warranties, and to the fullest extent permitted by law we are not liable for indirect or consequential losses. We may update the service and these terms; material changes will be announced in the app before they take effect.</P>
      <P>{contactLine}</P>
    </>
  );
}

function Privacy() {
  return (
    <>
      <P>This policy explains what SubNest collects, why, and who processes it.</P>
      <H>What we collect</H>
      <L
        items={[
          'Account details: your email address, name and title, and, if you sign in with Google, the basic profile Google shares (name and email).',
          'Workspace content: deals, uploaded or pasted documents, extractions, memos, approvals and the audit trail of actions in your workspace.',
          'Technical data: sign-in sessions and standard server logs (IP address, time, request type) used for security and rate limiting. We do not log document text or AI responses.',
          'Voice: when you use voice chat, your recording is sent for transcription and is not stored.',
        ]}
      />
      <H>How we use it</H>
      <P>To provide the service to you and your team, keep it secure, and support you. We don’t sell personal data, and we don’t use your workspace content to train AI models.</P>
      <H>Who processes it</H>
      <L
        items={[
          'Supabase: authentication and the database that stores your workspace (encrypted at rest).',
          'Google (Gemini API): document text, questions and voice clips are sent to produce extractions, answers, drafts and speech. Google’s paid API terms apply to this processing.',
          'Vercel: hosting of the website and the server functions that call the AI.',
        ]}
      />
      <H>Who can see your data</H>
      <P>Only members of your workspace. Access is enforced in the database with row-level security, so one firm cannot read another firm’s rows. Workspace actions are recorded in an append-only audit trail visible to your team.</P>
      <P>If your workspace turns on its share page, anyone with that link sees the suites you marked Published (building, suite, size, availability, asking rent and features; never tenants or in-place rents). Inquiries sent from that page (name, company, email and what was typed) are stored in your workspace for your team to answer, and are deleted when archived.</P>
      <H>Retention and your choices</H>
      <P>We keep workspace data while your workspace is active. You can ask us to export or delete your account or your firm’s workspace; deletion removes it from the live database, and backups expire on the provider’s schedule.</P>
      <H>Cookies</H>
      <P>We use only what’s needed to keep you signed in (stored in your browser’s local storage). No advertising or tracking cookies.</P>
      <P>{contactLine}</P>
    </>
  );
}

export function LegalPage({ kind }: { kind: 'terms' | 'privacy' }) {
  const title = kind === 'terms' ? 'Terms of Service' : 'Privacy Policy';
  useEffect(() => {
    document.title = `${title} — SubNest`;
  }, [title]);
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[760px] items-center justify-between px-5 py-4">
          <a href="/" aria-label="SubNest home">
            <Wordmark />
          </a>
          <a href="/app" className="text-[13.5px] font-semibold text-ink-700 hover:underline">
            Sign in
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-[760px] px-5 py-10">
        <h1 className="font-serif text-[36px] leading-tight font-medium tracking-[-0.015em] text-slate-900">{title}</h1>
        <p className="mt-2 text-[13px] text-slate-500">Last updated {UPDATED}</p>
        {kind === 'terms' ? <Terms /> : <Privacy />}
      </main>
      <footer className="border-t border-slate-200 py-6 text-center text-[12px] text-slate-500">Built by Divyansh Maurya</footer>
    </div>
  );
}
