(() => {
"use strict";
/* =====================================================================
   Rodinný kvíz – televize + moderátor + hráči, propojení přes MQTT.
   Zprávy jsou šifrované klíčem místnosti (AES-GCM), server vidí jen šum.
   ===================================================================== */
const $ = id => document.getElementById(id), app = $("app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt", "wss://test.mosquitto.org:8081"];
const BOV = new URLSearchParams(location.search).get("b");
const BASE = location.origin + location.pathname + location.search;
const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
const te = new TextEncoder(), td = new TextDecoder();
const LS = { get(k) { try { return JSON.parse(localStorage.getItem(k)) } catch (e) { return null } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } } };
const fmt = v => typeof v === "number" ? v.toLocaleString("cs-CZ", { maximumFractionDigits: 2 }) : esc(v);
const num = v => { const x = parseFloat(String(v).replace(/\s/g, "").replace(",", ".")); return isFinite(x) ? x : null };
const ABCD = "ABCDEF";

/* ---------- šifrování a spojení ---------- */
async function mkKey(secret) {
  const h = await crypto.subtle.digest("SHA-256", te.encode("rk26|" + secret));
  const key = await crypto.subtle.importKey("raw", h, "AES-GCM", false, ["encrypt", "decrypt"]);
  const t = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode("topic|" + secret)));
  return { key, topic: "rk26/" + [...t.slice(0, 10)].map(b => b.toString(16).padStart(2, "0")).join("") };
}
const b64 = u => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s) };
const ub64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function connectBroker(b) {
  return new Promise((res, rej) => {
    const c = mqtt.connect(BOV || BROKERS[b], { clientId: "rk" + rnd(6), clean: true, reconnectPeriod: 2000, connectTimeout: 7000, keepalive: 20 });
    let done = false;
    c.once("connect", () => { done = true; res(c) });
    setTimeout(() => { if (!done) { try { c.end(true) } catch (e) { } rej(new Error("broker")) } }, 8000);
  });
}
async function anyBroker() {
  for (let b = 0; b < (BOV ? 1 : BROKERS.length); b++) { try { const c = await connectBroker(b); c.end(true); return b } catch (e) { } }
  throw new Error("Žádný server není dostupný");
}
async function openBus(secret, b) {
  const { key, topic } = await mkKey(secret);
  const c = await connectBroker(b), hs = {};
  c.on("message", async (tp, payload) => {
    const sub = tp.slice(topic.length + 1); if (!hs[sub]) return;
    try { const u = ub64(payload.toString()); const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key, u.slice(12)); hs[sub](JSON.parse(td.decode(pt))) } catch (e) { }
  });
  c.on("connect", () => Object.keys(hs).forEach(s => c.subscribe(topic + "/" + s, { qos: 1 })));
  return {
    on(sub, fn) { hs[sub] = fn; c.subscribe(topic + "/" + sub, { qos: 1 }) },
    async pub(sub, obj, retain) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, te.encode(JSON.stringify(obj))));
      const m = new Uint8Array(12 + ct.length); m.set(iv); m.set(ct, 12);
      c.publish(topic + "/" + sub, b64(m), { qos: sub === "s" ? 0 : 1, retain: !!retain });
    },
    get ok() { return c.connected }, end() { try { c.end(true) } catch (e) { } }
  };
}
function qrSvg(url) { const q = qrcode(0, "M"); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }) }

/* ---------- pyramida ---------- */
const ROWS = 6, N = 21, R = 50, W = Math.sqrt(3) * R, RC = [];
for (let r = 0; r < ROWS; r++) for (let i = 0; i <= r; i++) RC.push([r, i]);
const idx = (r, i) => r * (r + 1) / 2 + i;
const nb = k => { const [r, i] = RC[k]; return [[r, i - 1], [r, i + 1], [r - 1, i - 1], [r - 1, i], [r + 1, i], [r + 1, i + 1]].filter(([a, b]) => a >= 0 && a < ROWS && b >= 0 && b <= a).map(([a, b]) => idx(a, b)) };
function wins(cells, t) {
  const seen = new Set();
  for (let k = 0; k < N; k++) {
    if (cells[k] !== t || seen.has(k)) continue;
    let L = 0, Rr = 0, B = 0; const st = [k]; seen.add(k);
    while (st.length) { const c = st.pop(), [r, i] = RC[c]; if (i === 0) L = 1; if (i === r) Rr = 1; if (r === ROWS - 1) B = 1; for (const n of nb(c)) if (cells[n] === t && !seen.has(n)) { seen.add(n); st.push(n) } }
    if (L && Rr && B) return true;
  }
  return false;
}
const hexPts = (x, y, r) => [0, 1, 2, 3, 4, 5].map(j => { const a = Math.PI / 180 * (60 * j - 90); return (x + r * Math.cos(a)).toFixed(1) + "," + (y + r * Math.sin(a)).toFixed(1) }).join(" ");
const cls = v => v === 0 ? "a" : v === 1 ? "b" : v === "x" ? "x" : "0";
function pyrSVG(p, sel, act) {
  let g = "";
  RC.forEach(([r, i], k) => {
    const x = (i - r / 2) * W, y = r * 75, cur = p.cur && p.cur.k === k && p.cur.stage !== "done";
    g += `<g class="cell c${cls(p.cells[k])}${k === sel || cur ? " on" : ""}"${act ? ` data-act="sel" data-k="${k}"` : ""}><polygon points="${hexPts(x, y, R - 2)}"/><text x="${x.toFixed(1)}" y="${y + 13}">${k + 1}</text></g>`;
  });
  return `<svg viewBox="-270 -58 540 491" role="img" aria-label="Herní pyramida">${g}</svg>`;
}

/* ---------- zvuk a časomíra ---------- */
let AC = null;
function beep(f, d, type = "sine", v = .2, when = 0) { if (!AC) return; try { const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + when; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + .05) } catch (e) { } }
const SND = { ok: () => [660, 880, 1320].forEach((f, j) => beep(f, .25, "triangle", .22, j * .11)), bad: () => { beep(150, .7, "sawtooth", .14); beep(110, .7, "sawtooth", .12) }, tick: () => beep(1000, .06, "square", .07), end: () => beep(220, .9, "square", .12), open: () => beep(520, .15, "sine", .18), show: () => [392, 523].forEach((f, j) => beep(f, .2, "triangle", .2, j * .12)), win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, j) => beep(f, .4, "triangle", .22, j * .16)) };
const T = { id: -1, end: 0, total: 1, last: 99, done: true, sound: false };
function syncTimer(t) { if (!t) return; if (t.id !== T.id) { T.id = t.id; T.total = t.sec || 1; T.end = t.sec ? performance.now() + t.tl * 1000 : 0; T.last = 99; T.done = !t.sec } }
setInterval(() => {
  const rem = T.end ? Math.max(0, (T.end - performance.now()) / 1000) : 0, pct = T.end ? rem / T.total * 100 : 0;
  document.querySelectorAll(".tbarw i").forEach(e => { e.style.width = pct + "%"; e.style.background = rem <= 5 ? "var(--bad)" : "var(--gold)" });
  document.querySelectorAll(".tnum").forEach(e => e.textContent = T.end ? Math.ceil(rem) + " s" : "");
  if (T.sound && T.end && !T.done) { const s = Math.ceil(rem); if (s <= 3 && s > 0 && s < T.last) { T.last = s; SND.tick() } if (rem <= 0) { T.done = true; SND.end() } }
}, 100);

