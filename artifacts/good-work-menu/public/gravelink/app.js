const houseSVG = `<svg viewBox="0 0 200 170" aria-hidden="true"><polygon points="100,6 192,78 8,78" fill="#c0503c"/><rect x="22" y="76" width="156" height="90" fill="#f0dfb8"/><rect x="82" y="118" width="36" height="48" fill="#8a5a2b"/><rect x="34" y="92" width="30" height="26" fill="#9fd0e8"/><rect x="136" y="92" width="30" height="26" fill="#9fd0e8"/><rect x="140" y="30" width="16" height="30" fill="#8c4a3c"/></svg>`;
const saleSVG = `<svg viewBox="0 0 110 150" aria-label="For sale sign"><rect x="50" y="40" width="10" height="110" fill="#7a5230"/><rect x="6" y="6" width="98" height="52" rx="6" fill="#fff" stroke="#c0392b" stroke-width="5"/><text x="55" y="29" text-anchor="middle" font-family="Fredoka,sans-serif" font-weight="700" font-size="17" fill="#c0392b">OPEN</text><text x="55" y="49" text-anchor="middle" font-family="Fredoka,sans-serif" font-weight="700" font-size="17" fill="#c0392b">PLOT</text></svg>`;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);
const locationLabel = (listing) => [listing.city, listing.state].join(", ");
const storageKey = "gravelink.profile";
let key = localStorage.getItem(storageKey);
let state = { me: null, listings: [], requests: [] };
let busy = false;
let previousFocus;

