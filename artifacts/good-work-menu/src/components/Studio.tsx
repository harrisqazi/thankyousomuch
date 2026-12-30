import { useState, useEffect } from "react";
import {
  ArrowUpRight,
  ArrowDown,
  Moon,
  Sun,
  MessageCircle,
} from "lucide-react";
import type { ProductId } from "@workspace/api-zod";
import { MenuSection } from "./MenuSection";
import { Intelligence } from "./Intelligence";
import {
  LEAD_MAGNET_DISCLOSURE,
  CONTACT_SMS_HREF,
  HEADER_SMS_LABEL,
  CONTACT_NUMBER_DISPLAY,
  CONTACT_NUMBER_E164,
} from "../legal-copy";
import { Commons } from "./Commons";
import "./studio.css";

const lines = [
  "your own servers",
  "your case files",
  "your daily workflow",
  "your front desk",
];
export function Studio({
  meet,
  plan,
  blocked,
}: {
  meet: (topic: string) => void;
  plan: (id: ProductId) => void;
  blocked: boolean;
}) {
  const commons = /^\/commons(?:\/|$)/.test(location.pathname);
  const [night, toggle] = useState(
    () => localStorage.getItem("tysm-mode") === "dark",
  );
  const [line, set] = useState(0);
  useEffect(() => {
    document.body.classList.toggle("tysm-night", night);
    localStorage.setItem("tysm-mode", night ? "dark" : "light");
    return () => document.body.classList.remove("tysm-night");
  }, [night]);
  useEffect(() => {
    if (commons || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    const cycle = setInterval(() => set((n) => (n + 1) % lines.length), 2200);
    return () => clearInterval(cycle);
  }, []);
  useEffect(() => {
    if (
      commons ||
      blocked ||
      location.hash ||
      scrollY > 8 ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = setTimeout(() => {
      if (document.visibilityState === "visible" && scrollY < 8)
        document.getElementById("menu")?.scrollIntoView({ behavior: "smooth" });
    }, 2800);
    const cancel = () => clearTimeout(timer);
    const events = [
      "wheel",
      "touchstart",
      "pointerdown",
      "keydown",
      "scroll",
      "visibilitychange",
    ];
    events.forEach((e) =>
      window.addEventListener(e, cancel, { passive: true }),
    );
    return () => {
      cancel();
      events.forEach((e) => window.removeEventListener(e, cancel));
    };
  }, []);
  const talk = () => meet("Custom AI consultation");
  return (
    <div className="studio" id="top">
      <header>
        <div className="rail">
          <button
            className="mode"
            aria-label={night ? "Light mode" : "Dark mode"}
            onClick={() => toggle(!night)}
          >
            {night ? <Sun /> : <Moon />}
          </button>
          <a
            className="brand"
            href={commons ? "/" : "#top"}
            aria-label="Thank You So Much home"
          >
            <b>TYSM</b>
            <span>Thank You So Much.</span>
          </a>
          <nav>
            <a className="navMenu" href="/#menu">
              Menu
            </a>
            <a
              className="commonsLink"
              aria-current={commons ? "page" : undefined}
              href="/commons"
            >
              Commons
            </a>
            <a
              className="textHelp"
              href={CONTACT_SMS_HREF}
              title={"Text " + CONTACT_NUMBER_DISPLAY}
            >
              <MessageCircle />
              {HEADER_SMS_LABEL}
            </a>
            <button className="pill" onClick={talk}>
              Meet us <ArrowUpRight />
            </button>
          </nav>
        </div>
      </header>
      <main>
        {commons ? (
          <Commons />
        ) : (
          <>
            <section className="intro">
              <div className="statement">
                <div className="label kicker">
                  Custom AI for <span key={line}>{lines[line]}</span>
                </div>
                <h1>
                  Own your
                  <br />
                  intelligence.
                </h1>
                <p>
                  Put your company’s knowledge to work. We build AI that finds
                  answers, handles routine tasks and runs on hardware you can
                  own.
                </p>
                <div className="actions">
                  <button className="pill" onClick={talk}>
                    Request a meeting <ArrowUpRight />
                  </button>
                  <a href="#menu">
                    Explore services <ArrowDown />
                  </a>
                </div>
              </div>
              <div className="figure">
                <Intelligence night={night} />
              </div>
              <div className="base label">
                <span>01 / 02 &nbsp; Overview</span>
                <a href="#menu">
                  Menu <ArrowDown />
                </a>
              </div>
            </section>
            <MenuSection onMeet={meet} onPlan={plan} />
            <section className="closing">
              <h2>
                Get your customers saying
                <br /> <strong>“THANK YOU SO MUCH.”</strong>
              </h2>
              <p>
                Where do your customers wait the longest? Give us 15 minutes to
                show you how AI could speed things up.
              </p>
              <button className="pill" onClick={talk}>
                Request a meeting <ArrowUpRight />
              </button>
            </section>
          </>
        )}
      </main>
      <footer>
        <div>
          <a href="mailto:admin@thankyousomuch.ai">admin@thankyousomuch.ai</a>
          <a href="/commons">Commons</a>
          <a href="/analytics.html">Analytics</a>
          <a href="/privacy">Privacy</a>
          <a href="/sms-terms">SMS terms</a>
          <a href="#top">Back to top ↑</a>
        </div>
        <p>
          For a callback, <a href={CONTACT_SMS_HREF}>text us</a> or{" "}
          <a href={"tel:" + CONTACT_NUMBER_E164}>
            call {CONTACT_NUMBER_DISPLAY}
          </a>{" "}
          and press 1 to opt in to inquiry texts. {LEAD_MAGNET_DISCLOSURE}
        </p>
        <p>Thank You So Much · Operated by Frame of Reference</p>
      </footer>
    </div>
  );
}