/* ---------- společné vykreslení odpovědí ---------- */
const DIR = { up: "VÍC", down: "MÍŇ" };
function ansText(q, v) {
  if (v == null) return "–";
  if (q.t === "abcd") return ABCD[v] + " – " + esc(q.o[v]);
  if (q.t === "order") return v.map(esc).join(" › ");
  if (q.t === "hilo" && DIR[v]) return DIR[v];
  if (typeof v === "number") return fmt(v) + (q.unit ? " " + esc(q.unit) : "");
  return esc(v);
}
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;

/* =====================================================================
   ÚVOD
   ===================================================================== */
function runStart() {
  const demo = { cells: [0, 1, 0, null, 1, 0, null, 1, null, 0, 1, null, null, null, 0, null, null, null, 1, null, null], cur: null };
  app.innerHTML = `<div class="start"><div class="in"><div class="logo">${pyrSVG(demo, -1, false)}</div><h1>Rodinný kvíz</h1><p>Televize ukazuje hru, moderátor ji řídí z mobilu, hráči odpovídají na svých telefonech.</p>
  <div class="roles"><a class="tv" href="#tv"><b>Tohle je televize</b><span>Ukáže QR kód, kterým ji moderátor připojí ke hře.</span></a>
  <a class="md" href="#m"><b>Jsem moderátor</b><span>Jen pokud televizi nejde připojit kódem. Jinak naskenuj QR kód z televize.</span></a></div>
  <p>Hráči se připojují QR kódem z televize.</p></div></div>`;
}

/* =====================================================================
   TELEVIZE
   ===================================================================== */
