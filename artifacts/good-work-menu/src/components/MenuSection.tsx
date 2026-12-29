import { ArrowUpRight, Server, Workflow, Files, Headphones, ChevronDown } from "lucide-react";
import { CUSTOM_PRODUCT, formatUsd, PRODUCTS, type ProductId } from "@workspace/api-zod";
import { ProductLeadMagnet } from "./LeadMagnetCta";
import { CONTACT_SMS_HREF, CONTACT_SMS_LABEL } from "../legal-copy";

function LineIllustration({ kind }: { kind: (typeof PRODUCTS)[number]["icon"] }) {
  const shared = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  if (kind === "phone") {
    return <svg viewBox="0 0 64 64" aria-hidden="true" {...shared}><path d="M19 9c-3 0-7 4-7 8 0 16 19 35 35 35 4 0 8-4 8-7l-2-9-12-2-5 7c-8-4-13-9-17-17l7-5-2-12-5-1Z" /><path d="M39 11c7 2 12 7 14 14M39 19c3 1 5 3 6 6" /></svg>;
  }
  if (kind === "reply") {
    return <svg viewBox="0 0 64 64" aria-hidden="true" {...shared}><path d="M12 15h40v29H31L19 54v-10h-7z" /><path d="M21 25h22M21 33h15" /><path d="m42 7 5 5 9-9" /></svg>;
  }
  if (kind === "quote") {
    return <svg viewBox="0 0 64 64" aria-hidden="true" {...shared}><path d="M12 11h40v42H12z" /><path d="M20 21h24M20 29h19M20 37h24" /><path d="m37 46 5 5 10-12" /></svg>;
  }
  return <svg viewBox="0 0 64 64" aria-hidden="true" {...shared}><path d="M13 29a19 19 0 0 1 38 0v13a7 7 0 0 1-7 7h-5V33h12M13 33h12v16h-5a7 7 0 0 1-7-7z" /><path d="M27 51c2 4 8 5 12 2M32 19v7M28 22h8" /></svg>;
}

const projects = [
  {
    name: "On-site AI setup",
    Icon: Server,
    description: "Run AI on hardware you own. We size and install the GPU server, configure local models and team access, then train your staff.",
  },
  {
    name: "Workflow automation",
    Icon: Workflow,
    description: "Still entering the same job twice? We connect your tools so an approved estimate creates a work order and drafts an invoice.",
  },
  {
    name: "Company knowledge assistant",
    Icon: Files,
    description: "Ask “What does this warranty cover?” Get an answer with a link to the exact policy from the files your team can access.",
  },
];

