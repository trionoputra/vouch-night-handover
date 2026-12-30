// Everything from the API is rendered with textContent. Source text can contain HTML and must stay inert.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const n = document.createElement(tag);
  Object.assign(n, props);
  for (const c of children) n.append(c);
  return n;
};

const STATE_LABEL = {
  new_tonight: "New tonight",
  still_open: "Still open",
  newly_resolved: "Resolved overnight",
  resolved_earlier: "Resolved earlier",
};
const SECTIONS = [
  ["act", "Act now"],
  ["pending", "Pending"],
  ["fyi", "FYI"],
];

let sample = null;

async function loadSample() {
  if (sample) return sample;
  const res = await fetch("/sample");
  if (!res.ok) throw new Error(`Could not load the sample feed (HTTP ${res.status})`);
  sample = await res.json();
  return sample;
}

function showStatus(kind, text, retry) {
  const box = $("status");
  box.replaceChildren();
  if (!kind) return;
  box.className = `status ${kind}`;
  box.append(el("span", { textContent: text }));
  if (retry) box.append(" ", el("button", { textContent: "Retry", onclick: retry }));
}

function render(data) {
  const w = $("warnings");
  w.replaceChildren();
  if (data.warnings.length) {
    w.className = "status warnings";
    w.append(el("strong", { textContent: `Check these (${data.warnings.length})` }));
    w.append(el("ul", {}, ...data.warnings.map((t) => el("li", { textContent: t }))));
  } else {
    w.className = "";
  }

  const out = $("out");
  out.replaceChildren();
  for (const [key, title] of SECTIONS) {
    const items = data.items.filter((i) => i.priority === key);
    const sec = el("section", { className: key }, el("h2", { textContent: `${title} (${items.length})` }));
    if (!items.length) sec.append(el("p", { className: "muted", textContent: "Nothing here." }));
    for (const item of items) {
      const box = el("div", { className: "item" });
      box.append(el("span", { className: "badge", textContent: STATE_LABEL[item.state] ?? item.state }), el("span", { textContent: item.text }));
      for (const f of item.flags) box.append(el("div", { className: "flag", textContent: `⚠ ${f}` }));
      const det = el("details", {}, el("summary", { textContent: `Source (${item.refs.length})` }));
      for (const ref of item.refs) {
        const s = data.sources[ref];
        const meta = [ref, s?.kind === "prose" ? "relief staff log" : "system event", s?.at ?? (s?.shiftMorning ? `shift ending ${s.shiftMorning}` : "")]
          .filter(Boolean)
          .join(" · ");
        det.append(el("div", { className: "source" }, el("span", { className: "meta", textContent: meta }), el("span", { textContent: s ? s.text : "(source missing)" })));
      }
      box.append(det);
      sec.append(box);
    }
    out.append(sec);
  }
}

async function generate() {
  const morningDate = $("morning").value;
  if (!morningDate) return showStatus("error", "Pick a morning first.");
  $("go").disabled = true;
  showStatus("loading", `Generating the handover for ${morningDate}… this can take up to a minute.`);
  try {
    const feed = await loadSample();
    const res = await fetch("/handover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hotel: feed.hotel, events: feed.events, proseText: feed.proseText, morningDate }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error ? `${data.error} (HTTP ${res.status}, request ${data.requestId ?? "?"})` : `HTTP ${res.status}`);
    showStatus(null);
    render(data);
  } catch (err) {
    $("out").replaceChildren();
    $("warnings").replaceChildren();
    $("warnings").className = "";
    showStatus("error", `Failed: ${err.message}`, generate);
  } finally {
    $("go").disabled = false;
  }
}

$("go").addEventListener("click", generate);