async function runTV(arg) {
  T.sound = true;
  const shell = inner => `<div class="tv">${inner}<div id="conn"></div></div>`;
  if (!arg) {
    app.innerHTML = shell(`<div></div><div class="stage pair"><div><h1>Připojuji televizi…</h1></div></div>`);
    let b; try { b = await anyBroker() } catch (e) { app.innerHTML = shell(`<div></div><div class="stage pair"><div><h1>Nejde se připojit k internetu</h1><p>Zkontrolujte připojení televize a načtěte stránku znovu.</p></div></div>`); return }
    const tvid = rnd(10), bus = await openBus(tvid, b);
    bus.on("pair", m => { if (m && m.room) { location.hash = "tv=" + m.room + "." + m.b } });
    app.innerHTML = shell(`<div></div><div class="stage pair"><div><h1>Připojte televizi ke hře</h1><p>Moderátor naskenuje tento kód fotoaparátem mobilu.</p></div><div class="qr" data-url="${esc(BASE + "#pair=" + tvid + "." + b)}">${qrSvg(BASE + "#pair=" + tvid + "." + b)}</div><p>Hráči se připojí až potom, dalším kódem.</p></div>`);
    return;
  }
  const [secret, bs] = arg.split("."), b = +bs || 0;
  let st = null, lastN = -1, sid = null, lastFx = -1, started = false, lastAt = 0;
  const pLink = BASE + "#p=" + secret + "." + b, mLink = BASE + "#m=" + secret + "." + b;
  const codes = big => `<div class="codes${big ? " big" : ""}"><div><div class="qr" data-url="${esc(pLink)}">${qrSvg(pLink)}</div><div class="qcap">Hráči</div></div><div><div class="qr" data-url="${esc(mLink)}">${qrSvg(mLink)}</div><div class="qcap">Moderátor</div></div></div>`;
  app.innerHTML = shell(`<div class="tbar" id="tb"></div><div class="stage" id="stg"></div><div class="over hide" id="cod"><div><h1 style="font-size:4vw">Připojení ke hře</h1>${codes(true)}<p>Zavřete kliknutím nebo tlačítkem OK.</p></div></div><div class="over" id="go"><div><h1>Rodinný kvíz</h1><p id="got">Připojuji…</p><button id="gob">Spustit na celou obrazovku</button></div></div>`);
  $("gob").onclick = () => { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); AC.resume() } catch (e) { } try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => { }) } catch (e) { } started = true; $("go").classList.add("hide") };
  $("gob").focus();
  const tog = () => { if (started) $("cod").classList.toggle("hide") };
  document.addEventListener("click", e => { if (!e.target.closest("#gob")) tog() });
  document.addEventListener("keydown", e => { if (e.key === "Enter" && started && document.activeElement !== $("gob")) tog() });
  let bus; try { bus = await openBus(secret, b) } catch (e) { $("got").textContent = "Nejde se připojit. Načtěte stránku znovu."; return }
  $("got").textContent = "Čekám na moderátora…";
  bus.on("s", m => { if (m.sid !== sid) { sid = m.sid; lastN = -1 } if (m.n < lastN) return; lastN = m.n; st = m; lastAt = Date.now(); $("got").textContent = "Připraveno. Stiskněte tlačítko a hrajeme."; draw() });
  setInterval(() => { bus.pub("a", { k: "hi", r: "tv" }); $("conn").textContent = "Kódy pro připojení: klikněte nebo stiskněte OK · hra " + secret.slice(0, 4).toUpperCase() + (!bus.ok ? " · bez spojení…" : Date.now() - lastAt > 12000 ? " · čekám na moderátora" : "") }, 4000);
  $("conn").textContent = "Hra " + secret.slice(0, 4).toUpperCase();
  bus.pub("a", { k: "hi", r: "tv" });

  const chips = on => st.players.map((p, i) => `<div class="chip p${i}${on === i ? " on" : ""}${p.on ? "" : " off"}"><span class="sc">${p.score}</span>${esc(p.name)}</div>`).join("");
  const flakes = () => `<div class="snow">${Array.from({ length: 40 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-duration:${4 + (i % 5)}s;animation-delay:-${i % 7}s;opacity:${.4 + (i % 4) / 6}"></i>`).join("")}</div>`;
  let lastKey = "";
  function draw() {
    syncTimer(st.timer);
    if (st.fxId !== lastFx) { if (lastFx !== -1 && started && SND[st.fx]) SND[st.fx](); lastFx = st.fxId }
    const key = JSON.stringify([st.phase, st.players, st.pyr, st.q, st.stage, st.answered, st.ans, st.truth, st.gain, st.tip, st.link]);
    if (key === lastKey) return; lastKey = key;
    const tb = $("tb"), sg = $("stg");
    if (st.phase === "lobby") {
      tb.innerHTML = ""; sg.className = "stage lobby";
      sg.innerHTML = `<div><h1>${esc(st.title)}</h1><p>Naskenujte kód mobilem a vyberte, za koho hrajete.</p><div class="who">${chips(-1)}</div></div>${codes(false)}`;
    } else if (st.phase === "pyr") {
      const p = st.pyr, c = p.cur;
      tb.innerHTML = `${chips(p.turn)}<h2>Pyramida</h2>`; sg.className = "stage";
      let h = pyrSVG(p, -1, false);
      if (c) {
        const who = c.stage === "steal" ? "Šance pro soupeře: " : c.stage === "done" ? "" : "Odpovídá: ";
        h += `<div id="qbox" class="${c.stage === "done" ? "" : c.team ? "pb" : "pa"}"><div class="meta"><span>Pole ${c.k + 1}${c.yn ? " · ano, nebo ne?" : ""}</span><span>${c.stage === "done" ? esc(c.res || "") : who + "<b>" + esc(st.players[c.team].name) + "</b>"} <span class="tnum"></span></span></div><div class="qt">${esc(c.q)}</div>${c.a ? `<div class="ansl">${esc(c.a)}</div>` : ""}${c.stage !== "done" ? '<div class="tbarw"><i></i></div>' : ""}</div>`;
      }
      if (p.win !== null && (!c || c.stage === "done")) h += `<div class="over">${flakes()}<div><h1>${esc(st.players[p.win].name)} vítězí!</h1><p>Spojili všechny tři strany pyramidy.</p></div></div>`;
      sg.innerHTML = h;
    } else if (st.phase === "q") {
      const q = st.q, P = st.players, ask = st.stage === "ask", tr = st.stage === "truth";
      tb.innerHTML = `${chips(-1)}`; sg.className = "stage quiz" + (q.q.length > 90 ? " small" : "");
      const meta = `<div class="meta"><span>${esc(q.part)} · ${q.ii + 1}/${q.of}${q.scored ? "" : " · bez bodů"}</span><span class="tnum"></span></div>`;
      const gain = i => tr && st.gain && st.gain[i] ? `+${st.gain[i]} b` : "";
      let body = "", foot = "";
      if (ask) {
        if (q.t === "abcd") body = `<div class="opts">${q.o.map((o, i) => `<div class="opt"><span class="l">${ABCD[i]}</span><span>${esc(o)}</span></div>`).join("")}</div>`;
        else if (q.t === "hilo") body = `<div class="cols"><div class="col p${q.tipper}"><h3>${esc(P[q.tipper].name)} tipuje</h3><div class="big">${st.tip != null ? fmt(st.tip) + `<small>${esc(q.unit || "")}</small>` : "?"}</div><div class="pts"></div></div><div class="col avg"><h3>Ostatní</h3><div class="big txt">${st.tip != null ? "Je to víc,<br>nebo míň?" : "čekají na tip"}</div><div class="pts"></div></div></div>`;
        else body = `<div></div>`;
        foot = `<div class="wait">${P.map((p, i) => `<span class="w p${i}${st.answered[i] ? " in" : ""}">${esc(p.name)}</span>`).join("")}</div><div class="tbarw"><i></i></div>`;
      } else if (q.t === "abcd") {
        body = `<div class="opts">${q.o.map((o, i) => `<div class="opt${tr && st.truth === i ? " right" : tr && st.truth != null ? " dim" : ""}"><span class="l">${ABCD[i]}</span><span>${esc(o)}</span><span class="pp">${P.map((p, j) => st.ans[j] === i ? `<span class="tag p${j}">${esc(p.name)}${gain(j) ? " " + gain(j) : ""}</span>` : "").join("")}</span></div>`).join("")}</div>`;
      } else if (q.t === "order") {
        const items = q.items, lists = P.map((_, i) => Array.isArray(st.ans[i]) ? st.ans[i] : null), have = lists.filter(Boolean);
        const ol = (l, mark) => `<ol>${l.map((x, j) => `<li class="${mark && tr && st.truth && st.truth[j] === x ? "hit" : ""}"><b>${j + 1}.</b><span>${esc(x)}</span></li>`).join("")}</ol>`;
        let cols = P.map((p, i) => `<div class="col p${i}"><h3>${esc(p.name)}</h3>${lists[i] ? ol(lists[i], true) : '<div class="big txt">–</div>'}<div class="pts">${gain(i)}</div></div>`).join("");
        if (have.length > 1) { const rk = items.map(x => [x, avg(have.map(l => l.indexOf(x)))]).sort((a, b) => a[1] - b[1]).map(x => x[0]); cols += `<div class="col avg"><h3>Rodinný názor</h3>${ol(rk, false)}<div class="pts"></div></div>` }
        if (tr && st.truth) cols += `<div class="col truth"><h3>Správně</h3>${ol(st.truth, false)}<div class="pts"></div></div>`;
        body = `<div class="cols">${cols}</div>`;
      } else {
        const isN = q.t === "num", nums = P.map((_, i) => typeof st.ans[i] === "number" ? st.ans[i] : null), have = nums.filter(x => x !== null);
        let best = null; if (tr && isN && typeof st.truth === "number" && have.length) best = Math.min(...have.map(x => Math.abs(x - st.truth)));
        let cols = P.map((p, i) => { const v = st.ans[i], txt = typeof v !== "number"; return `<div class="col p${i}${best !== null && nums[i] !== null && Math.abs(nums[i] - st.truth) === best ? " win" : ""}${tr && !isN && st.gain && st.gain[i] ? " win" : ""}"><h3>${esc(p.name)}</h3><div class="big${txt ? " txt" : ""}">${v == null ? "–" : txt ? esc(DIR[v] || v) : fmt(v) + `<small>${esc(q.unit || "")}</small>`}</div><div class="pts">${gain(i)}</div></div>` }).join("");
        if (isN && have.length > 1) cols += `<div class="col avg"><h3>Průměr rodiny</h3><div class="big">${fmt(Math.round(avg(have) * 10) / 10)}<small>${esc(q.unit || "")}</small></div><div class="pts"></div></div>`;
        if (tr && st.truth != null) cols += `<div class="col truth"><h3>Správně</h3><div class="big${typeof st.truth === "number" ? "" : " txt"}">${typeof st.truth === "number" ? fmt(st.truth) + `<small>${esc(q.unit || "")}</small>` : esc(st.truth)}</div><div class="pts"></div></div>`;
        body = `<div class="cols">${cols}</div>`;
      }
      sg.innerHTML = `<div>${meta}<div class="qt">${esc(q.q)}</div></div>${body}<div style="display:grid;gap:1.4vh">${foot}</div>`;
    } else {
      const P = st.players, mx = Math.max(1, ...P.map(p => p.score)), top = Math.max(...P.map(p => p.score));
      tb.innerHTML = `<h2>${st.phase === "end" ? "Konečné pořadí" : "Průběžné skóre"}</h2>`; sg.className = "stage board";
      sg.innerHTML = P.map((p, i) => [p, i]).sort((a, b) => b[0].score - a[0].score).map(([p, i]) => `<div class="row p${i}"><span>${esc(p.name)}${st.phase === "end" && p.score === top ? " 🏆" : ""}</span><div class="bar"><i style="width:${Math.max(4, p.score / mx * 100)}%">${p.score}</i></div></div>`).join("") + (st.phase === "end" ? flakes() : "");
    }
  }
}

/* =====================================================================
   MODERÁTOR
   ===================================================================== */
async function runMod(pair, join) {
  let M = LS.get("rk.mod"), data = LS.get("rk.data") || window.DEMO, bus = null, S, hist = [], QL = [], sel = null, mOrd = [], seen = {}, seenTV = 0, conn = "wait", ready = true;
  const cid = rnd(4);
  const P = () => S.players;
  function build() { QL = []; let h = 0; (data.rounds || []).forEach((r, ri) => r.items.forEach((it, ii) => QL.push({ ...it, ri, ii, of: r.items.length, part: r.name, scored: r.scored !== false && it.scored !== false && !(it.t === "order" && !it.a && r.scored === false), hi: it.t === "hilo" ? h++ : 0 }))) }
  const fresh = () => ({ sid: rnd(4), n: 0, title: data.title || "Rodinný kvíz", players: (data.teams || ["Tým 1", "Tým 2"]).map(n => ({ name: n, score: 0 })), phase: "lobby", part: "lobby", pyr: { cells: Array(N).fill(null), turn: 0, cur: null, win: null, un: 0, uy: 0 }, qi: -1, stage: "ask", ans: {}, truth: null, gain: null, tipper: 0, timer: { id: 0, sec: 0, end: 0 }, done: {}, fx: null, fxId: 0 });
  app.innerHTML = `<div class="ph"><div class="center"><h1>Připojuji…</h1></div></div>`;
  if (join) { const [jr, jb] = join.split("."); if (!M || M.room !== jr) { M = { room: jr, b: +jb || 0 }; ready = false } history.replaceState(null, "", location.pathname + location.search + "#m") }
  if (!M || !M.room) { let b; try { b = await anyBroker() } catch (e) { app.innerHTML = `<div class="ph"><div class="center"><h1>Nejde se připojit</h1><p class="note">Zkontroluj internet a načti stránku znovu.</p></div></div>`; return } M = { room: rnd(10), b }; }
  build(); S = M.S && M.S.players ? M.S : fresh(); hist = M.hist || []; S.rev = ready ? S.rev || 0 : -1;
  const reset = () => { const r = (S.rev || 0) + 1; S = fresh(); S.rev = r };
  const pubData = () => { if (bus) bus.pub("md", { cid, data }, true) };
  const save = () => LS.set("rk.mod", { room: M.room, b: M.b, S, hist: hist.slice(-25) });
  save();
  const link = BASE + "#p=" + M.room + "." + M.b, modLink = BASE + "#m=" + M.room + "." + M.b, tvLink = BASE + "#tv=" + M.room + "." + M.b;

  function pubState() {
    if (!bus || !ready) return; const now = Date.now(), q = S.phase === "q" ? QL[S.qi] : null, ask = S.stage === "ask";
    const pc = S.pyr.cur ? { ...S.pyr.cur } : null; if (pc && !pc.showA) delete pc.a;
    const st = { sid: S.sid, n: ++S.n, title: S.title, link, phase: S.phase, players: P().map((p, i) => ({ name: p.name, score: p.score, on: now - (seen[i] || 0) < 13000 })), pyr: { cells: S.pyr.cells, turn: S.pyr.turn, win: S.pyr.win, cur: pc }, timer: { id: S.timer.id, sec: S.timer.sec, tl: Math.max(0, (S.timer.end - now) / 1000) }, fx: S.fx, fxId: S.fxId };
    if (q) Object.assign(st, { q: { id: S.qi, t: q.t, q: q.q, o: q.o, items: q.items || data.names, unit: q.unit, part: q.part, ii: q.ii, of: q.of, scored: q.scored, tipper: S.tipper }, stage: S.stage, answered: P().map((_, i) => S.ans[i] != null), ans: ask ? {} : S.ans, tip: q.t === "hilo" ? S.ans[S.tipper] ?? null : null, truth: S.stage === "truth" ? S.truth : null, gain: S.stage === "truth" ? S.gain : null, names: data.names });
    bus.pub("s", st, true);
  }
  function commit() { S.rev = (S.rev || 0) + 1; save(); render(); pubState(); if (bus && ready) bus.pub("ms", { cid, rev: S.rev, S }, true) }
  function act(fn) { hist.push(JSON.stringify(S)); if (hist.length > 40) hist.shift(); fn(); commit() }
  const fx = t => { S.fx = t; S.fxId++ };
  const setTimer = sec => { S.timer = { id: S.timer.id + 1, sec, end: sec ? Date.now() + sec * 1000 : 0 } };

  /* --- pyramida --- */
  const deck = (k, u) => { const d = data[k] || []; if (!d.length) return ["(Chybí otázky)", ""]; const q = d[S.pyr[u] % d.length]; S.pyr[u]++; return q };
  function pOpen() { const p = S.pyr; if (sel === null || p.cells[sel] === 0 || p.cells[sel] === 1) return; const k = sel; sel = null; act(() => { const black = p.cells[k] === "x", q = black ? deck("yn", "uy") : deck("pyr", "un"); p.cur = { k, q: q[0], a: q[1], yn: black, stage: "ask", team: p.turn, showA: false }; setTimer(black ? 10 : 20); fx("open") }) }
  function pFinish() { const p = S.pyr, c = p.cur; c.stage = "done"; c.showA = true; p.turn = 1 - p.turn; setTimer(0); for (const t of [0, 1]) if (p.win === null && wins(p.cells, t)) { p.win = t; P()[t].score += 5; fx("win") } }
  const pGood = () => act(() => { const p = S.pyr, c = p.cur; p.cells[c.k] = c.team; c.res = P()[c.team].name + " berou pole"; fx("ok"); pFinish() });
  const pBad = () => act(() => { const p = S.pyr, c = p.cur; fx("bad"); if (c.yn) { p.cells[c.k] = 1 - c.team; c.res = "Pole získávají " + P()[1 - c.team].name; pFinish() } else if (c.stage === "ask") { c.stage = "steal"; c.team = 1 - c.team; setTimer(10) } else { p.cells[c.k] = "x"; c.res = "Pole zčernalo"; pFinish() } });

  /* --- kvíz --- */
  const DUR = { abcd: 25, who: 20, num: 40, hilo: 45, order: 75 };
  function startQ(i) { mOrd = []; act(() => { const q = QL[i]; S.phase = "q"; S.part = q.ri; S.qi = i; S.stage = "ask"; S.ans = {}; S.truth = q.a ?? null; S.gain = null; S.tipper = q.hi % P().length; setTimer(DUR[q.t] || 30); fx("open") }) }
  function score(q) {
    const g = P().map(() => 0), a = S.ans, t = S.truth; if (!q.scored || t == null) return g;
    if (q.t === "abcd" || q.t === "who") P().forEach((_, i) => { if (a[i] === t) g[i] = 2 });
    else if (q.t === "num") { const d = P().map((_, i) => typeof a[i] === "number" ? Math.abs(a[i] - t) : null), v = [...new Set(d.filter(x => x !== null))].sort((x, y) => x - y); P().forEach((_, i) => { if (d[i] === null) return; const r = v.indexOf(d[i]); if (r === 0) g[i] = 3; else if (r === 1 && P().length > 2) g[i] = 1; if (d[i] === 0) g[i] += 1 }) }
    else if (q.t === "order") P().forEach((_, i) => { if (Array.isArray(a[i])) g[i] = a[i].filter((x, j) => x === t[j]).length });
    else if (q.t === "hilo") { const tip = a[S.tipper]; if (typeof tip !== "number") return g; if (t === tip) g[S.tipper] = 3; else { const dir = t > tip ? "up" : "down"; let any = false; P().forEach((_, i) => { if (i !== S.tipper && a[i] === dir) { g[i] = 2; any = true } }); if (!any) g[S.tipper] = 2 } }
    return g;
  }
  const showAns = () => act(() => { S.stage = "answers"; setTimer(0); fx("show") });
  function setTruth(v) { act(() => { const q = QL[S.qi]; S.truth = v; S.stage = "truth"; S.gain = score(q); S.gain.forEach((x, i) => P()[i].score += x); S.done[S.qi] = 1; fx(v == null ? "show" : "ok") }) }
  function nextQ() { const i = S.qi + 1; if (QL[i] && QL[i].ri === QL[S.qi].ri) startQ(i); else act(() => { S.phase = "score"; S.part = "score" }) }

  /* --- vykreslení --- */
  function sheet(h) { const s = $("sheet"); s.innerHTML = `<div class="box">${h}</div>`; s.className = "sheet" }
  const closeSheet = () => { $("sheet").className = "sheet hide" };
  function render() {
    const ae = document.activeElement; if (ae && ae.tagName === "INPUT" && app.contains(ae) && ae.dataset.keep) return;
    const now = Date.now(), tvOn = now - seenTV < 13000, pOn = P().filter((_, i) => now - (seen[i] || 0) < 13000).length;
    const rounds = data.rounds || [];
    let h = `<div class="mtop"><span class="dot ${conn === "ok" ? (tvOn ? "ok" : "wait") : "none"}"></span><span>${conn !== "ok" ? "Bez spojení se serverem" : tvOn ? "Televize připojena" : "Televize nepřipojena"} · hráči ${pOn}/${P().length} · hra ${M.room.slice(0, 4).toUpperCase()}</span></div>
    <div class="scroll"><button data-act="part" data-k="lobby" class="${S.part === "lobby" ? "on" : ""}">Připojení</button><button data-act="part" data-k="pyr" class="${S.part === "pyr" ? "on" : ""}">Pyramida</button>${rounds.map((r, i) => `<button data-act="part" data-k="${i}" class="${S.part === i ? "on" : ""}">${esc(r.name)}</button>`).join("")}<button data-act="part" data-k="score" class="${S.part === "score" ? "on" : ""}">Skóre</button></div>`;
    if (S.part === "lobby") {
      h += `<div class="qc"><div class="q">1. Televize</div><p class="note">Na televizi otevři tuto stránku, zvol „Tohle je televize“ a kód z obrazovky naskenuj fotoaparátem tohoto mobilu.</p><div class="an"><small>Adresa pro televizi</small>${esc(location.host + location.pathname)}</div><button data-act="tvlink">Zkopírovat přímý odkaz pro televizi nebo notebook</button></div>
      <div class="qc"><div class="q">2. Hráči</div><p class="note">Kód pro hráče je na televizi. Můžeš ho ukázat i tady.</p><div class="al">${P().map((p, i) => `<div class="p${i}"><span>${esc(p.name)}</span><b>${now - (seen[i] || 0) < 13000 ? "připojen" : "čeká"}</b></div>`).join("")}</div><button data-act="qr">Ukázat kód pro hráče</button></div>
      <div class="qc"><div class="q">Když se ovladač ztratí</div><p class="note">Na televizi klikni nebo stiskni OK. Ukáže kódy pro hráče i pro moderátora. Kód „Moderátor“ otevře tenhle ovladač s rozehranou hrou na jakémkoli mobilu.</p><button data-act="mlink">Zkopírovat odkaz moderátora</button></div>
      <button class="prim" data-act="part" data-k="pyr">Začít pyramidou</button>`;
    } else if (S.part === "pyr") {
      const p = S.pyr, c = p.cur, tn = t => esc(P()[t].name);
      if (p.win !== null) h += `<div class="winm">Pyramidu vyhrávají ${tn(p.win)} (+5 bodů)</div>`;
      h += `<div class="turn p${p.turn}"><span class="sp">Na tahu: ${tn(p.turn)}</span><button data-act="pturn">Přepnout</button></div>`;
      if (c && c.stage !== "done") h += `<div class="qc" style="border-color:var(--${c.team ? "b" : "a"})"><div class="st"><span>Pole ${c.k + 1}${c.yn ? " · ano/ne" : ""} · ${c.stage === "steal" ? "šance pro soupeře: " : "odpovídá: "}${tn(c.team)}</span><span class="tnum"></span></div><div class="q">${esc(c.q)}</div><div class="an"><small>Správná odpověď</small>${esc(c.a)}</div><div class="tbarw"><i></i></div><div class="big2"><button class="bok" data-act="pok">Správně</button><button class="bbad" data-act="pbad">Špatně</button></div><div class="row"><button data-act="pshow">${c.showA ? "Skrýt odpověď na TV" : "Ukázat odpověď na TV"}</button><button data-act="ptimer">Znovu spustit čas</button></div><p class="note">${c.yn ? "Špatná odpověď na ano/ne dá pole soupeři." : c.stage === "ask" ? "Po „Špatně“ dostane šanci soupeř." : "Po „Špatně“ pole zčerná."}</p></div>`;
      else if (c) h += `<div class="qc"><div class="st"><span>${esc(c.res || "")}</span></div><div class="q">${esc(c.q)}</div><div class="an"><small>Odpověď</small>${esc(c.a)}</div><button class="prim" data-act="pclose">Další tah – ${tn(p.turn)}</button></div>`;
      else h += `<div class="bd">${pyrSVG(p, sel, true)}</div>${sel !== null && p.cells[sel] === "x" ? '<p class="note">Černé pole: padne otázka ano/ne.</p>' : ""}<button class="prim" data-act="popen" ${sel !== null ? "" : "disabled"}>${sel !== null ? "Otevřít pole " + (sel + 1) : "Vyber pole"}</button><button data-act="preset">Vynulovat pyramidu</button>`;
    } else if (S.part === "score") {
      h += `<div class="qc"><div class="q">Skóre</div><div class="al">${P().map((p, i) => `<div class="p${i}"><span>${esc(p.name)}</span><b>${p.score} b <button data-act="adj" data-k="${i}" style="min-height:32px;padding:2px 10px;margin-left:8px">±</button></b></div>`).join("")}</div></div><div class="row"><button data-act="showscore">Ukázat skóre na TV</button><button data-act="end">Vyhlásit konečné pořadí</button></div>`;
    } else {
      const inQ = S.phase === "q" && QL[S.qi] && QL[S.qi].ri === S.part, q = inQ ? QL[S.qi] : null;
      if (q) {
        const names = q.items || data.names, got = P().filter((_, i) => S.ans[i] != null).length;
        h += `<div class="qc"><div class="st"><span>${esc(q.part)} · ${q.ii + 1}/${q.of}${q.scored ? "" : " · bez bodů"}</span><span class="tnum"></span></div><div class="q">${esc(q.q)}</div>`;
        if (q.a != null) h += `<div class="an"><small>Správná odpověď</small>${ansText(q, q.a)}</div>`; else h += `<p class="note">${q.scored ? "Pravdu řekne někdo u stolu, zadáš ji po odhalení tipů." : "Bez správné odpovědi, jen k diskuzi."}</p>`;
        if (q.t === "hilo") h += `<p class="note">Tipuje ${esc(P()[S.tipper].name)}, ostatní volí víc/míň.</p>`;
        h += `<div class="al">${P().map((p, i) => `<div class="p${i}"><span>${esc(p.name)}</span><b>${S.ans[i] == null ? "…" : ansText(q, S.ans[i])}${S.stage === "truth" && S.gain && S.gain[i] ? " · +" + S.gain[i] : ""}</b></div>`).join("")}</div>`;
        if (S.stage === "ask") h += `<div class="tbarw"><i></i></div><button class="prim" data-act="showans">Odhalit odpovědi (${got}/${P().length})</button><button data-act="qtimer">Znovu spustit čas</button>`;
        else if (S.stage === "answers") {
          if (q.a != null) h += `<button class="prim" data-act="truthK">Ukázat správnou odpověď</button>`;
          else {
            if (q.t === "num" || q.t === "hilo") h += `<input id="tin" data-keep="1" inputmode="decimal" placeholder="Skutečné číslo"><button class="prim" data-act="truthN">Potvrdit správnou odpověď</button>`;
            else if (q.t === "who") h += `<div class="pool">${names.map(n => `<button data-act="truthW" data-k="${esc(n)}">${esc(n)}</button>`).join("")}</div>`;
            else if (q.t === "abcd") h += `<div class="pool">${q.o.map((o, i) => `<button data-act="truthA" data-k="${i}">${ABCD[i]} – ${esc(o)}</button>`).join("")}</div>`;
            else if (q.t === "order" && q.scored) h += `<p class="note">Správné pořadí: ťukej jména od prvního.</p><div class="ord">${names.map((_, j) => `<div class="slot"><b>${j + 1}.</b><span>${esc(mOrd[j] || "")}</span></div>`).join("")}</div><div class="pool">${names.filter(n => !mOrd.includes(n)).map(n => `<button data-act="mord" data-k="${esc(n)}">${esc(n)}</button>`).join("")}</div><div class="row"><button data-act="mordx">Smazat</button><button class="bok" data-act="truthO" ${mOrd.length === names.length ? "" : "disabled"}>Potvrdit pořadí</button></div>`;
            h += q.scored ? `<button data-act="truthX">Přeskočit bez bodů</button>` : `<button class="prim" data-act="truthX">Hotovo</button>`;
          }
        } else h += `<button class="prim" data-act="next">${QL[S.qi + 1] && QL[S.qi + 1].ri === q.ri ? "Další otázka" : "Konec kola – skóre"}</button>`;
        h += `</div>`;
      }
      h += `<div class="ql">${QL.map((x, i) => x.ri === S.part ? `<button data-act="startq" data-k="${i}" class="${S.done[i] ? "dn" : ""}"><i>${x.ii + 1}.</i><span>${esc(x.q)}</span></button>` : "").join("")}</div>`;
    }
    h += `<div class="foot"><button data-act="undo" ${hist.length ? "" : "disabled"}>Zpět</button><button data-act="set">Nastavení</button></div>`;
    app.innerHTML = `<div class="ph">${h}</div>`; syncTimer({ id: S.timer.id, sec: S.timer.sec, tl: Math.max(0, (S.timer.end - Date.now()) / 1000) });
  }

  document.addEventListener("click", e => {
    const el = e.target.closest("[data-act]"); if (!el || el.disabled) return; const a = el.dataset.act, k = el.dataset.k;
    const A = {
      part: () => { const v = isNaN(+k) ? k : +k; sel = null; act(() => { S.part = v; if (v === "lobby" || v === "pyr") S.phase = v }) },
      sel: () => { sel = +k; render() }, popen: pOpen, pok: pGood, pbad: pBad,
      pshow: () => act(() => { S.pyr.cur.showA = !S.pyr.cur.showA }), ptimer: () => act(() => setTimer(S.pyr.cur.yn || S.pyr.cur.stage === "steal" ? 10 : 20)),
      pclose: () => act(() => { S.pyr.cur = null }), pturn: () => act(() => { S.pyr.turn = 1 - S.pyr.turn }),
      preset: () => sheet(`<h3>Vynulovat pyramidu?</h3><div class="big2"><button class="bbad" data-act="presetY">Ano</button><button data-act="x">Zrušit</button></div>`),
      presetY: () => { closeSheet(); act(() => { const p = S.pyr; S.pyr = { cells: Array(N).fill(null), turn: 0, cur: null, win: null, un: p.un, uy: p.uy } }) },
      startq: () => startQ(+k), showans: showAns, qtimer: () => act(() => setTimer(DUR[QL[S.qi].t] || 30)),
      truthK: () => setTruth(QL[S.qi].a), truthN: () => { const v = num($("tin").value); if (v === null) { $("tin").focus(); return } $("tin").blur(); setTruth(v) },
      truthW: () => setTruth(k), truthA: () => setTruth(+k), truthO: () => { const v = mOrd.slice(); mOrd = []; setTruth(v) }, truthX: () => { setTruth(null) },
      mord: () => { mOrd.push(k); render() }, mordx: () => { mOrd = []; render() }, next: nextQ,
      showscore: () => act(() => { S.phase = "score" }), end: () => act(() => { S.phase = "end"; fx("win") }),
      adj: () => sheet(`<h3>Upravit body: ${esc(P()[+k].name)}</h3><div class="big2"><button class="bok" data-act="adjP" data-k="${k}">+1</button><button class="bbad" data-act="adjM" data-k="${k}">−1</button></div><button data-act="x">Hotovo</button>`),
      adjP: () => act(() => { P()[+k].score++ }), adjM: () => act(() => { P()[+k].score-- }),
      undo: () => { if (hist.length) { const n = S.n, r = S.rev; S = JSON.parse(hist.pop()); S.n = n; S.rev = r; sel = null; mOrd = []; commit() } },
      qr: () => sheet(`<h3>Kód pro hráče</h3><div class="qr">${qrSvg(link)}</div><button data-act="plink">Zkopírovat odkaz</button><button data-act="x">Zavřít</button>`),
      plink: () => { navigator.clipboard && navigator.clipboard.writeText(link).catch(() => { }); el.textContent = "Zkopírováno" },
      mlink: () => { navigator.clipboard && navigator.clipboard.writeText(modLink).catch(() => { }); el.textContent = "Zkopírováno" },
      tvlink: () => { navigator.clipboard && navigator.clipboard.writeText(tvLink).catch(() => { }); el.textContent = "Zkopírováno" },
      set: () => sheet(`<h3>Nastavení</h3><label>Hráči nebo týmy (2–5, první dva hrají pyramidu)${P().map((p, i) => `<input id="pn${i}" value="${esc(p.name)}" maxlength="24">`).join("")}</label><div class="row"><button data-act="padd" ${P().length < 5 ? "" : "disabled"}>Přidat hráče</button><button data-act="pdel" ${P().length > 2 ? "" : "disabled"}>Ubrat posledního</button></div><button class="bok" data-act="psave">Uložit jména</button>
        <label>Sada otázek: ${esc(data.title || "")} (${(data.pyr || []).length} do pyramidy, ${QL.length} v kolech)<input type="file" id="qf" accept=".json,application/json"></label><button data-act="qdemo">Vrátit ukázkové otázky</button>
        <button class="bbad" data-act="new">Nová hra (smaže skóre)</button><button data-act="x">Zavřít</button>`),
      psave: () => { const n = P().map((p, i) => ($("pn" + i).value.trim() || p.name)); closeSheet(); act(() => { n.forEach((x, i) => P()[i].name = x) }) },
      padd: () => { act(() => { P().push({ name: "Hráč " + (P().length + 1), score: 0 }) }); A.set() }, pdel: () => { act(() => { P().pop() }); A.set() },
      qdemo: () => { data = window.DEMO; try { localStorage.removeItem("rk.data") } catch (e) { } build(); hist = []; reset(); closeSheet(); commit(); pubData() },
      new: () => sheet(`<h3>Začít novou hru?</h3><p class="note">Smaže skóre, pyramidu i odehrané otázky.</p><div class="big2"><button class="bbad" data-act="newY">Ano</button><button data-act="x">Zrušit</button></div>`),
      newY: () => { closeSheet(); const names = P().map(p => p.name); hist = []; reset(); S.players = names.map(n => ({ name: n, score: 0 })); commit() },
      x: closeSheet
    };
    if (A[a]) A[a]();
  });
  document.addEventListener("change", e => {
    if (e.target.id !== "qf" || !e.target.files[0]) return;
    const fr = new FileReader(); fr.onload = () => { try { const d = JSON.parse(fr.result); if (!d.rounds && !d.pyr) throw 0; data = d; LS.set("rk.data", d); build(); hist = []; reset(); closeSheet(); commit(); pubData() } catch (err) { sheet(`<h3>Soubor se nepodařilo načíst</h3><p class="note">Nevypadá jako sada otázek pro tento kvíz.</p><button data-act="x">Zavřít</button>`) } }; fr.readAsText(e.target.files[0]);
  });

  render();
  try { bus = await openBus(M.room, M.b) } catch (e) { conn = "none"; render(); return }
  conn = "ok";
  bus.on("ms", m => { if (m.cid !== cid && m.S && m.S.players && m.rev > (S.rev ?? -1)) { const n = Math.max(S.n || 0, m.S.n || 0); S = m.S; S.rev = m.rev; S.n = n + 5; hist = []; sel = null; mOrd = []; ready = true; save(); render(); pubState() } });
  bus.on("md", m => { if (m.cid !== cid && m.data) { data = m.data; LS.set("rk.data", data); build(); render() } });
  if (!ready) setTimeout(() => { if (!ready) { ready = true; S.rev = 0; commit() } }, 3000); else { bus.pub("ms", { cid, rev: S.rev, S }, true); pubData() }
  bus.on("a", m => {
    if (m.k === "hi") { const was = m.r === "tv" ? Date.now() - seenTV < 13000 : Date.now() - (seen[m.p] || 0) < 13000; if (m.r === "tv") seenTV = Date.now(); else if (m.p >= 0 && m.p < P().length) seen[m.p] = Date.now(); if (!was) { render(); pubState() } return }
    if (m.k === "ans" && S.phase === "q" && S.stage === "ask" && m.qi === S.qi && m.p >= 0 && m.p < P().length) {
      const q = QL[S.qi]; let v = m.v;
      if (q.t === "hilo") { if (m.p === S.tipper) { if (typeof v !== "number") return } else if (!DIR[v] || S.ans[S.tipper] == null) return }
      else if (q.t === "num" && typeof v !== "number") return;
      S.ans[m.p] = v; seen[m.p] = Date.now(); commit();
    }
  });
  setInterval(() => { const c = bus.ok ? "ok" : "none"; if (c !== conn) { conn = c; render() } pubState() }, 3000);
  let lastOn = ""; setInterval(() => { const k = P().map((_, i) => Date.now() - (seen[i] || 0) < 13000).join() + (Date.now() - seenTV < 13000); if (k !== lastOn) { lastOn = k; render() } }, 2000);
  render(); pubState();

  if (pair) {
    const [tvid, tb] = pair.split(".");
    try { const pb = await openBus(tvid, +tb || 0); for (let i = 0; i < 4; i++) { pb.pub("pair", { room: M.room, b: M.b }); await new Promise(r => setTimeout(r, 1200)) } pb.end() } catch (e) { }
    history.replaceState(null, "", location.pathname + location.search + "#m");
  }
}

/* =====================================================================
   HRÁČ
   ===================================================================== */
async function runPlayer(arg) {
  const [secret, bs] = arg.split("."), b = +bs || 0, KEY = "rk.p." + secret;
  let me = LS.get(KEY), st = null, sid = null, lastN = -1, lastKey = "", my = { qi: -1, v: null, sent: false, at: 0 }, ord = [], bus;
  me = me && typeof me.i === "number" ? me.i : null;
  const wrap = h => { app.innerHTML = `<div class="ph pl">${h}</div>` };
  wrap(`<div class="center"><h1>Připojuji…</h1></div>`);
  try { bus = await openBus(secret, b) } catch (e) { wrap(`<div class="center"><h1>Nejde se připojit</h1><p class="note">Zkontrolujte internet a načtěte stránku znovu.</p></div>`); return }
  wrap(`<div class="center"><h1>Čekám na moderátora…</h1></div>`);
  const hi = () => { if (me !== null) bus.pub("a", { k: "hi", r: "p", p: me }) };
  const send = () => { my.sent = true; my.at = Date.now(); bus.pub("a", { k: "ans", p: me, qi: my.qi, v: my.v }); draw(true) };
  bus.on("s", m => { if (m.sid !== sid) { sid = m.sid; lastN = -1 } if (m.n < lastN) return; lastN = m.n; st = m; syncTimer(m.timer); if (st.phase === "q" && my.sent && st.stage === "ask" && st.q.id === my.qi && !st.answered[me] && Date.now() - my.at > 3500) { my.at = Date.now(); bus.pub("a", { k: "ans", p: me, qi: my.qi, v: my.v }) } draw() });
  setInterval(hi, 4000);

  function draw(force) {
    if (!st) return;
    if (me !== null && me >= st.players.length) me = null;
    if (st.phase === "q" && st.q.id !== my.qi) { my = { qi: st.q.id, v: null, sent: false, at: 0 }; ord = [] }
    const key = JSON.stringify([me, st.phase, st.q && st.q.id, st.stage, st.players.map(p => [p.name, p.score]), st.tip, st.pyr.turn, st.truth, me !== null && st.answered && st.answered[me]]);
    if (!force && key === lastKey) return; lastKey = key;
    if (me === null) { wrap(`<h1>${esc(st.title)}</h1><p class="note">Za koho hrajete?</p><div class="ch">${st.players.map((p, i) => `<button class="p${i}" data-pa="me" data-k="${i}" style="border-color:var(--pc)"><span class="l">${i + 1}</span><span>${esc(p.name)}</span></button>`).join("")}</div>`); return }
    const P = st.players, head = `<div class="me p${me}"><span class="sp">${esc(P[me].name)}</span><span class="sc">${P[me].score} b</span><button data-pa="chg">Změnit</button></div><p class="note">Hra ${secret.slice(0, 4).toUpperCase()}</p>`;
    let h = head;
    if (st.phase === "lobby") h += `<div class="center"><h1>Jste ve hře</h1><p class="note">Sledujte televizi, za chvíli začínáme.</p></div>`;
    else if (st.phase === "pyr") h += `<div class="center"><h1>Pyramida</h1><p class="note">Odpovídáte nahlas. Na tahu: <b>${esc(P[st.pyr.turn].name)}</b></p></div>`;
    else if (st.phase === "score" || st.phase === "end") h += `<div class="center"><h1>${P[me].score} bodů</h1><p class="note">Pořadí je na televizi.</p></div>`;
    else {
      const q = st.q, names = q.items || st.names || [];
      h += `<p class="note">${esc(q.part)} · ${q.ii + 1}/${q.of} <span class="tnum"></span></p><div class="pq">${esc(q.q)}</div>`;
      if (st.stage === "ask") {
        h += `<div class="tbarw"><i></i></div>`;
        if (my.sent) h += `<div class="okmsg">${st.answered[me] ? "Odpověď přijata" : "Odesílám…"}: ${ansText(q, my.v)}</div><button data-pa="edit">Změnit odpověď</button>`;
        else if (q.t === "abcd") h += `<div class="ch">${q.o.map((o, i) => `<button data-pa="pick" data-k="${i}"><span class="l">${ABCD[i]}</span><span>${esc(o)}</span></button>`).join("")}</div>`;
        else if (q.t === "who") h += `<div class="ch">${names.map(n => `<button data-pa="pickS" data-k="${esc(n)}"><span class="l">›</span><span>${esc(n)}</span></button>`).join("")}</div>`;
        else if (q.t === "num" || (q.t === "hilo" && q.tipper === me)) h += `${q.t === "hilo" ? '<p class="note">Tipujete vy. Soupeři pak řeknou, jestli je pravda víc, nebo míň.</p>' : ""}<input class="numin" id="nin" inputmode="decimal" placeholder="${esc(q.unit || "číslo")}"><button class="prim" data-pa="num">Odeslat tip</button>`;
        else if (q.t === "hilo") h += st.tip == null ? `<div class="center"><p class="note">${esc(P[q.tipper].name)} právě tipuje…</p></div>` : `<div class="center"><p class="note">Tip soupeře</p><h1>${fmt(st.tip)} ${esc(q.unit || "")}</h1><p class="note">Je skutečnost víc, nebo míň?</p></div><div class="ch two"><button data-pa="pickS" data-k="up">VÍC</button><button data-pa="pickS" data-k="down">MÍŇ</button></div>`;
        else if (q.t === "order") h += `<p class="note">Ťukejte jména v pořadí od prvního.</p><div class="ord">${names.map((_, j) => `<div class="slot"><b>${j + 1}.</b><span>${esc(ord[j] || "")}</span></div>`).join("")}</div><div class="pool">${names.filter(n => !ord.includes(n)).map(n => `<button data-pa="ord" data-k="${esc(n)}">${esc(n)}</button>`).join("")}</div><div class="row"><button data-pa="ordx">Smazat</button><button class="bok" data-pa="ordok" ${ord.length === names.length ? "" : "disabled"}>Odeslat pořadí</button></div>`;
      } else {
        const g = st.stage === "truth" && st.gain ? st.gain[me] : null;
        h += `<div class="okmsg" style="background:var(--card)">Vaše odpověď: ${ansText(q, st.ans[me])}</div>`;
        if (st.stage === "truth") h += `<div class="center">${st.truth != null ? `<p class="note">Správně</p><h1>${ansText(q, st.truth)}</h1>` : ""}${q.scored && st.truth != null ? `<h1 style="color:var(--gold)">+${g || 0} b</h1>` : ""}</div>`;
        else h += `<div class="center"><p class="note">Odpovědi jsou na televizi.</p></div>`;
      }
    }
    wrap(h);
  }
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-pa]"); if (!el || el.disabled) return; const a = el.dataset.pa, k = el.dataset.k;
    if (a === "me") { me = +k; LS.set(KEY, { i: me }); hi(); draw(true) }
    else if (a === "chg") { me = null; draw(true) }
    else if (a === "pick") { my.v = +k; send() }
    else if (a === "pickS") { my.v = k; send() }
    else if (a === "num") { const v = num($("nin").value); if (v === null) { $("nin").focus(); return } my.v = v; send() }
    else if (a === "edit") { my.sent = false; ord = []; draw(true) }
    else if (a === "ord") { ord.push(k); draw(true) }
    else if (a === "ordx") { ord = []; draw(true) }
    else if (a === "ordok") { my.v = ord.slice(); send() }
  });
  hi();
}

/* ---------- směrování ---------- */
const h = location.hash.slice(1);
addEventListener("hashchange", () => location.reload());
if (!window.crypto || !crypto.subtle) app.innerHTML = `<div class="start"><div class="in"><h1>Tento prohlížeč nestačí</h1><p>Stránka potřebuje zabezpečené připojení (https) a novější prohlížeč.</p></div></div>`;
else if (h === "tv") runTV(null);
else if (h.startsWith("tv=")) runTV(h.slice(3));
else if (h === "m") runMod(null);
else if (h.startsWith("m=")) runMod(null, h.slice(2));
else if (h.startsWith("pair=")) runMod(h.slice(5));
else if (h.startsWith("p=")) runPlayer(h.slice(2));
else runStart();
})();