export function MenuSection({ onSelectService }: { onSelectService: (id: ProductId, project?: string) => void }) {
  return (
    <section id="menu" className="relative z-[21] w-full scroll-mt-6 bg-[#cd1725] text-white">
      <div className="mx-auto max-w-[1440px] px-5 pb-8 pt-5 sm:px-9 sm:pb-12 sm:pt-7 lg:px-14 lg:pb-14 lg:pt-8">
        <div className="mb-5 flex flex-col justify-between gap-2 sm:mb-7 sm:flex-row sm:items-end">
          <div>
            <h2 className="display text-4xl leading-[1.04] sm:text-5xl">MENU.</h2>
            <p className="mono mt-2 text-[.68rem] font-medium uppercase tracking-[.17em] text-white">WHAT WOULD YOU LIKE HELP WITH?</p>
          </div>
        </div>
        <div className="border-t-2 border-white" role="group" aria-label="AI services">
          {projects.map(({ name, description, Icon }, index) => (
            <button key={name} type="button" onClick={() => onSelectService(CUSTOM_PRODUCT.id, name)}
              className="service-button w-full border-b border-white/40 py-5 text-left">
              <span className="service-row">
                <span className="mono text-xs">0{index + 1}</span>
                <span className="service-icon"><Icon aria-hidden="true" strokeWidth={1.3} /></span>
                <span className="service-title-wrap min-w-0">
                  <span className="display block text-xl leading-tight sm:text-2xl">{name}</span>
                  <span className="service-copy mt-1 block text-sm font-semibold">{description}</span>
                </span>
                <span className="dot-leader" aria-hidden="true" />
                <span className="service-price display">Get a quote</span>
                <span className="service-arrow grid h-9 w-9 place-items-center rounded-full border border-current"><ArrowUpRight size={17} /></span>
              </span>
            </button>
          ))}
          <details className="group/front border-b border-white/40">
            <summary className="service-button cursor-pointer list-none py-5 [&::-webkit-details-marker]:hidden">
              <span className="service-row">
                <span className="mono text-xs">04</span>
                <span className="service-icon"><Headphones aria-hidden="true" strokeWidth={1.3} /></span>
                <span className="service-title-wrap min-w-0">
                  <span className="display block text-xl leading-tight sm:text-2xl">AI front desk</span>
                  <span className="service-copy mt-1 block text-sm font-semibold">Catch missed calls, follow up on quotes and book appointments. Compare all four plans.</span>
                </span>
                <span className="dot-leader" aria-hidden="true" />
                <span className="service-price display">From {formatUsd(Math.min(...PRODUCTS.map(p => p.monthlyPrice)))}/mo</span>
                <span className="service-arrow grid h-9 w-9 place-items-center rounded-full border border-current"><ChevronDown className="group-open/front:rotate-180" size={17} /></span>
              </span>
            </summary>
            <div className="bg-black/10 px-2 sm:px-5">
          {PRODUCTS.map((product) => (
            <button
              key={product.id}
              type="button"
              onClick={() => onSelectService(product.id)}
              className="service-button group w-full border-b border-white/40 py-4 text-left sm:py-5"
              data-testid={`button-service-${product.id}`}
            >
              <span className="service-row">
                <span className="mono text-[.7rem] tracking-[.13em] text-white">{product.number}</span>
                <span className="service-icon" aria-hidden="true"><LineIllustration kind={product.icon} /></span>
                <span className="service-title-wrap min-w-0">
                  <span className="display block text-[1.2rem] leading-tight sm:text-[1.45rem] lg:text-[1.65rem]">{product.name}</span>
                  <span className="service-copy mt-1 block text-[.78rem] font-semibold leading-snug text-white sm:text-sm">{product.description}</span>
                </span>
                <span className="dot-leader" aria-hidden="true" />
                <span className="service-price display whitespace-nowrap text-[1.05rem] sm:text-[1.3rem]">{formatUsd(product.monthlyPrice)}<span className="mono text-[.67rem] font-normal">/month</span></span>
                <span className="service-arrow flex h-9 w-9 items-center justify-center rounded-full border border-white/60 text-white transition-colors group-hover:border-white group-hover:bg-white/10 group-focus-visible:border-white group-focus-visible:bg-white/10">
                  <ArrowUpRight size={17} />
                </span>
              </span>
              <span className="mono mt-2 block pl-[5rem] text-[.61rem] uppercase tracking-[.1em] text-white sm:pl-[6.7rem]">One-time setup {formatUsd(product.setupPrice)}</span>
            </button>
          ))}
            </div>
          </details>
        </div>
        <ProductLeadMagnet />
        <p className="mt-5 text-center text-[.62rem] font-extrabold leading-relaxed tracking-[.07em] sm:text-xs" data-testid="text-menu-terms">FRONT DESK PLANS ARE MONTH-TO-MONTH · CUSTOM PROJECTS ARE QUOTED INDIVIDUALLY</p>
        <p className="mx-auto mt-4 max-w-[70ch] text-center text-[.72rem] font-semibold leading-relaxed text-white/90" data-testid="text-menu-sms">
          <a className="underline underline-offset-2 text-[#6EB2FF] decoration-[#6EB2FF] visited:text-[#6EB2FF] hover:text-[#6EB2FF] active:text-[#6EB2FF]" href={CONTACT_SMS_HREF}>{CONTACT_SMS_LABEL}</a> to request a callback. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase. Privacy: <a className="underline underline-offset-2" href="/privacy">thankyousomuch.ai/privacy</a>
        </p>
      </div>
    </section>
  );
}
