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
import { PRODUCTS, formatUsd, type ProductId } from "@workspace/api-zod";

function range(values: number[]) {
  return formatUsd(Math.min(...values)) + "–" + formatUsd(Math.max(...values));
}
const offers = [
  {
    name: "AI Front Desk",
    setup: null,
    monthly: null,
    Icon: AudioLines,
    line: "Give missed calls a second chance.",
    outcome: "Follow up on missed calls by text.",
    copy: "Forward unanswered calls to a dedicated number. Callers can opt in to a text conversation and leave details for your team.",
    example:
      "While you’re with a client, a new caller requests a callback by text.",
    steps: ["Forward call", "Press 1", "Text back"],
  },
  {
    name: "Workflow Automation",
    setup: 2500,
    monthly: 399,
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
    setup: 5000,
    monthly: 699,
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
    setup: null,
    monthly: null,
    Icon: Cpu,
    line: "Your hardware. Your rules.",
    outcome: "Your own GPU server with AI hosted locally.",
    copy: "Run a model on a GPU server in your office. We size the hardware, install the model, configure access and train your team.",
    example: "A law firm searches restricted files on its own network.",
    steps: ["Local files", "GPU server", "Private chat"],
  },
];
export function MenuSection({
  onMeet,
  onPlan,
}: {
  onMeet: (name: string) => void;
  onPlan: (id: ProductId) => void;
}) {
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
      {offers.map(
        (
          { name, Icon, line, outcome, copy, example, steps, setup, monthly },
          i,
        ) => (
          <div key={name} className="offer">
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
                ) : monthly && setup ? (
                  <>
                    {formatUsd(monthly)}/mo
                    <small>{formatUsd(setup)} setup</small>
                  </>
                ) : (
                  "Custom quote"
                )}
              </span>
              {active === i ? <Minus /> : <Plus />}
            </button>
            <div id={"offer" + i} hidden={active !== i}>
              <div className="detail">
                <div>
                  <h3>{line}</h3>
                  <p>{copy}</p>
                  {monthly && setup && (
                    <p className="year">
                      First year including setup ·{" "}
                      {formatUsd(setup + 12 * monthly)}
                    </p>
                  )}
                  <button className="pill" onClick={() => onMeet(name)}>
                    Request a meeting <ArrowUpRight />
                  </button>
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
              {name === "AI Front Desk" && (
                <div className="plans">
                  {PRODUCTS.map((p) => (
                    <button key={p.id} onClick={() => onPlan(p.id)}>
                      <strong>{p.name} ↗</strong>
                      <span>
                        {formatUsd(p.monthlyPrice)}/month ·{" "}
                        {formatUsd(p.setupPrice)} setup
                      </span>
                      <span>{p.description}</span>
                      <span>
                        First year including setup ·{" "}
                        {formatUsd(p.setupPrice + 12 * p.monthlyPrice)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ),
      )}
      <p className="terms">
        Select a service for details. Front desk plans include a separate setup
        fee and are month-to-month.
      </p>
    </section>
  );
}