async function api(action) {
  const response = await fetch("/api/gravelink", {
    method: action ? "POST" : "GET",
    headers: {
      ...(key ? { "x-gravelink-key": key } : {}),
      ...(action ? { "content-type": "application/json" } : {}),
    },
    body: action ? JSON.stringify(action) : undefined,
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "GraveLink is temporarily unavailable.");
  if (result.token) {
    key = result.token;
    localStorage.setItem(storageKey, key);
  } else if (!action && !result.me && key) {
    key = null;
    localStorage.removeItem(storageKey);
  }
  state = result;
}

function status(message) {
  $("#status").textContent = message;
}

async function refresh() {
  if (busy) return;
  busy = true;
  try {
    await api();
    status("");
    render();
  } catch (error) {
    status(error.message);
  } finally {
    busy = false;
  }
}

function openDialog(html) {
  if ($("#modal").classList.contains("hidden")) previousFocus = document.activeElement;
  $("#box").innerHTML = html;
  $("#modal").classList.remove("hidden");
  $("#box").querySelector("input,button")?.focus();
  $("#cancel").onclick = closeDialog;
}

function closeDialog() {
  $("#modal").classList.add("hidden");
  previousFocus?.focus();
}

$("#modal").onclick = (event) => {
  if (event.target === $("#modal") && !busy) closeDialog();
};
document.addEventListener("keydown", (event) => {
  if ($("#modal").classList.contains("hidden")) return;
  if (event.key === "Escape" && !busy) closeDialog();
  if (event.key !== "Tab") return;
  const focusable = [...$("#box").querySelectorAll("input,textarea,button")].filter(el => !el.disabled && el.getClientRects().length);
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
});

async function submit(action, message, errorTarget = $("#status")) {
  if (busy) return false;
  busy = true;
  const buttons = [...document.querySelectorAll("button")];
  buttons.forEach(button => { button.disabled = true; });
  try {
    await api(action);
    closeDialog();
    render();
    status(message);
    return true;
  } catch (error) {
    errorTarget.textContent = error.message;
    return false;
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    busy = false;
  }
}

const actions = (label) => `<p class="err" id="formError" role="alert"></p>
  <div class="actions"><button type="button" class="ghost" id="cancel">Cancel</button><button>${label}</button></div>`;
const field = (label, name, value = "", inputType = "text", required = false, limit = 120) =>
  `<label>${label}<input name="${name}" type="${inputType}" value="${escapeHtml(value)}" maxlength="${limit}" ${required ? "required" : ""}></label>`;

const personFields = (person = {}) => `
  ${field("Full name of deceased", "personName", person.name, "text", true)}
  ${field("Birthdate", "birthdate", person.birthdate, "date")}
  ${field("Birthplace", "birthplace", person.birthplace)}
  ${field("Date of death", "deathdate", person.deathdate, "date")}
  <label>Memorial notes<textarea name="notes" rows="3" maxlength="500">${escapeHtml(person.notes)}</textarea></label>`;

function readPerson({ personName, birthdate, birthplace, deathdate, notes }) {
  return { name: personName, birthdate, birthplace, deathdate, notes };
}

function profileForm(afterSave) {
  const { me } = state;
  const listing = me?.listing;
  const person = me?.person;
  openDialog(`<h2 id="modalTitle">${me ? "Edit profile" : "Create profile"}</h2>
    <p>Your profile is tied to this browser. Your display name appears with your listings and requests.</p>
    <form id="profileForm">
      <label class="check"><input type="checkbox" name="host" aria-controls="propertyDetails" ${listing ? "checked" : ""}> List a property I own</label>
      <label class="check"><input type="checkbox" name="listPerson" aria-controls="personDetails" ${person ? "checked" : ""}> List a person to bury</label>
      ${field("Display name", "name", me?.name, "text", true)}
      <fieldset id="propertyDetails">
        <legend>Property details</legend>
        ${field("Street address", "street", listing?.street, "text", true)}
        ${field("City", "city", listing?.city, "text", true)}
        ${field("State or region", "state", listing?.state, "text", true)}
        ${field("Contact email", "contact", listing?.contact, "email", true, 254)}
        <p>The map shows your city and region. Applicants you approve receive the street address and contact email.</p>
      </fieldset>
      <fieldset id="personDetails">
        <legend>Person to bury</legend>
        ${personFields(person ?? undefined)}
        <p>These details are saved privately and prefill your next burial request.</p>
      </fieldset>
      ${actions("Save profile")}
    </form>`);
  const form = $("#profileForm");
  const host = form.elements.namedItem("host");
  const listPerson = form.elements.namedItem("listPerson");
  for (const checkbox of [host, listPerson]) {
    const fields = document.getElementById(checkbox.getAttribute("aria-controls"));
    const sync = () => { fields.hidden = fields.disabled = !checkbox.checked; };
    checkbox.onchange = sync;
    sync();
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const saved = await submit({
      action: "profile",
      name: values.name,
      listing: host.checked ? { street: values.street, city: values.city, state: values.state, contact: values.contact } : null,
      person: listPerson.checked ? readPerson(values) : null,
    }, "Profile saved.", $("#formError"));
    if (saved) afterSave?.();
  };
}

function memorialRows(memorial) {
  return [
    ["Born", memorial.birthdate], ["Birthplace", memorial.birthplace], ["Died", memorial.deathdate], ["Notes", memorial.notes],
  ].filter(([, value]) => value).map(([label, value]) => `<dt>${label}</dt><dd>${escapeHtml(value)}</dd>`).join("");
}

function showMemorial(listing) {
  openDialog(`<h2 id="modalTitle">${escapeHtml(listing.memorial.name)}</h2>
    <p>${escapeHtml(locationLabel(listing))} · Hosted by ${escapeHtml(listing.name)}</p>
    <dl>${memorialRows(listing.memorial)}</dl>
    <div class="actions"><button id="cancel">Close</button></div>`);
}

function requestForm(listing) {
  if (!state.me) {
    profileForm(() => requestForm(listing));
    return;
  }
  const mine = listing.id === state.me.id;
  openDialog(`<h2 id="modalTitle">Request a burial</h2>
    <p>${escapeHtml(locationLabel(listing))} · Hosted by ${escapeHtml(listing.name)}</p>
    <p>${mine ? "You can approve the request in Burial requests to display the memorial on the map." : "The owner will review your request. If they approve, the memorial details below appear on the map."}</p>
    <form id="requestForm">
      ${personFields(state.me.person ?? undefined)}
      ${actions("Send request")}
    </form>`);
  const form = $("#requestForm");
  form.onsubmit = (event) => {
    event.preventDefault();
    void submit({
      action: "request",
      hostId: listing.id,
      memorial: readPerson(Object.fromEntries(new FormData(form))),
    }, "Burial request sent.", $("#formError"));
  };
}

function confirmOwnBurial(listing) {
  openDialog(`<h2 id="modalTitle">Do you want to bury someone on your own property?</h2>
    <div class="actions"><button id="cancel" class="ghost">No</button><button id="confirmBurial">Yes</button></div>`);
  $("#confirmBurial").onclick = () => requestForm(listing);
}

function reviewRequest(request) {
  const own = request.hostId === request.requesterId;
  openDialog(`<h2 id="modalTitle">${escapeHtml(request.memorial.name)}</h2>
    <p>${own ? "Approving displays this memorial on the map." : `Requested by ${escapeHtml(request.requesterName)}. Approving shares your property’s street address and contact email with the applicant and displays this memorial on the map.`}</p>
    <dl>${memorialRows(request.memorial)}</dl>
    <p class="err" id="formError" role="alert"></p>
    <div class="actions"><button id="cancel" class="ghost">Cancel</button><button id="decline" class="ghost">Decline</button><button id="approve">Approve</button></div>`);
  for (const [selector, accept] of [["#approve", true], ["#decline", false]]) {
    $(selector).onclick = () => void submit(
      { action: "review", requestId: request.id, accept },
      accept ? "Request approved. The memorial is now on the map." : "Request declined.",
      $("#formError"),
    );
  }
}

function render() {
  $("#profile").textContent = state.me ? "Edit profile" : "Create profile";
  $("#grid").innerHTML = state.listings.length ? state.listings.map((listing) => {
    const mine = listing.id === state.me?.id;
    const place = escapeHtml(locationLabel(listing));
    const slot = listing.memorial
      ? `<button class="slot" data-listing="${listing.id}" aria-label="View the memorial for ${escapeHtml(listing.memorial.name)}"><img src="/gravelink/grave.png" alt=""></button>`
      : `<button class="slot" data-listing="${listing.id}" aria-label="${mine ? "Request a burial on your own property" : `Request a burial in ${place}`}">${saleSVG}</button>`;
    return `<div class="cell"><div class="house">${houseSVG}<span>${place}<br>${escapeHtml(listing.name)}</span></div>${slot}</div>`;
  }).join("") : '<p class="empty">No properties listed yet. Create a profile to add one.</p>';

  for (const button of $("#grid").querySelectorAll("[data-listing]")) {
    const listing = state.listings.find(item => item.id === button.dataset.listing);
    button.onclick = () => {
      if (listing.memorial) showMemorial(listing);
      else if (listing.id === state.me?.id) confirmOwnBurial(listing);
      else requestForm(listing);
    };
  }

  $("#requests").hidden = !state.requests.length;
  $("#requestList").innerHTML = state.requests.map((request) => {
    const incoming = request.hostId === state.me.id;
    const pending = request.status === "pending";
    const statusText = { pending: "Pending", accepted: "Approved", declined: "Declined" }[request.status];
    const location = request.location;
    return `<article class="request">
      <p><b>${escapeHtml(request.memorial.name)}</b> · ${statusText}</p>
      <p>${request.hostId === request.requesterId ? "Your property" : `${incoming ? "From" : "To"} ${escapeHtml(incoming ? request.requesterName : request.hostName)}`}</p>
      ${location ? `<p>${escapeHtml(location.street)}, ${escapeHtml(locationLabel(location))}<br>${escapeHtml(location.contact)}</p>` : ""}
      ${pending ? `<button class="ghost" data-request="${request.id}">${incoming ? "Review request" : "Withdraw request"}</button>` : ""}
    </article>`;
  }).join("");
  for (const button of $("#requestList").querySelectorAll("[data-request]")) {
    const request = state.requests.find(item => item.id === button.dataset.request);
    button.onclick = () => request.hostId === state.me.id ? reviewRequest(request) :
      void submit({ action: "withdraw", requestId: request.id }, "Request withdrawn.");
  }
}

$("#profile").onclick = () => profileForm();
$("#refresh").onclick = refresh;
status("Loading properties…");
void refresh();
