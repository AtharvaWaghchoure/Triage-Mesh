const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const scenes = { capture: $("#sceneCapture"), run: $("#sceneRun"), refused: $("#sceneRefused") };
const led = $("#led"), ledTxt = $("#ledTxt");
let handout = { en: "", es: "", lang: "en" };

function show(name) {
  for (const k in scenes) scenes[k].hidden = k !== name;
  $("#screen").scrollTop = 0;
}
function setLed(state, txt) { led.className = "led led-" + state; ledTxt.textContent = txt; }

function countUp(el, to, ms = 800) {
  const from = Number(String(el.textContent).replace(/\D/g, "")) || 0;
  const t0 = performance.now();
  (function step(t) {
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))).toLocaleString();
    if (k < 1) requestAnimationFrame(step);
  })(t0);
}

function resetRun() {
  for (const id of ["bDeid", "bSdq", "bXfer", "bCard", "bHandout", "bAttest", "restart1"]) $("#" + id).hidden = true;
  $("#rawNote").innerHTML = ""; $("#redCount").textContent = "0"; $("#leak").textContent = "0 LEAKED";
  $("#sdqGrid").innerHTML = ""; $("#readout").innerHTML = "";
  for (const id of ["flagsSect", "rxSect", "dxSect"]) $("#" + id).hidden = true;
  $("#flags").innerHTML = ""; $("#rx").innerHTML = ""; $("#dx").innerHTML = "";
  $("#peerVal").textContent = "0"; $(".peer").classList.remove("live"); $("#peerSub").textContent = "no link";
  $("#bCard").removeAttribute("data-acuity");
  setLed("idle", "STANDBY");
}

function sdqRow(label, value) {
  if (value == null || (Array.isArray(value) && !value.length)) return "";
  let v;
  if (Array.isArray(value)) v = value.map((x) => `<span class="chip">${esc(x)}</span>`).join("");
  else if (typeof value === "object") v = Object.entries(value).map(([k, val]) => `<span class="chip">${esc(k)} ${esc(val)}</span>`).join("");
  else v = esc(value);
  return `<dt>${esc(label)}</dt><dd>${v}</dd>`;
}
function renderSdq(sdq) {
  const order = [["age_band", "age band"], ["sex", "sex"], ["chief_complaint", "complaint"],
    ["symptoms", "symptoms"], ["vitals", "vitals"], ["meds", "meds"], ["history", "history"],
    ["allergies", "allergies"], ["labs", "labs"]];
  $("#sdqGrid").innerHTML = order.map(([k, l]) => sdqRow(l, sdq[k])).join("");
}

