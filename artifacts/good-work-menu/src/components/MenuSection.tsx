import { useState } from "react";
import {
  ArrowUpRight,
  Plus,
  Minus,
  Cpu,
  Files,
  Workflow,
  AudioLines,
} from "lucide-react";
import { PRODUCTS, formatUsd } from "@workspace/api-zod";

function range(values: number[]) {
  return formatUsd(Math.min(...values)) + "–" + formatUsd(Math.max(...values));
}
const offers = [
  {
    name: "AI Front Desk",
    Icon: AudioLines,
    line: "Give missed calls a second chance.",
    outcome:
      "Text back missed callers, reply to leads, follow up on quotes or answer calls and book appointments 24/7.",
    copy: "We tailor the service to your call volume and the tasks you want covered. For missed calls, callers can press 1 to continue by text and leave details for your team.",
    example:
      "While you’re with a client, a new caller requests a callback by text.",
    steps: ["Forward call", "Press 1", "Text back"],
  },
  {
    name: "Workflow Automation",
    Icon: Workflow,
    line: "Enter it once.",
    outcome: "Move work between apps without retyping it.",
    copy: "Connect the software you already use. Choose what should happen automatically and where a person needs to approve the next step.",
    example:
      "A signed estimate becomes a crew work order and a draft invoice for review.",
    steps: ["Estimate", "Work order", "Invoice draft"],
  },
  {
    name: "Company Knowledge Assistant",
    Icon: Files,
    line: "A thousand files. One question.",
    outcome: "Ask a question. Get answers linked to your company’s files.",
    copy: "Bring email, scanned PDFs and shared drives into one search. Check each answer against the original page and limit access by matter.",
    example:
      "An attorney asks when treatment began and opens the record behind the date.",
    steps: ["Email + PDFs", "Index", "Cited answer"],
  },
  {
    name: "On-site Private AI",
    Icon: Cpu,
    line: "Your hardware. Your rules.",
    outcome: "Your own GPU server with AI hosted locally.",
    copy: "Run a model on a GPU server in your office. We size the hardware, install the model, configure access and train your team.",
    example: "A law firm searches restricted files on its own network.",
    steps: ["Local files", "GPU server", "Private chat"],
  },
];
export function MenuSection({ onMeet }: { onMeet: (name: string) => void }) {
  const [active, set] = useState<number | null>(null);
  return (
    <section id="menu" className="sheet">
      <div className="menuHead">
        <h2>Menu.</h2>
        <span className="label">02 / 02 &nbsp; Services</span>
      </div>
      <div className="chartHead label" aria-hidden="true">
        <span>Service</span>
        <span>What you get</span>
        <span>Pricing</span>
      </div>
      {offers.map(({ name, Icon, line, outcome, copy, example, steps }, i) => (
        <div key={name} className="offer">
          <div className="offerSummary">
            <button
              className="rowBtn"
              aria-expanded={active === i}
              aria-controls={"offer" + i}
              onClick={() => set(i === active ? null : i)}
            >
              <span className="label">0{i + 1}</span>
              <Icon strokeWidth={1.35} />
              <strong>{name}</strong>
              <span className="outcome">{outcome}</span>
              <span className="cost">
                {name === "AI Front Desk" ? (
                  <>
                    {range(PRODUCTS.map((p) => p.monthlyPrice))}/mo
                    <small>
                      {range(PRODUCTS.map((p) => p.setupPrice))} setup
                    </small>
                  </>
                ) : (
                  "Custom quote"
                )}
              </span>
              {active === i ? <Minus /> : <Plus />}
            </button>
            <button
              className="pill"
              aria-label={`Request a meeting about ${name}`}
              onClick={() => onMeet(name)}
            >
              Request a meeting <ArrowUpRight />
            </button>
          </div>
          <div id={"offer" + i} hidden={active !== i}>
            <div className="detail">
              <div>
                <h3>{line}</h3>
                <p>{copy}</p>
              </div>
              <div className="sample">
                <div className="sequence">
                  {steps.map((s) => (
                    <span key={s}>{s}</span>
                  ))}
                </div>
                <p>{example}</p>
              </div>
            </div>
          </div>
        </div>
      ))}
      <p className="terms">
        Custom quotes reflect the number of apps, data sources, users and
        hardware required. AI Front Desk is month-to-month with a one-time setup
        fee. Pricing depends on the tasks you choose.
      </p>
    </section>
  );
}
