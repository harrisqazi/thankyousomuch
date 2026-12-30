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

const offers = [
  {
    name: "Private AI",
    Icon: Cpu,
    line: "Your hardware. Your rules.",
    copy: "Run a model on a GPU server in your office. We size the hardware, install the model, configure access and train your team.",
    example: "A law firm searches restricted files on its own network.",
    steps: ["Local files", "GPU server", "Private chat"],
  },
  {
    name: "Document intelligence",
    Icon: Files,
    line: "A thousand files. One question.",
    copy: "Bring email, scanned PDFs and shared drives into one search. Check each answer against the original page and limit access by matter.",
    example:
      "An attorney asks when treatment began and opens the record behind the date.",
    steps: ["Email + PDFs", "Index", "Cited answer"],
  },
  {
    name: "Workflow automation",
    Icon: Workflow,
    line: "Enter it once.",
    copy: "Connect the software you already use. Choose what should happen automatically and where a person needs to approve the next step.",
    example:
      "A signed estimate becomes a crew work order and a draft invoice for review.",
    steps: ["Estimate", "Work order", "Invoice draft"],
  },
  {
    name: "AI front desk",
    Icon: AudioLines,
    line: "Give missed calls a second chance.",
    copy: "Forward unanswered calls to a dedicated number. Callers can opt in to a text conversation and leave details for your team.",
    example:
      "While you’re with a client, a new caller requests a callback by text.",
    steps: ["Forward call", "Press 1", "Text back"],
  },
];
export function MenuSection({
  onMeet,
  onPlan,
}: {
  onMeet: (name: string) => void;
  onPlan: (id: ProductId) => void;
}) {
  const [active, set] = useState<number | null>(0);
  return (
    <section id="menu" className="sheet">
      <div className="menuHead">
        <h2>Menu.</h2>
        <span className="label">02 / 02 &nbsp; Services</span>
      </div>
      {offers.map(({ name, Icon, line, copy, example, steps }, i) => (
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
            <span>{line}</span>
            {active === i ? <Minus /> : <Plus />}
          </button>
          <div id={"offer" + i} hidden={active !== i}>
            <div className="detail">
              <div>
                <p>{copy}</p>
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
            {i === 3 && (
              <div className="plans">
                {PRODUCTS.map((p) => (
                  <button key={p.id} onClick={() => onPlan(p.id)}>
                    <strong>{p.name} ↗</strong>
                    <span>
                      {formatUsd(p.monthlyPrice)}/month ·{" "}
                      {formatUsd(p.setupPrice)} setup
                    </span>
                    <span>{p.description}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
      <p className="terms">
        Custom projects are quoted individually. Front desk plans are
        month-to-month.
      </p>
    </section>
  );
}