const handlers = {
  node(e) { $("#unitId").textContent = "UNIT · " + e.unit; $("#footHub").textContent = "HUB " + e.hub.slice(0, 10); },
  "intake-start"(e) {
    show("run"); resetRun(); setLed("idle", "INTAKE");
    $("#bDeid").hidden = false; $("#rawNote").innerHTML = esc(e.raw);
  },
  redaction(e) {
    const html = $("#rawNote").innerHTML;
    const target = esc(e.value);
    const i = html.indexOf(target);
    if (i >= 0) $("#rawNote").innerHTML = html.slice(0, i) + `<span class="redact" title="${esc(e.type)}">${target}</span>` + html.slice(i + target.length);
    const c = $("#redCount"); c.textContent = String(Number(c.textContent) + 1);
    setTimeout(() => { const r = $("#rawNote .redact:not(.done)"); if (r) r.classList.add("done"); }, 260);
  },
  sdq(e) {
    $("#leak").textContent = e.leaked + " LEAKED";
    $("#bSdq").hidden = false; renderSdq(e.sdq);
  },
  grounding(e) { $("#xferCap").dataset.refs = e.refs.length; },
  delegating(e) {
    $("#bXfer").hidden = false; setLed("delegated", "DELEGATED");
    $(".peer").classList.add("live"); $("#peerSub").textContent = "SDQ + guideline text";
    countUp($("#peerVal"), e.peerBytes, 900);
    const refs = $("#xferCap").dataset.refs;
    $("#xferCap").textContent = `delegating completion to MedPsy-4B · grounded in ${refs || 3} guidelines`;
  },
  "intruder-attempt"(e) {
    const sc = $("#sceneRefused");
    sc.classList.add("pending"); sc.classList.remove("served-warn");
    $(".refused-stamp").textContent = "·····";
    $(".refused-h").textContent = "ATTEMPTING HANDSHAKE";
    $("#refusedSub").textContent = e.note || "contacting the Hub...";
    $(".refused-bytes").textContent = "UN-ROSTERED KEY · AWAITING FIREWALL VERDICT";
    setLed("delegated", "HANDSHAKE"); show("refused");
  },
  refused(e) {
    const sc = $("#sceneRefused");
    sc.classList.remove("pending");
    if (e.served) {
      sc.classList.add("served-warn");
      $(".refused-stamp").textContent = "SERVED";
      $(".refused-h").textContent = "FIREWALL OPEN";
      $(".refused-bytes").textContent = "STRANGER WAS SERVED · RESTART HUB IN ROSTER MODE";
      setLed("local", "OPEN");
    } else {
      sc.classList.remove("served-warn");
      $(".refused-stamp").textContent = "REJECTED";
      $(".refused-h").textContent = "HANDSHAKE REFUSED";
      $(".refused-bytes").textContent = (e.real ? "REAL FIREWALL · " : "") + "0 BYTES SERVED · MODEL NEVER INVOKED";
      setLed("refused", "REFUSED");
    }
    $("#refusedSub").textContent = e.reason; show("refused");
  },
  gen(e) {
    $("#xferCap").textContent = e.err ? ("delegation error: " + e.err) : ("MedPsy generating on the Hub - " + e.n + " tok");
  },
  token(e) {
    const ro = $("#readout");
    ro.querySelector(".caret")?.remove();
    ro.insertAdjacentText("beforeend", e.t);
    ro.insertAdjacentHTML("beforeend", '<span class="caret">█</span>');
    $("#bCard").hidden = false;
  },
  triage(e) {
    const r = e.result;
    $("#bCard").hidden = false; $("#bCard").dataset.acuity = r.acuity;
    $("#acuity").textContent = r.acuity.replace("_", " ").toUpperCase();
    $("#esc").innerHTML = r.escalate_to_human ? "ESCALATE<br>TO HUMAN" : "MANAGE<br>ON SITE";
    setTimeout(() => $("#readout").querySelector(".caret")?.remove(), 400);
    if (r.red_flags?.length) { $("#flagsSect").hidden = false; $("#flags").innerHTML = r.red_flags.map((f) => `<li>${esc(f)}</li>`).join(""); }
    if (r.drug_interactions?.length) { $("#rxSect").hidden = false; $("#rx").innerHTML = r.drug_interactions.map((d) => `<li><b>${esc(d.pair)}</b> · ${esc(d.severity)}. ${esc(d.note)}</li>`).join(""); }
    if (r.differentials?.length) { $("#dxSect").hidden = false; $("#dx").innerHTML = r.differentials.map((d) => `<li>${esc(d.condition)}<i>${esc(d.why)}</i></li>`).join(""); }
  },
  handout(e) {
    handout = { en: e.original, es: e.text, lang: "es" };
    $("#bHandout").hidden = false; $("#handoutTxt").textContent = e.text; $("#handoutLang").textContent = "ES";
  },
  attest(e) {
    $("#bAttest").hidden = false;
    $("#aCloud").textContent = e.cloudBytes + " bytes";
    $("#aPeer").textContent = e.peerBytes.toLocaleString() + " bytes · E2E";
    $("#aTier").textContent = e.tier.toUpperCase();
    $("#aHash").textContent = e.promptHash;
    countUp($("#peerVal"), e.peerBytes, 400);
  },
  done() { $("#restart1").hidden = false; },
  error(e) { $("#readout").textContent = "pipeline error: " + e.message; },
};

async function runCase(id, enrolled = true) {
  document.querySelectorAll(".case,.intruder,.cap-shot").forEach((b) => (b.style.pointerEvents = "none"));
  try {
    const res = await fetch("/api/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, enrolled }) });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        let ev; try { ev = JSON.parse(line); } catch { continue; }
        handlers[ev.ev]?.(ev);
      }
    }
  } finally {
    document.querySelectorAll(".case,.intruder,.cap-shot").forEach((b) => (b.style.pointerEvents = ""));
  }
}

// read aloud via the browser, no model needed for the standalone demo
function speak() {
  const btn = $("#speakBtn");
  if (speechSynthesis.speaking) { speechSynthesis.cancel(); btn.classList.remove("on"); return; }
  const u = new SpeechSynthesisUtterance(handout[handout.lang]);
  u.lang = handout.lang === "es" ? "es-ES" : "en-US"; u.rate = 0.95;
  u.onend = () => btn.classList.remove("on");
  btn.classList.add("on"); speechSynthesis.speak(u);
}
function toggleLang() {
  handout.lang = handout.lang === "es" ? "en" : "es";
  $("#handoutTxt").textContent = handout[handout.lang];
  $("#handoutLang").textContent = handout.lang.toUpperCase();
  $("#langBtn").textContent = handout.lang === "es" ? "ES ⇄ EN" : "EN ⇄ ES";
  if (speechSynthesis.speaking) { speechSynthesis.cancel(); $("#speakBtn").classList.remove("on"); }
}
function reset() { speechSynthesis.cancel(); show("capture"); }

document.querySelectorAll(".case").forEach((b) => b.addEventListener("click", () => runCase(b.dataset.id, true)));
$("#intruderBtn").addEventListener("click", () => runCase("chest-pain", false));
$("#fileIn").addEventListener("change", (e) => { if (e.target.files?.length) runCase("chest-pain", true); });
$("#speakBtn").addEventListener("click", speak);
$("#langBtn").addEventListener("click", toggleLang);
$("#restart1").addEventListener("click", reset);
$("#restart2").addEventListener("click", reset);
