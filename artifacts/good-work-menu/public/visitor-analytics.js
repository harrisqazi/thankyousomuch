(() => {
  "use strict";
  if (location.pathname.startsWith("/analytics") || !window.crypto?.randomUUID)
    return;
  const key = "tysm-analytics-consent-v1";
  const optedOut = () => {
    if (navigator.globalPrivacyControl === true || navigator.doNotTrack === "1")
      return true;
    try {
      return localStorage.getItem(key) === "no";
    } catch {
      return false;
    }
  };
  if (optedOut() || location.pathname.startsWith("/privacy")) return;
  let active = false,
    timer = 0,
    visit = null,
    session = null,
    last = performance.now(),
    path = location.pathname;
  const route = (p) =>
    p === "/"
      ? "/"
      : /^\/commons(?:\/|$)/.test(p)
        ? "/commons"
        : /^\/start(?:\/|$)/.test(p)
          ? "/start"
          : /^\/gravelink(?:\/|$)/.test(p)
            ? "/gravelink"
            : /^\/checkout(?:\/|$)/.test(p)
              ? "/checkout"
              : "/other";
  const source = () => {
    try {
      const host = new URL(document.referrer).hostname;
      if (host === location.hostname) return "direct";
      if (/google\.|bing\.|duckduckgo\.|yahoo\./i.test(host)) return "search";
      if (
        /facebook\.|instagram\.|linkedin\.|tiktok\.|reddit\.|twitter\.|^x\.com$/i.test(
          host,
        )
      )
        return "social";
      return "referral";
    } catch {
      return "direct";
    }
  };
  let origin = source();
  function newVisit() {
    visit = {
      mode: "automatic",
      session,
      visit: crypto.randomUUID(),
      path: route(location.pathname),
      seconds: 0,
      clicks: {},
      source: origin,
    };
    last = performance.now();
    path = location.pathname;
  }
  function tick() {
    const now = performance.now();
    if (document.visibilityState === "visible" && visit)
      visit.seconds += Math.min(10, (now - last) / 1000);
    last = now;
  }
  function flush() {
    if (!active || !visit) return;
    const body = JSON.stringify({
      ...visit,
      seconds: Math.floor(visit.seconds),
    });
    fetch("/api/visitor-analytics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
      credentials: "omit",
      referrerPolicy: "origin",
    }).catch(() => {});
  }
  function toggle(on) {
    active = on;
    if (on) {
      try {
        session = sessionStorage.getItem(key + "-session");
        if (!session) {
          session = crypto.randomUUID();
          sessionStorage.setItem(key + "-session", session);
        }
      } catch {
        session = crypto.randomUUID();
      }
      newVisit();
      flush();
      clearInterval(timer);
      let t = 0;
      timer = setInterval(() => {
        if (location.pathname !== path) {
          tick();
          flush();
          newVisit();
          flush();
        } else tick();
        if (++t % 60 === 0) flush();
      }, 1000);
    } else {
      clearInterval(timer);
      visit = null;
      try {
        sessionStorage.removeItem(key + "-session");
      } catch {}
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flush();
    }
    last = performance.now();
  });
  window.addEventListener("pagehide", flush);
  document.addEventListener(
    "click",
    (event) => {
      if (!active || !visit || !(event.target instanceof Element)) return;
      const el = event.target.closest("button,a");
      if (!el || el.closest("form,[contenteditable]")) return;
      // Classify a fixed, public action vocabulary; never send text, input values, URLs or selectors.
      const label = (el.getAttribute("aria-label") || el.textContent || "")
        .trim()
        .toLowerCase();
      const action = /request.*meeting|book.*meeting|schedule.*meeting/.test(
        label,
      )
        ? "request-meeting"
        : /ai front desk/.test(label)
          ? "ai-front-desk"
          : /workflow automation/.test(label)
            ? "workflow-automation"
            : /company knowledge/.test(label)
              ? "company-knowledge"
              : /private ai/.test(label)
                ? "private-ai"
                : /commons/.test(label)
                  ? "commons"
                  : el.closest("nav")
                    ? "navigation"
                    : el.tagName === "A"
                      ? "link"
                      : "button";
      visit.clicks[action] = (visit.clicks[action] || 0) + 1;
    },
    true,
  );
  window.addEventListener("storage", (e) => {
    if (e.key === key && optedOut()) toggle(false);
  });
  window.addEventListener("pageshow", () => {
    if (optedOut()) toggle(false);
  });
  toggle(true);
})();
