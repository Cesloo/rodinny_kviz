(() => {
  "use strict";
  const $ = (id) => document.getElementById(id), app = $("app");
  const esc = (s) => String(s != null ? s : "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const VER = "25", ROOM = "klimkovice-rodinny-kviz-2026";
  let lastPlay = 0;
  const played = () => {
    lastPlay = Date.now();
  }, busy = () => Date.now() - lastPlay < 6e5;
  const awake = () => {
    let w = null;
    const go = async () => {
      try {
        if (navigator.wakeLock && document.visibilityState === "visible" && (!w || w.released)) w = await navigator.wakeLock.request("screen");
      } catch (e) {
      }
    };
    go();
    document.addEventListener("click", go);
    document.addEventListener("visibilitychange", go);
  };
  setTimeout(function chk() {
    fetch("version.txt?" + Date.now(), { cache: "no-store" }).then((r) => r.ok ? r.text() : "").then((t) => {
      t = t.trim();
      if (t && /^[0-9]+$/.test(t) && t !== VER && !busy()) {
        let at = 0;
        try {
          at = +sessionStorage.getItem("rk.up") || 0;
        } catch (e) {
        }
        if (new URLSearchParams(location.search).get("v") !== t || Date.now() - at > 6e4) {
          try {
            sessionStorage.setItem("rk.up", Date.now());
          } catch (e) {
            return;
          }
          location.replace(location.pathname + "?v=" + t + "&r=" + Date.now() + location.hash);
        }
      }
    }).catch(() => {
    });
    setTimeout(chk, 45e3);
  }, 4e3);
  const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt", "wss://test.mosquitto.org:8081"];
  const BOV = new URLSearchParams(location.search).get("b");
  const BASE = location.origin + location.pathname + (BOV ? location.search : "?v=" + VER);
  const rnd = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const te = new TextEncoder(), td = new TextDecoder();
  const LS = { get(k) {
    try {
      return JSON.parse(localStorage.getItem(k));
    } catch (e) {
      return null;
    }
  }, set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (e) {
    }
  } };
  const fmt = (v) => typeof v === "number" ? v.toLocaleString("cs-CZ", { maximumFractionDigits: 2 }) : esc(v);
  const num = (v) => {
    const x = parseFloat(String(v).replace(/\s/g, "").replace(",", "."));
    return isFinite(x) ? x : null;
  };
  const ABCD = "ABCDEF";
  async function mkKey(secret) {
    const h2 = await crypto.subtle.digest("SHA-256", te.encode("rk26|" + secret));
    const key = await crypto.subtle.importKey("raw", h2, "AES-GCM", false, ["encrypt", "decrypt"]);
    const t = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode("topic|" + secret)));
    return { key, topic: "rk26/" + [...t.slice(0, 10)].map((b) => b.toString(16).padStart(2, "0")).join("") };
  }
  const b64 = (u) => {
    let s = "";
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    return btoa(s);
  };
  const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const anyBroker = async () => 0;
  async function openBus(secret) {
    const { key, topic } = await mkKey(secret), hs = {}, had = /* @__PURE__ */ new Set();
    const cs = (BOV ? BOV.split(",") : BROKERS).map((u) => mqtt.connect(u, { clientId: "rk" + rnd(6), clean: true, reconnectPeriod: 3e3, connectTimeout: 8e3, keepalive: 20 }));
    cs.forEach((c) => {
      c.on("error", () => {
      });
      c.on("message", async (tp, payload) => {
        const sub = tp.slice(topic.length + 1);
        if (!hs[sub]) return;
        const p = payload.toString(), id = p.slice(0, 16);
        if (had.has(id)) return;
        had.add(id);
        if (had.size > 600) had.delete(had.values().next().value);
        try {
          const u = ub64(p);
          const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key, u.slice(12));
          hs[sub](JSON.parse(td.decode(pt)));
        } catch (e) {
        }
      });
      c.on("connect", () => Object.keys(hs).forEach((s) => c.subscribe(topic + "/" + s, { qos: 1 })));
    });
    await new Promise((res, rej) => {
      cs.forEach((c) => c.once("connect", res));
      setTimeout(() => rej(new Error("broker")), 12e3);
    });
    return {
      on(sub, fn) {
        hs[sub] = fn;
        cs.forEach((c) => {
          if (c.connected) c.subscribe(topic + "/" + sub, { qos: 1 });
        });
      },
      async pub(sub, obj, retain) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, te.encode(JSON.stringify(obj))));
        const m = new Uint8Array(12 + ct.length);
        m.set(iv);
        m.set(ct, 12);
        const out = b64(m);
        cs.forEach((c) => {
          if (c.connected) c.publish(topic + "/" + sub, out, { qos: sub === "s" ? 0 : 1, retain: false });
        });
      },
      get ok() {
        return cs.some((c) => c.connected);
      },
      get up() {
        return cs.filter((c) => c.connected).length;
      }
    };
  }
  async function famLoad(pw) {
    const r = await fetch("rodina.enc?" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error("soubor");
    const u = ub64((await r.text()).trim()), km = await crypto.subtle.importKey("raw", te.encode(pw.trim().toLowerCase()), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: u.slice(0, 16), iterations: 15e4, hash: "SHA-256" }, km, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(16, 28) }, key, u.slice(28))));
  }
  function qrSvg(url) {
    const q = qrcode(0, "M");
    q.addData(url);
    q.make();
    return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  }
  const R = 50, W = Math.sqrt(3) * R, GEO = {};
  function geo(rows) {
    if (!GEO[rows]) {
      const RC = [];
      for (let r = 0; r < rows; r++) for (let i = 0; i <= r; i++) RC.push([r, i]);
      GEO[rows] = { rows, RC, N: RC.length };
    }
    return GEO[rows];
  }
  const idx = (r, i) => r * (r + 1) / 2 + i;
  function wins(cells, t, rows) {
    const { RC, N } = geo(rows), seen = /* @__PURE__ */ new Set();
    const nb = (k) => {
      const [r, i] = RC[k];
      return [[r, i - 1], [r, i + 1], [r - 1, i - 1], [r - 1, i], [r + 1, i], [r + 1, i + 1]].filter(([a, b]) => a >= 0 && a < rows && b >= 0 && b <= a).map(([a, b]) => idx(a, b));
    };
    for (let k = 0; k < N; k++) {
      if (cells[k] !== t || seen.has(k)) continue;
      let L = 0, Rr = 0, B = 0;
      const st = [k];
      seen.add(k);
      while (st.length) {
        const c = st.pop(), [r, i] = RC[c];
        if (i === 0) L = 1;
        if (i === r) Rr = 1;
        if (r === rows - 1) B = 1;
        for (const n of nb(c)) if (cells[n] === t && !seen.has(n)) {
          seen.add(n);
          st.push(n);
        }
      }
      if (L && Rr && B) return true;
    }
    return false;
  }
  const hexPts = (x, y, r) => [0, 1, 2, 3, 4, 5].map((j) => {
    const a = Math.PI / 180 * (60 * j - 90);
    return (x + r * Math.cos(a)).toFixed(1) + "," + (y + r * Math.sin(a)).toFixed(1);
  }).join(" ");
  const cls = (v) => v === 0 ? "a" : v === 1 ? "b" : v === "x" ? "x" : "0";
  const LET = ["A", "B", "C", "Č", "D", "E", "F", "G", "H", "Ch", "I", "J", "K", "L", "M", "N", "O", "P", "R", "Ř", "S", "Š", "T", "U", "V", "W", "Z", "Ž"];
  const lab = (p, k) => p.m === 2 && p.rows === 7 ? LET[k] : k + 1;
  function pyrSVG(p, sel, act) {
    const rows = p.rows || 6, hw = rows * W / 2 + 10;
    let g = "";
    geo(rows).RC.forEach(([r, i], k) => {
      const x = (i - r / 2) * W, y = r * 75, cur = p.cur && p.cur.k === k && p.cur.stage !== "done";
      g += `<g class="cell c${cls(p.cells[k])}${k === sel ? " pick" : ""}${k === sel || cur ? " on" : ""}"${act ? ` data-act="sel" data-k="${k}"` : ""}><polygon points="${hexPts(x, y, R - 2)}"/><text x="${x.toFixed(1)}" y="${y + 13}">${lab(p, k)}</text></g>`;
    });
    return `<svg viewBox="${-hw} -58 ${2 * hw} ${(rows - 1) * 75 + 116}" role="img" aria-label="Herní pyramida">${g}</svg>`;
  }
  const joinCode = (room, b) => b + room.slice(0, 5).toUpperCase();
  const MATCH = ["1. semifinále", "2. semifinále", "Finále"];
  const CATS = ["Město", "Osobnost", "Pověst a zajímavost", "Zeměpis", "Voda a hory"];
  const OKR = [
    { n: "Bruntál", p: "20,120 110,40 200,60 230,150 200,250 110,270 40,220", c: [125, 160], q: [["Které horské lázně v Jeseníkách leží v okrese Bruntál?", "Karlova Studánka"], ["Který rodák z Úvalna prosadil v roce 1848 zrušení roboty?", "Hans Kudlich"], ["Kolik metrů měří Praděd, nejvyšší hora Moravy a Slezska?", "1491 m"], ["Jak se jmenuje největší přehrada v kraji, postavená na řece Moravici?", "Slezská Harta"], ["Které město na řece Opavě u polských hranic těžce zasáhla povodeň v září 2024?", "Krnov"]] },
    { n: "Opava", p: "200,60 300,40 380,90 370,170 300,200 230,150", c: [295, 120], q: [["Které město bylo historickým hlavním městem českého Slezska?", "Opava"], ["Který básník, autor Slezských písní, se narodil v Opavě?", "Petr Bezruč"], ["Která značka sušenek a oplatků nese latinské jméno Opavy?", "Opavia"], ["Jak se říká kraji kolem Hlučína, který do roku 1920 patřil Německu?", "Hlučínsko (Prajzská)"], ["Která řeka se v Opavě vlévá do řeky Opavy?", "Moravice"]] },
    { n: "Nový Jičín", p: "200,250 230,150 300,200 340,250 330,340 240,360 180,320", c: [262, 275], q: [["Jaký oděvní doplněk se v Novém Jičíně vyrábí už přes dvě stě let?", "Klobouky (Tonak)"], ["Který čtyřnásobný olympijský vítěz v běhu se narodil v Kopřivnici?", "Emil Zátopek"], ["Jak se jmenuje štramberská pochoutka z perníkového těsta, o které vypráví pověst o Tatarech?", "Štramberské uši"], ["Ve kterém okrese leží Bílovec, kde se narodili Martin a Markéta?", "V okrese Nový Jičín"], ["Která řeka protéká chráněnou krajinnou oblastí Poodří?", "Odra"]] },
    { n: "Ostrava-město", p: "300,200 370,170 420,200 410,260 340,250", c: [368, 220], q: [["Jak se jmenuje ostravská ulice proslulá bary a kluby?", "Stodolní"], ["Který tenista, vítěz osmi grandslamů ve dvouhře, se narodil v Ostravě?", "Ivan Lendl"], ["Jak se jmenuje ostravská halda, která uvnitř stále hoří?", "Halda Ema"], ["Do kterého okresu patří Klimkovice dnes a do kterého patřily dřív?", "Dnes Ostrava-město, dříve Nový Jičín"], ["Která řeka odděluje Moravskou Ostravu od Slezské?", "Ostravice"]] },
    { n: "Karviná", p: "370,170 380,90 470,110 520,180 470,240 420,200", c: [445, 165], q: [["Které lázně jsou součástí Karviné?", "Lázně Darkov"], ["Který tenista, dvojnásobný vítěz Davisova poháru, se narodil v Karviné?", "Radek Štěpánek"], ["Kterému karvinskému kostelu se kvůli poddolování říká česká Pisa?", "Kostelu svatého Petra z Alkantary"], ["Které hornické město, založené v roce 1955, je největší v okrese Karviná?", "Havířov"], ["Která řeka tvoří v Českém Těšíně státní hranici s Polskem?", "Olše"]] },
    { n: "Frýdek-Místek", p: "340,250 410,260 420,200 470,240 540,300 500,400 400,410 330,340", c: [430, 320], q: [["Která řeka odděluje Frýdek od Místku?", "Ostravice"], ["Která zpěvačka, populární v Česku i v Polsku, se narodila v Třinci?", "Ewa Farna"], ["Jak se jmenoval beskydský zbojník přezdívaný pán Lysé hory?", "Ondráš"], ["Která hora je nejvyšší v Moravskoslezských Beskydech?", "Lysá hora (1323 m)"], ["Jak se jmenuje přehrada na řece Ostravici v Beskydech?", "Šance"]] }
  ];
  const PRIZES = ["Čokoláda", "Nemusí mýt nádobí", "Výběr filmu na večer", "Poslední kousek cukroví", "Masáž zad od poraženého finalisty", "Snídaně do postele", "Sto korun", "Potlesk vestoje"];
  function mapSVG(m) {
    return `<svg viewBox="0 20 560 400" role="img" aria-label="Mapa okresů Moravskoslezského kraje">${OKR.map((o, i) => `<g class="okr${m.ok === i ? " on" : ""}${m.done && m.done[i] != null ? " dn" : ""}"><polygon points="${o.p}"/><text x="${o.c[0]}" y="${o.c[1]}">${esc(o.n.replace("-město", ""))}</text>${m.done && m.done[i] != null ? `<text x="${o.c[0]}" y="${o.c[1] + 24}" class="sc">${m.done[i]}/5</text>` : ""}</g>`).join("")}</svg>`;
  }
  function bracket(az, P) {
    const o = az.order || P.map((_, i) => i), four = P.length >= 4;
    return four ? [[o[0], o[1]], [o[2], o[3]], [az.win[0], az.win[1]]] : [null, null, [o[0], o[1]]];
  }
  let AC = null;
  let MX = null, VOL = 1, lastSnd = 0;
  function mix() {
    if (!AC) return null;
    if (!MX) {
      const out = AC.createGain(), cmp = AC.createDynamicsCompressor(), rev = AC.createConvolver(), wet = AC.createGain(), L = AC.sampleRate * 1.6 | 0, ir = AC.createBuffer(2, L, AC.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < L; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / L, 3.2);
      }
      rev.buffer = ir;
      wet.gain.value = 0.22;
      out.connect(cmp);
      out.connect(rev);
      rev.connect(wet);
      wet.connect(cmp);
      cmp.connect(AC.destination);
      const nb = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), nd = nb.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      MX = { out, noise: nb };
    }
    MX.out.gain.value = VOL;
    return MX;
  }
  function beep(f, d, type = "sine", v = 0.2, when = 0, to = 0) {
    const m = VOL && mix();
    if (!m) return;
    try {
      const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + when;
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
      g.gain.setValueAtTime(1e-4, t);
      g.gain.linearRampToValueAtTime(v, t + 8e-3);
      g.gain.exponentialRampToValueAtTime(8e-4, t + d);
      o.connect(g);
      g.connect(m.out);
      o.start(t);
      o.stop(t + d + 0.05);
    } catch (e) {
    }
  }
  function hiss(d, v, when, f0, f1, q = 1, type = "bandpass") {
    const m = VOL && mix();
    if (!m) return;
    try {
      const n = AC.createBufferSource(), fl = AC.createBiquadFilter(), g = AC.createGain(), t = AC.currentTime + when;
      n.buffer = m.noise;
      n.loop = true;
      fl.type = type;
      fl.Q.value = q;
      fl.frequency.setValueAtTime(f0, t);
      fl.frequency.exponentialRampToValueAtTime(f1, t + d);
      g.gain.setValueAtTime(1e-4, t);
      g.gain.linearRampToValueAtTime(v, t + d * 0.35);
      g.gain.exponentialRampToValueAtTime(8e-4, t + d);
      n.connect(fl);
      fl.connect(g);
      g.connect(m.out);
      n.start(t, Math.random());
      n.stop(t + d + 0.05);
    } catch (e) {
    }
  }
  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
  const bell = (n, when, v = 0.16, d = 0.9) => {
    beep(hz(n), d, "sine", v, when);
    beep(hz(n) * 2.01, d * 0.6, "sine", v * 0.35, when);
    beep(hz(n) * 3.98, d * 0.25, "sine", v * 0.18, when);
  };
  const jing = (when, v = 0.05) => hiss(0.09, v, when, 7800, 8600, 4);
  let opn = 0;
  const SND = {
    open: () => {
      const k = [0, 2, 4, -1, 5][opn++ % 5];
      hiss(0.4, 0.09, 0, 500, 5200, 1.4);
      [72, 76, 79, 84].forEach((n, j) => bell(n + k, 0.1 + j * 0.075, 0.12 - j * 0.012, 0.8));
    },
    pick: () => {
      bell(79, 0, 0.13, 0.35);
      bell(86, 0.06, 0.08, 0.4);
    },
    show: () => {
      hiss(0.5, 0.07, 0, 4200, 700, 1.4);
      [67, 71, 74, 79].forEach((n, j) => bell(n, 0.06 + j * 0.05, 0.1, 1.1));
    },
    sect: () => {
      [67, 72, 76, 74, 79].forEach((n, j) => bell(n, [0, 0.16, 0.32, 0.56, 0.72][j], 0.15, 1.2));
      [48, 55].forEach((n, j) => beep(hz(n), 0.7, "triangle", 0.13, j * 0.56));
      for (let j = 0; j < 8; j++) jing(j * 0.16, j % 2 ? 0.04 : 0.08);
    },
    match: () => {
      [67, 71, 74, 79, 83].forEach((n, j) => bell(n, j * 0.1, 0.13, 1));
      bell(67, 0.5, 0.1, 1.3);
      jing(0.4, 0.05);
      jing(0.5, 0.05);
    },
    steal: () => {
      bell(76, 0, 0.13, 0.35);
      bell(70, 0.16, 0.13, 0.5);
      hiss(0.3, 0.05, 0.1, 2500, 900, 1.5);
    },
    black: () => {
      beep(hz(55), 0.5, "sine", 0.16, 0, hz(48));
      bell(60, 0.12, 0.06, 0.6);
    },
    ok: () => {
      [72, 76, 79, 84].forEach((n, j) => bell(n, j * 0.08, 0.17, 0.7));
      jing(0.24, 0.08);
      jing(0.34, 0.06);
    },
    bad: () => {
      beep(hz(64), 0.28, "triangle", 0.13);
      beep(hz(60), 0.55, "triangle", 0.13, 0.22);
    },
    tick: () => {
      beep(1100, 0.05, "square", 0.05);
      beep(180, 0.08, "sine", 0.16);
    },
    end: () => {
      bell(72, 0, 0.13, 0.5);
      bell(67, 0.18, 0.13, 0.8);
    },
    pop: (i) => {
      bell([72, 74, 76, 79, 81][i % 5], 0, 0.13, 0.35);
      beep(260 + i * 30, 0.07, "sine", 0.16, 0, 520);
    },
    all: () => {
      [72, 76, 79].forEach((n) => bell(n, 0.25, 0.1, 1));
      bell(84, 0.4, 0.12, 1);
    },
    win: () => {
      [72, 76, 79, 76, 79, 84].forEach((n, j) => bell(n, [0, 0.14, 0.28, 0.5, 0.64, 0.82][j], 0.15, 1.1));
      [60, 67, 72].forEach((n) => beep(hz(n), 1.4, "triangle", 0.06, 0.82));
      [88, 91, 96].forEach((n, j) => bell(n, 1.05 + j * 0.09, 0.07, 1.2));
      for (let j = 0; j < 6; j++) jing(j * 0.16, 0.04);
    },
    final: () => {
      SND.win();
      [79, 84, 83, 86, 84, 88, 91].forEach((n, j) => bell(n, 1.9 + j * 0.17, 0.11, 1.3));
      [60, 64, 67, 72].forEach((n) => beep(hz(n), 1.6, "triangle", 0.05, 3));
    }
  };
  const T = { id: -1, end: 0, total: 1, last: 99, done: true, sound: false };
  function syncTimer(t) {
    if (!t) return;
    if (t.id !== T.id) {
      T.id = t.id;
      T.total = t.sec || 1;
      T.end = t.sec ? performance.now() + t.tl * 1e3 : 0;
      T.last = 99;
      T.done = !t.sec;
    }
  }
  setInterval(() => {
    const rem = T.end ? Math.max(0, (T.end - performance.now()) / 1e3) : 0, pct = T.end ? Math.min(100, rem / T.total * 100) : 0;
    document.querySelectorAll(".tbarw i").forEach((e) => {
      e.style.width = pct + "%";
      e.style.background = rem <= 5 ? "var(--bad)" : "var(--gold)";
    });
    document.querySelectorAll(".tnum").forEach((e) => e.textContent = T.end ? Math.ceil(Math.min(rem, T.total)) + " s" : "");
    if (T.sound && T.end && !T.done) {
      const s = Math.ceil(rem);
      if (s <= 5 && s > 0 && s < T.last) {
        T.last = s;
        SND.tick();
      }
      if (rem <= 0) {
        T.done = true;
        SND.end();
      }
    }
  }, 100);
  const RTC = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };
  const iceDone = (pc) => new Promise((res) => {
    if (pc.iceGatheringState === "complete") return res();
    const t = setTimeout(res, 2500);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        res();
      }
    });
  });
  const ttsCache = /* @__PURE__ */ new Map();
  let ttsAudio = null, voiceSrc = null;
  async function voiceGet(c, text) {
    const k = c.voice + "|" + text;
    if (ttsCache.has(k)) return ttsCache.get(k);
    const job = (async () => {
      const r = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + encodeURIComponent(c.voice) + "?output_format=mp3_44100_64", { method: "POST", headers: { "xi-api-key": c.key, "Content-Type": "application/json", "Accept": "audio/mpeg" }, body: JSON.stringify({ text, model_id: "eleven_multilingual_v2" }) });
      if (!r.ok) throw new Error("ElevenLabs odpověděl chybou " + r.status + (r.status === 401 ? " (špatný klíč, nebo došel kredit)" : r.status === 404 ? " (špatné ID hlasu)" : ""));
      return new Uint8Array(await r.arrayBuffer());
    })();
    ttsCache.set(k, job);
    job.catch(() => ttsCache.delete(k));
    return job;
  }
  function voiceStop() {
    try {
      if (voiceSrc) voiceSrc.stop();
    } catch (e) {
    }
    voiceSrc = null;
    if (ttsAudio) ttsAudio.pause();
  }
  async function voicePlayTV(u8) {
    if (!AC) return;
    const buf = await new Promise((res, rej) => AC.decodeAudioData(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.length), res, rej));
    voiceStop();
    const s = voiceSrc = AC.createBufferSource();
    s.buffer = buf;
    s.connect(AC.destination);
    s.start(AC.currentTime + Math.max(0, (lastSnd + 700 - Date.now()) / 1e3));
  }
  const DIR = { up: "VÍC", down: "MÍŇ" };
  function ansText(q, v) {
    if (v == null) return "–";
    if (q.t === "abcd") return ABCD[v] + " – " + esc(q.o[v]);
    if (q.t === "order") return v.map(esc).join(" › ");
    if (q.t === "hilo" && DIR[v]) return DIR[v];
    if (typeof v === "number") return fmt(v) + (q.unit ? " " + esc(q.unit) : "");
    return esc(v);
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  function runStart() {
    const demo = { cells: [0, 1, 0, null, 1, 0, null, 1, null, 0, 1, null, null, null, 0, null, null, null, 1, null, null], cur: null };
    app.innerHTML = `<div class="start"><div class="in"><div class="logo">${pyrSVG(demo, -1, false)}</div><h1>Rodinný kvíz</h1><p>Televize ukazuje hru, moderátor ji řídí z mobilu, hráči odpovídají na svých telefonech.</p>
  <div class="roles"><a class="tv" href="#tv"><b>Televize</b><span>Hlavní obrazovka hry.</span></a><a class="md" href="#m"><b>Moderátor</b><span>Řídí celou hru a vidí správné odpovědi.</span></a><a href="#p"><b>Hráč</b><span>Odpovídá na svém mobilu nebo notebooku.</span></a><a href="#c"><b>Kamera</b><span>Snímá soutěžícího při AZ-kvízu.</span></a></div>
  <p>Běží vždy jedna společná hra. Verze ${VER}.</p></div></div>`;
  }
  async function runTV(arg) {
    T.sound = true;
    awake();
    const shell = (inner) => `<div class="tv">${inner}<div id="conn"></div></div>`;
    app.innerHTML = shell(`<div></div><div class="stage pair"><div><h1>Připojuji televizi…</h1></div></div>`);
    let b0;
    try {
      b0 = await anyBroker();
    } catch (e) {
      app.innerHTML = shell(`<div></div><div class="stage pair"><div><h1>Nejde se připojit k internetu</h1><p>Zkontrolujte připojení a načtěte stránku znovu.</p></div></div>`);
      return;
    }
    arg = ROOM + "." + b0;
    if (false) {
      let b2;
      try {
        b2 = await anyBroker();
      } catch (e) {
        app.innerHTML = shell(`<div></div><div class="stage pair"><div><h1>Nejde se připojit k internetu</h1><p>Zkontrolujte připojení televize a načtěte stránku znovu.</p></div></div>`);
        return;
      }
      const tvid = rnd(10), bus2 = await openBus(tvid, b2);
      bus2.on("pair", (m) => {
        if (m && m.room) {
          location.hash = "tv=" + m.room + "." + m.b;
        }
      });
      app.innerHTML = shell(`<div></div><div class="stage pair"><div><h1>Připojte televizi ke hře</h1><p>Moderátor naskenuje tento kód fotoaparátem mobilu.</p></div><div class="qr" data-url="${esc(BASE + "#pair=" + tvid + "." + b2)}">${qrSvg(BASE + "#pair=" + tvid + "." + b2)}</div><p>Hráči se připojí až potom, dalším kódem.</p></div>`);
      return;
    }
    const [secret, bs] = arg.split("."), b = +bs || 0;
    let st = null, lastN = -1, sid = null, lastFx = -1, started = false, lastAt = 0;
    const pLink = BASE + "#p", mLink = BASE + "#m", cLink = BASE + "#c";
    const codes = (big) => `<div class="codes${big ? " big" : " small"}"><div><div class="qr" data-url="${esc(pLink)}">${qrSvg(pLink)}</div><div class="qcap">Hráči</div></div><div><div class="qr" data-url="${esc(mLink)}">${qrSvg(mLink)}</div><div class="qcap">Moderátor</div></div><div><div class="qr" data-url="${esc(cLink)}">${qrSvg(cLink)}</div><div class="qcap">Kamera</div></div></div>`;
    app.innerHTML = shell(`<div class="tbar" id="tb"></div><div class="stage" id="stg"></div>${[0, 1].map((i) => `<div class="pan p${i} hide" id="cam${i}"><div class="face"><b></b><video autoplay playsinline muted></video><em></em></div><span></span></div>`).join("")}<div class="over" id="go"><div><h1>Rodinný kvíz</h1><p id="got">Připojuji…</p><button id="gob">Spustit na celou obrazovku</button></div></div>`);
    $("gob").onclick = () => {
      try {
        AC = AC || new (window.AudioContext || window.webkitAudioContext)();
        AC.resume();
      } catch (e) {
      }
      try {
        document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {
        });
      } catch (e) {
      }
      started = true;
      $("go").classList.add("hide");
    };
    $("gob").focus();
    $("stg").className = "stage lobby";
    $("stg").innerHTML = `<div><h1>Rodinný kvíz</h1><p>Čeká se na moderátora. Naskenujte kód „Moderátor“.</p></div>${codes(true)}`;
    let bus;
    try {
      bus = await openBus(secret, b);
    } catch (e) {
      $("got").textContent = "Nejde se připojit. Načtěte stránku znovu.";
      return;
    }
    $("got").textContent = "Čekám na moderátora…";
    let cms = LS.get("rk.tvms." + secret), cmd = LS.get("rk.tvmd." + secret);
    bus.on("ms", (m) => {
      if (m.S && m.cid !== "tv" && (!cms || m.rev >= cms.rev)) {
        cms = { cid: "tv", rev: m.rev, S: m.S };
        LS.set("rk.tvms." + secret, cms);
      }
    });
    bus.on("md", (m) => {
      if (m.data && m.cid !== "tv") {
        cmd = { cid: "tv", data: m.data };
        LS.set("rk.tvmd." + secret, cmd);
      }
    });
    bus.on("mq", (m) => {
      if (m.from !== "tv") setTimeout(() => {
        if (cms) bus.pub("ms", cms);
        if (cmd) bus.pub("md", cmd);
      }, 500);
    });
    bus.pub("mq", { from: "tv" });
    const pcs = {}, streams = [null, null];
    bus.on("w", async (m) => {
      if (m.k !== "offer" || !(m.slot === 0 || m.slot === 1)) return;
      try {
        if (pcs[m.id]) pcs[m.id].close();
        const pc = pcs[m.id] = new RTCPeerConnection(RTC);
        pc.ontrack = (e) => {
          streams[m.slot] = e.streams[0];
          const v = $("cam" + m.slot).querySelector("video");
          v.srcObject = e.streams[0];
          v.play().catch(() => {
          });
          cams();
        };
        pc.onconnectionstatechange = () => {
          if ((pc.connectionState === "failed" || pc.connectionState === "closed") && pcs[m.id] === pc && streams[m.slot]) {
            streams[m.slot] = null;
            cams();
          }
        };
        await pc.setRemoteDescription({ type: "offer", sdp: m.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        await iceDone(pc);
        bus.pub("w", { k: "answer", id: m.id, sdp: pc.localDescription.sdp });
      } catch (e) {
      }
    });
    bus.pub("w", { k: "tvhello" });
    let champ = null;
    function cams() {
      const p = st && st.phase === "pyr" ? st.pyr : null, f = st && st.phase === "fast" ? st.fast : null;
      if (p && p.win !== null) champ = { pl: p.pl[p.win], slot: p.win };
      [0, 1].forEach((i) => {
        const el = $("cam" + i), c = p && p.cur && p.cur.stage !== "done" ? p.cur : null, won = p && p.win !== null && (!p.cur || p.cur.stage === "done");
        const mine = f && champ && champ.pl === f.pl ? champ.slot === i : f && i === 0, pl = p ? p.pl[i] : mine ? f.pl : null;
        el.className = "pan p" + i + (pl === null || won && p.win !== i ? " hide" : "") + (streams[i] ? " live" : "") + (won ? " champ" : "") + (f ? " solo" : "") + (p && !won ? (c ? c.team : p.turn) === i ? " act" : " idle" : "");
        if (pl === null) return;
        const nm = st.players[pl].name;
        el.querySelector("span").textContent = nm;
        el.querySelector("b").textContent = nm.slice(0, 1);
        el.querySelector("em").textContent = p && !won ? c && c.team === i ? c.stage === "steal" ? "Šance!" : "Odpovídá" : !c && p.turn === i ? "Vybírá pole" : "" : "";
      });
    }
    bus.on("aud", (m) => {
      if (!started || !m) return;
      if (m.stop) return voiceStop();
      voicePlayTV(ub64(m.a)).catch(() => {
      });
    });
    let spi = -1;
    setInterval(() => {
      if (!(st && st.phase === "spin" && st.spin && st.spin.on && !st.spin.prize)) return;
      const cs = document.querySelectorAll("#stg .cell");
      if (!cs.length) return;
      if (cs[spi]) cs[spi].classList.remove("pick", "on");
      spi = (spi + 1 + Math.floor(Math.random() * (cs.length - 1))) % cs.length;
      cs[spi].classList.add("pick", "on");
      if (started) bell(72 + [0, 2, 4, 7, 9, 12][spi % 6], 0, 0.07, 0.12);
    }, 120);
    bus.on("s", (m) => {
      if (m.sid !== sid) {
        sid = m.sid;
        lastN = -1;
      }
      if (m.n < lastN) return;
      lastN = m.n;
      st = m;
      lastAt = Date.now();
      $("got").textContent = "Připraveno. Stiskněte tlačítko a hrajeme.";
      draw();
    });
    setInterval(() => {
      bus.pub("a", { k: "hi", r: "tv" });
      $("conn").textContent = "verze " + VER + (!bus.ok ? " · bez spojení…" : Date.now() - lastAt > 12e3 ? " · čekám na moderátora" : "");
    }, 4e3);
    $("conn").textContent = "verze " + VER;
    bus.pub("a", { k: "hi", r: "tv" });
    const chips = (on) => st.players.map((p, i) => `<div class="chip p${i}${on === i ? " on" : ""}${p.on ? "" : " off"}"><span class="sc">${p.score}</span>${esc(p.name)}</div>`).join("");
    const flakes = () => `<div class="snow">${Array.from({ length: 40 }, (_, i) => `<i style="left:${i * 37 % 100}%;animation-duration:${4 + i % 5}s;animation-delay:-${i % 7}s;opacity:${0.4 + i % 4 / 6}"></i>`).join("")}</div>`;
    const conf = () => `<div class="conf">${Array.from({ length: 60 }, (_, i) => `<i class="p${i % 5}" style="left:${i * 53 % 100}%;animation-duration:${2.6 + i % 7 * 0.4}s;animation-delay:-${i % 11 * 0.35}s"></i>`).join("")}</div>`;
    let lastKey = "", scene = "", ansId = null, ansOld = [];
    function draw() {
      var _a, _b;
      syncTimer(st.timer);
      cams();
      VOL = (_a = st.vol) != null ? _a : 1;
      if (st.fxId !== lastFx) {
        if (lastFx !== -1 && started && SND[st.fx]) {
          SND[st.fx]();
          lastSnd = Date.now();
        }
        lastFx = st.fxId;
      }
      if (st.phase === "q" && st.stage === "ask") {
        const n = st.answered, id = st.sid + st.q.id;
        if (ansId !== id) {
          ansId = id;
          ansOld = n;
        } else if (started) {
          n.forEach((x, i) => {
            if (x && !ansOld[i]) SND.pop(i);
          });
          if (n.some((x, i) => x && !ansOld[i]) && (st.q.allin || n.every((x) => x))) SND.all();
        }
        ansOld = n;
      } else ansId = null;
      const key = JSON.stringify([st.phase, st.players, st.pyr, st.q, st.stage, st.answered, st.ans, st.truth, st.gain, st.tip, st.link, st.az, st.fast, st.mapr, st.spin && [st.spin.on, st.spin.prize]]);
      if (key === lastKey) return;
      lastKey = key;
      if (st.phase !== "lobby") played();
      const tb = $("tb"), sg = $("stg"), sc = JSON.stringify([st.phase, st.q && st.q.id, st.stage, st.pyr && [st.pyr.m, st.pyr.cur && st.pyr.cur.k, st.pyr.win], st.mapr && [st.mapr.ok, st.mapr.i, st.mapr.stage], st.fast && st.fast.n]);
      if (sc !== scene) {
        scene = sc;
        setTimeout(() => {
          sg.classList.add("enter");
          setTimeout(() => sg.classList.remove("enter"), 700);
        }, 0);
      }
      setTimeout(() => {
        if (st.phase !== "lobby" && !tb.querySelector(".codes")) tb.insertAdjacentHTML("beforeend", codes(false));
      }, 0);
      if (st.phase === "lobby") {
        tb.innerHTML = "";
        sg.className = "stage lobby";
        sg.innerHTML = `<div><h1>${esc(st.title)}</h1><p>Naskenujte kód mobilem. Na notebooku otevřete <b>${esc(location.host + location.pathname)}</b>.</p><div class="who">${chips(-1)}</div></div>${codes(true)}`;
      } else if (st.phase === "az") {
        const P = st.players, br = bracket(st.az, P), nm = (i) => i == null ? "?" : esc(P[i].name);
        tb.innerHTML = `<h2>${esc(st.azName || "AZ-kvíz")}</h2>`;
        sg.className = "stage brk";
        sg.innerHTML = br.map((m, j) => m ? `<div class="mt${j === 2 ? " fin" : ""}${st.az.win[j] != null ? " dn" : ""}"><small>${MATCH[j]}</small><div><span class="${st.az.win[j] != null && st.az.win[j] === m[0] ? "w" : ""}">${nm(m[0])}</span><i>×</i><span class="${st.az.win[j] != null && st.az.win[j] === m[1] ? "w" : ""}">${nm(m[1])}</span></div></div>` : "").join("") + (st.az.win[2] != null ? `<div class="mt fin dn"><small>Vítěz AZ-kvízu</small><div><span class="w">${nm(st.az.win[2])}</span></div></div>` : "");
      } else if (st.phase === "map" && st.mapr) {
        const m = st.mapr, P = st.players;
        tb.innerHTML = `<h2>Mapa kraje · ${esc(P[m.pl].name)}</h2>`;
        sg.className = "stage mapr";
        sg.innerHTML = `<div class="mapw">${mapSVG(m)}</div><div class="mapq">${m.stage === "pick" ? `<div class="qt">Vyber si okres</div><p>Ke každému okresu je pět otázek: ${CATS.map(esc).join(", ").toLowerCase()}.</p>` : m.stage === "ask" ? `<div class="meta"><span>${esc(OKR[m.ok].n)} · ${m.i + 1}/5 · ${esc(CATS[m.i])}</span><span>Správně: <b>${m.score}</b></span></div><div class="qt">${esc(m.q)}</div>${m.a ? `<div class="ansl">${esc(m.a)}</div>` : ""}` : `<div class="qt">${esc(OKR[m.ok].n)}: ${m.score} z 5</div><p>${esc(P[m.pl].name)}: +${m.score} b</p>`}</div>`;
      } else if (st.phase === "spin" && st.spin) {
        const sp = st.spin, P = st.players;
        tb.innerHTML = `<h2>Losování výhry · ${esc(P[sp.pl].name)}</h2>`;
        sg.className = "stage";
        sg.innerHTML = pyrSVG({ rows: 7, cells: Array(28).fill(null), cur: null }, sp.prize ? sp.k : -1, false) + (sp.prize ? `<div class="spinbox"><div class="meta"><span>Pole ${sp.k + 1} · <b>${esc(P[sp.pl].name)}</b> vyhrává</span></div><div class="qt won">${esc(sp.prize)}</div></div>` + flakes() : `<div class="spinbox"><div class="qt">${sp.on ? "Řekni STOP!" : "Pod každým polem je jedna výhra. Která bude tvoje?"}</div></div>`);
      } else if (st.phase === "fast" && st.fast) {
        const f = st.fast, P = st.players;
        tb.innerHTML = `<h2>Rychlá minuta · ${esc(P[f.pl].name)}</h2>`;
        sg.className = "stage quiz fastst";
        sg.innerHTML = f.on ? `<div class="fastb"><span class="tnum"></span><span>Správně <b>${f.ok}</b></span></div><div class="fastq"><div class="meta"><span>Otázka ${f.n + 1}</span></div><div class="qt">${esc(f.q)}</div></div><div class="tbarw"><i></i></div>` : `<div></div><div class="fastq end"><div class="huge">${f.ok}</div><div class="qt">správných odpovědí z ${f.n}</div><div class="ansl">+${f.ok} b</div></div>${conf()}`;
      } else if (st.phase === "pyr" && st.pyr) {
        const p = st.pyr, c = p.cur, P = st.players, pn = (t) => esc(P[p.pl[t]].name);
        tb.innerHTML = `<h2>${esc(st.azName || "AZ-kvíz")} · ${esc(p.label || "")}</h2>`;
        sg.className = "stage pyrst" + (p.win !== null && (!c || c.stage === "done") ? " won" : c ? " asking" : "");
        let h2 = pyrSVG(p, c ? -1 : (_b = p.sel) != null ? _b : -1, false);
        if (c) {
          const who = c.stage === "steal" ? "Šance pro soupeře: " : c.stage === "done" ? "" : "Odpovídá: ";
          h2 += `<div id="qbox" class="${c.stage === "done" ? "" : c.team ? "pb" : "pa"}"><div class="meta"><span>${p.m === 2 ? "Písmeno" : "Pole"} ${lab(p, c.k)}${c.yn ? " · ano, nebo ne?" : c.fin && c.stage !== "done" ? " · odpověď začíná na <b>" + lab(p, c.k) + "</b>" : ""}<br>${c.stage === "done" ? "<b>" + esc(c.res || "") + "</b>" : who + "<b>" + pn(c.team) + "</b>"}</span><span class="tnum"></span></div><div class="qt">${esc(c.q)}</div>${c.a ? `<div class="ansl">${esc(c.a)}</div>` : ""}${c.stage !== "done" ? '<div class="tbarw"><i></i></div>' : ""}</div>`;
        }
        if (p.win !== null && (!c || c.stage === "done")) h2 += `<div class="over champ">${conf()}<div><h1>${pn(p.win)}<br>vítězí!</h1><p>${esc(p.label || "")}</p></div></div>`;
        sg.innerHTML = h2;
      } else if (st.phase === "q") {
        const q = st.q, P = st.players, ask = st.stage === "ask", tr = st.stage === "truth";
        tb.innerHTML = `${chips(-1)}`;
        sg.className = "stage quiz" + (q.q.length > 90 ? " small" : "");
        const meta = `<div class="meta"><span>${esc(q.part)} · ${q.ii + 1}/${q.of}${q.scored ? "" : " · bez bodů"}</span><span class="tnum"></span></div>`;
        const gain = (i) => tr && st.gain && st.gain[i] ? `+${st.gain[i]} b` : "";
        let body = "", foot = "";
        if (ask) {
          if (q.t === "abcd") body = `<div class="opts">${q.o.map((o, i) => `<div class="opt"><span class="l">${ABCD[i]}</span><span>${esc(o)}</span></div>`).join("")}</div>`;
          else if (q.t === "hilo") body = `<div class="cols"><div class="col p${q.tipper}"><h3>${esc(P[q.tipper].name)} tipuje</h3><div class="big">${st.tip != null ? fmt(st.tip) + `<small>${esc(q.unit || "")}</small>` : "?"}</div><div class="pts"></div></div><div class="col avg"><h3>Ostatní</h3><div class="big txt">${st.tip != null ? "Je to víc,<br>nebo míň?" : "čekají na tip"}</div><div class="pts"></div></div></div>`;
          else body = `<div class="cols waitc">${P.map((p, i) => `<div class="col w p${i}${st.answered[i] ? " in" : ""}"><h3>${esc(p.name)}</h3><div class="big">${st.answered[i] ? "✓" : "?"}</div><div class="pts">${st.answered[i] ? "hotovo" : "přemýšlí"}</div></div>`).join("")}</div>`;
          foot = `<div class="wait">${q.t === "num" || q.t === "order" || q.t === "who" ? "" : P.map((p, i) => `<span class="w p${i}${st.answered[i] ? " in" : ""}">${esc(p.name)}</span>`).join("")}</div>${st.q.allin ? '<div class="allin">Všichni odpověděli – můžeme dál</div>' : st.timer.sec ? '<div class="tbarw"><i></i></div>' : ""}`;
        } else if (q.t === "abcd") {
          body = `<div class="opts">${q.o.map((o, i) => `<div class="opt${tr && st.truth === i ? " right" : tr && st.truth != null ? " dim" : ""}"><span class="l">${ABCD[i]}</span><span>${esc(o)}</span><span class="pp">${P.map((p, j) => st.ans[j] === i ? `<span class="tag p${j}">${esc(p.name)}${gain(j) ? " " + gain(j) : ""}</span>` : "").join("")}</span></div>`).join("")}</div>`;
        } else if (q.t === "order") {
          const items = q.items, lists = P.map((_, i) => Array.isArray(st.ans[i]) ? st.ans[i] : null), have = lists.filter(Boolean);
          const ol = (l, mark) => `<ol>${l.map((x, j) => `<li class="${mark && tr && st.truth && st.truth[j] === x ? "hit" : ""}"><b>${j + 1}.</b><span>${esc(x)}</span></li>`).join("")}</ol>`;
          let cols = P.map((p, i) => `<div class="col p${i}"><h3>${esc(p.name)}</h3>${lists[i] ? ol(lists[i], true) : '<div class="big txt">–</div>'}<div class="pts">${gain(i)}</div></div>`).join("");
          if (have.length > 1) {
            const rk = items.map((x) => [x, avg(have.map((l) => l.indexOf(x)))]).sort((a, b2) => a[1] - b2[1]).map((x) => x[0]);
            cols += `<div class="col avg"><h3>Rodinný názor</h3>${ol(rk, false)}<div class="pts"></div></div>`;
          }
          if (tr && st.truth) cols += `<div class="col truth"><h3>Správně</h3>${ol(st.truth, false)}<div class="pts"></div></div>`;
          body = `<div class="cols">${cols}</div>`;
        } else {
          const isN = q.t === "num", nums = P.map((_, i) => typeof st.ans[i] === "number" ? st.ans[i] : null), have = nums.filter((x) => x !== null);
          let best = null;
          if (tr && isN && typeof st.truth === "number" && have.length) best = Math.min(...have.map((x) => Math.abs(x - st.truth)));
          let cols = P.map((p, i) => {
            const v = st.ans[i], txt = typeof v !== "number";
            return `<div class="col p${i}${best !== null && nums[i] !== null && Math.abs(nums[i] - st.truth) === best ? " win" : ""}${tr && !isN && st.gain && st.gain[i] ? " win" : ""}"><h3>${esc(p.name)}</h3><div class="big${txt ? " txt" : ""}">${v == null ? "–" : txt ? esc(DIR[v] || v) : fmt(v) + `<small>${esc(q.unit || "")}</small>`}</div><div class="pts">${gain(i)}</div></div>`;
          }).join("");
          if (isN && have.length > 1) cols += `<div class="col avg"><h3>Průměr rodiny</h3><div class="big">${fmt(Math.round(avg(have) * 10) / 10)}<small>${esc(q.unit || "")}</small></div><div class="pts"></div></div>`;
          if (tr && st.truth != null) cols += `<div class="col truth"><h3>Správně</h3><div class="big${typeof st.truth === "number" ? "" : " txt"}">${typeof st.truth === "number" ? fmt(st.truth) + `<small>${esc(q.unit || "")}</small>` : esc(st.truth)}</div><div class="pts"></div></div>`;
          body = `<div class="cols">${cols}</div>`;
        }
        sg.innerHTML = `<div>${meta}<div class="qt">${esc(q.q)}</div></div>${body}<div style="display:grid;gap:1.4vh">${foot}</div>`;
      } else if (st.phase === "bdone") {
        tb.innerHTML = `${chips(-1)}`;
        sg.className = "stage pair";
        sg.innerHTML = `<div><h1>Všichni mají hotovo</h1><p>Teď se odkryjí odpovědi, otázku po otázce.</p></div>`;
      } else {
        const P = st.players, mx = Math.max(1, ...P.map((p) => p.score)), top = Math.max(...P.map((p) => p.score));
        tb.innerHTML = `<h2>${st.phase === "end" ? "Konečné pořadí" : "Průběžné skóre"}</h2>`;
        sg.className = "stage board";
        sg.innerHTML = P.map((p, i) => [p, i]).sort((a, b2) => b2[0].score - a[0].score).map(([p, i]) => `<div class="row p${i}"><span>${esc(p.name)}${st.phase === "end" && p.score === top ? " 🏆" : ""}</span><div class="bar"><i style="width:${Math.max(4, p.score / mx * 100)}%">${p.score}</i></div></div>`).join("") + (st.phase === "end" ? conf() : "");
      }
    }
  }
  async function runMod(pair, join) {
    awake();
    let M = LS.get("rk.mod"), data = LS.get("rk.data") || window.DEMO, bus = null, S, hist = [], QL = [], sel = null, mOrd = [], seen = {}, seenTV = 0, conn = "wait", ready = true;
    const cid = rnd(4);
    const P = () => S.players;
    function build() {
      QL = [];
      let h2 = 0;
      (data.rounds || []).forEach((r, ri) => r.items.forEach((it, ii) => QL.push({ ...it, ri, ii, of: r.items.length, part: r.name, batch: !!r.batch, scored: r.scored !== false && it.scored !== false && !(it.t === "order" && !it.a && r.scored === false), hi: it.t === "hilo" ? h2++ : 0 })));
    }
    const fresh = () => ({ sid: rnd(4), n: 0, title: data.title || "Rodinný kvíz", players: (data.teams || ["Tým 1", "Tým 2"]).map((n) => ({ name: n, score: 0 })), phase: "lobby", part: "lobby", pyr: null, az: { order: null, win: [null, null, null], fastDone: false }, fast: null, un: 0, uy: 0, uf: 0, qi: -1, stage: "ask", ans: {}, truth: null, gain: null, tipper: 0, timer: { id: 0, sec: 0, end: 0 }, done: {}, fx: null, fxId: 0 });
    app.innerHTML = `<div class="ph"><div class="center"><h1>Připojuji…</h1></div></div>`;
    {
      let b;
      try {
        b = await anyBroker();
      } catch (e) {
        app.innerHTML = `<div class="ph"><div class="center"><h1>Nejde se připojit</h1><p class="note">Zkontroluj internet a načti stránku znovu.</p></div></div>`;
        return;
      }
      M = M && M.room === ROOM ? { ...M, b } : { room: ROOM, b };
      ready = false;
    }
    build();
    S = M.S && M.S.players && M.S.az ? M.S : fresh();
    hist = M.hist || [];
    S.rev = S.rev || 0;
    const un = (t) => String(t).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    const lg = (t) => {
      (S.log = S.log || []).push([Date.now(), t]);
      if (S.log.length > 400) S.log.shift();
    };
    const archive = () => {
      if (!S || !S.log || !S.log.length) return;
      const a = LS.get("rk.arch") || [];
      a.unshift({ t: Date.now(), title: S.title, players: S.players, log: S.log });
      LS.set("rk.arch", a.slice(0, 20));
    };
    const two = (n) => String(n).padStart(2, "0"), hm = (t) => {
      const d = new Date(t);
      return two(d.getHours()) + ":" + two(d.getMinutes());
    }, dmy = (t) => {
      const d = new Date(t);
      return d.getDate() + ". " + (d.getMonth() + 1) + ". " + d.getFullYear() + " " + hm(t);
    };
    const logText = (g) => [g.title, dmy(g.t || Date.now()), "", "Skóre: " + g.players.map((p) => p.name + " " + p.score).join(", "), "", ...(g.log || []).map((l) => hm(l[0]) + "  " + l[1])].join("\r\n");
    const dl = (name, text) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/plain;charset=utf-8" }));
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
    const reset = () => {
      archive();
      const r = (S.rev || 0) + 1;
      S = fresh();
      S.rev = r;
    };
    const pubData = () => {
      if (bus) bus.pub("md", { cid, data }, true);
    };
    let famNew = null, famMsg = "", famForce = false;
    {
      const hk = location.hash.match(/^#m=(.+)$/);
      if (hk) {
        LS.set("rk.fampw", decodeURIComponent(hk[1]).trim().toLowerCase());
        famForce = true;
        history.replaceState(null, "", location.pathname + location.search + "#m");
      }
    }
    const applyData = (d) => {
      data = d;
      LS.set("rk.data", d);
      build();
      hist = [];
      reset();
      S.part = "lobby";
      S.phase = "lobby";
      commit();
      pubData();
    };
    const famTry = async (pw, manual) => {
      try {
        const d = await famLoad(pw);
        LS.set("rk.fampw", pw.trim().toLowerCase());
        famMsg = "";
        if (JSON.stringify(d) !== JSON.stringify(data)) {
          if (manual || !(S.log && S.log.length)) applyData(d);
          else {
            famNew = d;
            render();
          }
        } else render();
      } catch (e) {
        if (manual) {
          famMsg = "Heslo nesedí, zkus to znovu.";
          render();
        }
      }
    };
    let tts = LS.get("rk.tts") || { on: false, where: "tv", key: "", voice: "" };
    let sayN = 0, ttsErr = "";
    const qTxt = (q) => q.q + (q.t === "abcd" ? " " + q.o.map((o, j) => ABCD[j] + ": " + o).join(". ") + "." : "");
    const ttsOn = () => !tts.off && tts.key && tts.voice;
    const peek = (k, u) => {
      const d = data[k] && data[k].length ? data[k] : window.DEMO[k], o = S.ord && S.ord[k];
      return o && o.length === d.length && S[u] < o.length ? d[o[S[u]]][0] : null;
    };
    const ahead = () => {
      if (!ttsOn()) return;
      let t = null;
      if (S.phase === "q" && S.stage === "ask" && QL[S.qi + 1] && QL[S.qi + 1].ri === QL[S.qi].ri) t = qTxt(QL[S.qi + 1]);
      else if (S.phase === "fast" && S.fast && S.fast.on) t = peek("fast", "uf");
      else if (S.phase === "pyr") t = S.pyr && S.pyr.m === 2 && data.fin ? null : peek("pyr", "un");
      else if (S.phase === "map" && S.mapr && S.mapr.stage === "ask" && S.mapr.i < 4) t = mapData()[S.mapr.ok][S.mapr.i + 1][0];
      if (t) voiceGet(tts, t).catch(() => {
      });
    };
    const hush = () => {
      sayN++;
      if (tts.where === "mod") voiceStop();
      else if (bus && ttsOn()) bus.pub("aud", { stop: 1 });
    };
    async function sayNow(text) {
      const u = await voiceGet(tts, text);
      if (tts.where === "mod") {
        voiceStop();
        ttsAudio = new Audio(URL.createObjectURL(new Blob([u], { type: "audio/mpeg" })));
        await ttsAudio.play();
      } else if (bus) await bus.pub("aud", { a: b64(u) });
      return u.length / 8e3;
    }
    const say = async (text) => {
      if (!ttsOn()) return;
      hush();
      const my = sayN, tid = S.timer.id;
      try {
        const u = await voiceGet(tts, text);
        if (my !== sayN) return;
        const d = await sayNow(text);
        if (ttsErr) {
          ttsErr = "";
          render();
        }
        if (my === sayN && S.timer.id === tid && S.timer.sec && S.phase !== "fast") {
          S.timer = { id: tid + 1, sec: S.timer.sec, end: Date.now() + (d + 0.8 + S.timer.sec) * 1e3 };
          commit();
        }
        ahead();
      } catch (e) {
        ttsErr = "Hlas nečte: " + (e.message || e);
        render();
      }
    };
    const save = () => LS.set("rk.mod", { room: M.room, b: M.b, S, hist: hist.slice(-25) });
    save();
    const link = BASE + "#p", modLink = BASE + "#m", tvLink = BASE + "#tv";
    function pubState() {
      var _a, _b, _c;
      if (!bus || !ready) return;
      const now = Date.now(), q = S.phase === "q" ? QL[S.qi] : null, ask = S.stage === "ask";
      const pc = S.pyr && S.pyr.cur ? { ...S.pyr.cur } : null;
      if (pc && !pc.showA) delete pc.a;
      const st = { sid: S.sid, n: ++S.n, title: S.title, azName: data.azName || "AZ-kvíz", link, phase: S.phase, players: P().map((p, i) => ({ name: p.name, score: p.score, on: now - (seen[i] || 0) < 13e3 })), pyr: S.pyr ? { cells: S.pyr.cells, turn: S.pyr.turn, win: S.pyr.win, cur: pc, pl: S.pyr.pl, rows: S.pyr.rows, label: S.pyr.label, m: S.pyr.m, sel: (_a = S.pyr.sel) != null ? _a : null } : null, az: S.az, mapr: S.mapr ? { pl: S.mapr.pl, ok: S.mapr.ok, i: S.mapr.i, score: S.mapr.score, stage: S.mapr.stage, done: S.mapr.done, q: S.mapr.stage === "ask" ? mq()[0] : null, a: S.mapr.stage === "ask" && S.mapr.showA ? mq()[1] : null } : null, spin: S.spin ? { ...S.spin, list: data.prizes || PRIZES } : null, fast: S.fast ? { pl: S.fast.pl, n: S.fast.n, ok: S.fast.ok, on: S.fast.on, q: S.fast.cur[0] } : null, timer: { id: S.timer.id, sec: S.timer.sec, tl: Math.max(0, (S.timer.end - now) / 1e3) }, fx: S.fx, fxId: S.fxId, vol: (_b = S.vol) != null ? _b : 1 };
      if (q) Object.assign(st, { q: { id: S.qi, t: q.t, q: q.q, o: q.o, items: q.items || data.names, unit: q.unit, part: q.part, ii: q.ii, of: q.of, scored: q.scored, tipper: S.tipper, wait: !!(inBatch() && S.qi === QL.indexOf(q)), allin: !!(inBatch() && allIn()) }, stage: S.stage, answered: P().map((_, i) => S.ans[i] != null), ans: ask ? {} : S.ans, tip: q.t === "hilo" ? (_c = S.ans[S.tipper]) != null ? _c : null : null, truth: S.stage === "truth" ? S.truth : null, gain: S.stage === "truth" ? S.gain : null, names: data.names });
      bus.pub("s", st, true);
    }
    function commit() {
      S.rev = Math.max(Date.now(), (S.rev || 0) + 1);
      save();
      render();
      pubState();
      if (bus && ready) bus.pub("ms", { cid, rev: S.rev, S }, true);
    }
    function act(fn) {
      played();
      hist.push(JSON.stringify(S));
      if (hist.length > 40) hist.shift();
      fn();
      commit();
    }
    const fx = (t) => {
      S.fx = t;
      S.fxId++;
    };
    const setTimer = (sec) => {
      S.timer = { id: S.timer.id + 1, sec, end: sec ? Date.now() + sec * 1e3 : 0 };
    };
    const pn = (t) => P()[S.pyr.pl[t]].name;
    const shuffled = (n) => {
      const o = [...Array(n).keys()];
      for (let i = n - 1; i > 0; i--) {
        const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
        [o[i], o[j]] = [o[j], o[i]];
      }
      return o;
    };
    const deck = (k, u) => {
      const d = data[k] && data[k].length ? data[k] : window.DEMO[k];
      S.ord = S.ord || {};
      let o = S.ord[k];
      if (!o || o.length !== d.length || S[u] >= d.length) {
        o = S.ord[k] = shuffled(d.length);
        S[u] = 0;
      }
      const q = d[o[S[u]]];
      S[u]++;
      return q;
    };
    const newPyr = (m) => {
      const pl = bracket(S.az, P())[m], rows = 7;
      return { m, pl, rows, label: MATCH[m], cells: Array(geo(rows).N).fill(null), turn: 0, cur: null, win: null };
    };
    const nextMatch = () => {
      const four = P().length >= 4;
      if (four && S.az.win[0] == null) return 0;
      if (four && S.az.win[1] == null) return 1;
      return S.az.win[2] == null ? 2 : -1;
    };
    const finQ = (k) => {
      const a = data.fin && data.fin[LET[k]];
      if (!a || !a.length) return null;
      if (S.fseed == null) S.fseed = crypto.getRandomValues(new Uint32Array(1))[0] % 9973;
      return a[(S.fseed + (S.fseed >> k % 12) + ((S.fu || {})[k] || 0)) % a.length];
    };
    function pOpen() {
      const p = S.pyr;
      if (sel === null || p.cells[sel] === 0 || p.cells[sel] === 1) return;
      const k = sel;
      sel = null;
      act(() => {
        p.sel = null;
        const black = p.cells[k] === "x", fq = !black && p.m === 2 ? finQ(k) : null, q = black ? deck("yn", "uy") : fq || deck("pyr", "un");
        if (fq) {
          S.fu = S.fu || {};
          S.fu[k] = (S.fu[k] || 0) + 1;
        }
        p.cur = { k, q: q[0], a: q[1], yn: black, fin: !!fq, stage: "ask", team: p.turn, showA: false };
        setTimer(black ? 10 : 20);
        fx("open");
      });
      say(p.cur.q);
    }
    function pFinish() {
      const p = S.pyr, c = p.cur;
      c.stage = "done";
      c.showA = true;
      p.turn = 1 - p.turn;
      setTimer(0);
      for (const t of [0, 1]) if (p.win === null && wins(p.cells, t, p.rows)) {
        p.win = t;
        hush();
        P()[p.pl[t]].score += p.m === 2 ? 5 : 3;
        lg(p.label + ": vyhrává " + pn(t));
        fx(p.m === 2 ? "final" : "win");
      }
    }
    const pGood = () => (hush(), act)(() => {
      const p = S.pyr, c = p.cur;
      p.cells[c.k] = c.team;
      c.res = pn(c.team) + " bere pole";
      lg(p.label + ", pole " + lab(p, c.k) + ": " + pn(c.team) + " správně – " + c.q);
      fx("ok");
      pFinish();
    });
    const pBad = () => (hush(), act)(() => {
      const p = S.pyr, c = p.cur;
      fx("bad");
      lg(p.label + ", pole " + lab(p, c.k) + ": " + pn(c.team) + " špatně – " + c.q);
      if (c.yn) {
        p.cells[c.k] = 1 - c.team;
        c.res = "Pole získává " + pn(1 - c.team);
        pFinish();
      } else if (c.stage === "ask") {
        c.stage = "steal";
        c.team = 1 - c.team;
        setTimer(10);
        fx("steal");
      } else {
        p.cells[c.k] = "x";
        c.res = "Pole zčernalo";
        fx("black");
        pFinish();
      }
    });
    const mapData = () => data.map && data.map.length === OKR.length ? data.map : OKR.map((o) => o.q);
    const mq = () => mapData()[S.mapr.ok][S.mapr.i];
    const mAns = (ok) => act(() => {
      const m = S.mapr;
      lg("Mapa kraje, " + OKR[m.ok].n + ": " + (ok ? "správně" : "špatně") + " – " + mq()[0]);
      if (ok) {
        m.score++;
        P()[m.pl].score++;
      }
      fx(ok ? "ok" : "bad");
      m.showA = false;
      if (m.i < 4) {
        m.i++;
        setTimer(20);
      } else {
        m.stage = "done";
        m.done[m.ok] = m.score;
        setTimer(0);
      }
    });
    const fNext = (ok) => {
      const f = S.fast;
      if (!f || !f.on) return;
      act(() => {
        f.n++;
        if (ok) f.ok++;
        f.cur = deck("fast", "uf");
        fx(ok ? "ok" : "bad");
      });
      say(S.fast.cur[0]);
    };
    setInterval(() => {
      const f = S.fast;
      if (ready && f && f.on && Date.now() >= S.timer.end) act(() => {
        f.on = false;
        P()[f.pl].score += f.ok;
        S.az.fastDone = true;
        setTimer(0);
        lg("Rychlá minuta: " + P()[f.pl].name + " " + f.ok + " správně z " + f.n);
        fx("win");
      });
    }, 250);
    const DUR = { abcd: 25, who: 20, num: 40, hilo: 45, order: 75 };
    function startQ(i) {
      mOrd = [];
      act(() => {
        var _a;
        const q = QL[i];
        S.phase = "q";
        S.part = q.ri;
        S.qi = i;
        S.stage = "ask";
        S.ans = {};
        S.truth = (_a = q.a) != null ? _a : null;
        S.gain = null;
        S.tipper = q.hi % P().length;
        setTimer(q.batch ? 0 : DUR[q.t] || 30);
        if (q.batch) {
          if (!(S.batch && S.batch.ri === q.ri && !S.batch.eval)) S.batch = { ri: q.ri, store: {}, eval: false };
        } else S.batch = null;
        fx("open");
      });
      const q0 = QL[i];
      say(qTxt(q0));
    }
    function score(q) {
      const g = P().map(() => 0), a = S.ans, t = S.truth;
      if (!q.scored || t == null) return g;
      if (q.t === "abcd" || q.t === "who") P().forEach((_, i) => {
        if (a[i] === t) g[i] = 2;
      });
      else if (q.t === "num") {
        const d = P().map((_, i) => typeof a[i] === "number" ? Math.abs(a[i] - t) : null), v = [...new Set(d.filter((x) => x !== null))].sort((x, y) => x - y);
        P().forEach((_, i) => {
          if (d[i] === null) return;
          const r = v.indexOf(d[i]);
          if (r === 0) g[i] = 3;
          else if (r === 1 && P().length > 2) g[i] = 1;
          if (d[i] === 0) g[i] += 1;
        });
      } else if (q.t === "order") P().forEach((_, i) => {
        if (Array.isArray(a[i])) g[i] = a[i].filter((x, j) => x === t[j]).length;
      });
      else if (q.t === "hilo") {
        const tip = a[S.tipper];
        if (typeof tip !== "number") return g;
        if (t === tip) g[S.tipper] = 3;
        else {
          const dir = t > tip ? "up" : "down";
          let any = false;
          P().forEach((_, i) => {
            if (i !== S.tipper && a[i] === dir) {
              g[i] = 2;
              any = true;
            }
          });
          if (!any) g[S.tipper] = 2;
        }
      }
      return g;
    }
    const showAns = () => {
      hush();
      act(() => {
        S.stage = "answers";
        setTimer(0);
        fx("show");
      });
    };
    function setTruth(v) {
      act(() => {
        const q = QL[S.qi];
        S.truth = v;
        S.stage = "truth";
        S.gain = score(q);
        S.gain.forEach((x, i) => P()[i].score += x);
        S.done[S.qi] = 1;
        lg(q.part + ": " + q.q + " | správně: " + (v == null ? "–" : un(ansText(q, v))) + " | " + P().map((p, i) => p.name + ": " + (S.ans[i] == null ? "–" : un(ansText(q, S.ans[i]))) + (S.gain[i] ? " (+" + S.gain[i] + ")" : "")).join("; "));
        fx(v == null ? "show" : "ok");
      });
    }
    const inBatch = () => S.batch && !S.batch.eval && S.phase === "q" && S.stage === "ask" && QL[S.qi] && QL[S.qi].batch;
    function advanceBatch() {
      if (!inBatch()) return;
      const cur = S.qi;
      S.batch.store[cur] = { ...S.ans };
      const nx = cur + 1;
      if (QL[nx] && QL[nx].ri === QL[cur].ri) startQ(nx);
      else act(() => {
        S.phase = "bdone";
        setTimer(0);
        fx("show");
      });
    }
    const allIn = () => {
      const now = Date.now(), on = P().map((_, i) => now - (seen[i] || 0) < 2e4 || S.ans[i] != null);
      return on.some((x) => x) && on.every((x, i) => !x || S.ans[i] != null);
    };
    const evalKeys = () => Object.keys(S.batch.store).map(Number).sort((a, b) => a - b);
    function evalShow(i) {
      mOrd = [];
      act(() => {
        var _a;
        S.batch.eval = true;
        S.phase = "q";
        S.part = QL[i].ri;
        S.qi = i;
        S.stage = "answers";
        S.ans = { ...S.batch.store[i] };
        S.truth = (_a = QL[i].a) != null ? _a : null;
        S.gain = null;
        setTimer(0);
        fx("show");
      });
    }
    function evalNext() {
      const ks = evalKeys(), nx = ks[ks.indexOf(S.qi) + 1];
      if (nx != null) evalShow(nx);
      else act(() => {
        S.batch = null;
        S.phase = "score";
        S.part = "score";
        fx("win");
      });
    }
    function nextQ() {
      if (S.batch && S.batch.eval) return evalNext();
      const i = S.qi + 1;
      if (QL[i] && QL[i].ri === QL[S.qi].ri) startQ(i);
      else act(() => {
        S.phase = "score";
        S.part = "score";
        fx("sect");
      });
    }
    function sheet(h2) {
      const s = $("sheet");
      s.innerHTML = `<div class="box">${h2}</div>`;
      s.className = "sheet";
    }
    const closeSheet = () => {
      $("sheet").className = "sheet hide";
    };
    function render() {
      var _a;
      const ae = document.activeElement;
      if (ae && ae.tagName === "INPUT" && app.contains(ae) && ae.dataset.keep) return;
      const now = Date.now(), tvOn = now - seenTV < 13e3, pOn = P().filter((_, i) => now - (seen[i] || 0) < 13e3).length;
      const rounds = data.rounds || [];
      let h2 = `<div class="mtop"><span class="dot ${conn === "ok" ? tvOn ? "ok" : "wait" : "none"}"></span><span>${conn !== "ok" ? "Bez spojení se serverem" : tvOn ? "Televize připojena" : "Televize nepřipojena"} · hráči ${pOn}/${P().length} · verze ${VER} · otázky: ${esc(data.title || "")}</span></div>
    ${ttsErr ? `<div class="err">${esc(ttsErr)}</div>` : ""}<p class="note">Části hry (přepneš kdykoli):</p><div class="nav"><button data-act="part" data-k="lobby" class="${S.part === "lobby" ? "on" : ""}">Připojení</button><button data-act="part" data-k="pyr" class="${S.part === "pyr" ? "on" : ""}">${esc(data.azName || "AZ-kvíz")}</button>${rounds.map((r, i) => `<button data-act="part" data-k="${i}" class="${S.part === i ? "on" : ""}">${esc(r.name)}</button>`).join("")}<button data-act="part" data-k="score" class="${S.part === "score" ? "on" : ""}">Skóre</button></div>`;
      if (S.part === "lobby") {
        if (data.title === "ukázkové") h2 += `<div class="winm">Teď běží jen ukázkové otázky.<label style="color:#08132e;display:grid;gap:6px;margin-top:8px">Heslo k rodinným otázkám<input id="fpw" data-keep="1" autocapitalize="off" autocomplete="off"></label><button class="prim" data-act="fam" style="margin-top:10px;background:#08132e;color:#fff">Načíst rodinné otázky</button><p>${esc(famMsg)}</p></div>`;
        if (famNew) h2 += `<div class="winm">Jsou připravené novější rodinné otázky.<button class="prim" data-act="famnew" style="margin-top:10px;background:#08132e;color:#fff">Načíst je (vynuluje rozehranou hru)</button></div>`;
        h2 += `<div class="qc"><div class="q">1. Televize</div><p class="note">Na televizi otevři tuto adresu. Nic dalšího se nenastavuje, televizi řídíš odsud.</p><div class="an"><small>Adresa pro televizi</small>${esc(location.host + location.pathname)}#tv</div><button data-act="tvlink">Zkopírovat odkaz pro televizi</button></div>
      <div class="qc"><div class="q">2. Hráči</div><p class="note">Kód pro hráče je na televizi. Můžeš ho ukázat i tady.</p><div class="al">${P().map((p, i) => `<div class="p${i}"><span>${esc(p.name)}</span><b>${now - (seen[i] || 0) < 13e3 ? "připojen" : "čeká"}</b></div>`).join("")}</div><button data-act="qr">Ukázat kód pro hráče</button></div>
      <div class="qc"><div class="q">Když se ovladač ztratí</div><p class="note">Kód „Moderátor“ je na televizi nahoře. Otevře tenhle ovladač s rozehranou hrou na jakémkoli zařízení.</p><button data-act="mlink">Zkopírovat odkaz moderátora</button></div>
      <div class="qc"><div class="q">Kamery na soutěžící</div><p class="note">Kód „Kamera“ z televize naskenuj mobilem, který bude hráče snímat. Jeden mobil pro hráče vlevo, druhý pro hráče vpravo. Obraz se ukáže u pyramidy.</p><button data-act="clink">Zkopírovat odkaz pro kameru</button></div>
      <button class="prim" data-act="part" data-k="pyr">Začít AZ-kvízem</button>`;
      } else if (S.part === "pyr") {
        const p = S.pyr, f = S.fast, nm = (i) => i == null ? "?" : esc(P()[i].name);
        if (S.mapr) {
          const m = S.mapr;
          h2 += `<div class="qc"><div class="st"><span>Mapa kraje · ${nm(m.pl)}</span><span class="tnum"></span></div>`;
          if (m.stage === "pick") h2 += `<div class="q">Který okres si vybral?</div><div class="pool">${OKR.map((o, i) => `<button data-act="mpick" data-k="${i}" ${m.done[i] != null ? "disabled" : ""}>${esc(o.n)}${m.done[i] != null ? " " + m.done[i] + "/5" : ""}</button>`).join("")}</div><button data-act="mend">Ukončit mapu</button>`;
          else if (m.stage === "ask") h2 += `<p class="note">${esc(OKR[m.ok].n)} · ${m.i + 1}/5 · ${esc(CATS[m.i])} · správně ${m.score}</p><div class="q">${esc(mq()[0])}</div><div class="an"><small>Správná odpověď</small>${esc(mq()[1])}</div><div class="tbarw"><i></i></div><div class="big2"><button class="bok" data-act="mok">Správně</button><button class="bbad" data-act="mbad">Špatně</button></div><button data-act="mshow">${m.showA ? "Skrýt odpověď na TV" : "Ukázat odpověď na TV"}</button>`;
          else h2 += `<div class="q">${esc(OKR[m.ok].n)}: ${m.score} z 5 správně.</div><div class="row"><button data-act="mmore">Další okres</button><button class="bok" data-act="mend">Hotovo</button></div>`;
          h2 += `</div>`;
        } else if (S.spin) {
          const sp = S.spin;
          h2 += `<div class="qc"><div class="st"><span>Losování výhry · ${nm(sp.pl)}</span></div>`;
          if (sp.prize) h2 += `<div class="q">Výhra: ${esc(sp.prize)}</div><div class="row"><button data-act="sstart">Losovat znovu</button><button class="bok" data-act="send">Hotovo</button></div>`;
          else if (sp.on) h2 += `<div class="q">Světlo běhá po pyramidě. Až soutěžící řekne STOP, zmáčkni to.</div><button class="prim" data-act="sstop">STOP</button>`;
          else h2 += `<div class="q">Po pyramidě začne běhat světlo. Soutěžící řekne STOP a pole ukáže výhru.</div><button class="prim" data-act="sstart">Spustit losování</button><button data-act="send">Zrušit</button>`;
          h2 += `</div>`;
        } else if (f) {
          h2 += `<div class="qc"><div class="st"><span>Rychlá minuta · ${nm(f.pl)} · správně ${f.ok} z ${f.n}</span><span class="tnum"></span></div>`;
          if (f.on) h2 += `<div class="q">${esc(f.cur[0])}</div><div class="an"><small>Správná odpověď</small>${esc(f.cur[1])}</div><div class="tbarw"><i></i></div><div class="big2"><button class="bok" data-act="fok">Správně</button><button class="bbad" data-act="fbad">Špatně / dál</button></div>`;
          else h2 += `<div class="q">Konec! ${nm(f.pl)}: ${f.ok} správných, +${f.ok} bodů.</div><button class="prim" data-act="fdone">Hotovo</button>`;
          h2 += `</div>`;
        } else if (p) {
          const c = p.cur, tn = (t) => esc(pn(t));
          if (!c && p.sel != null) sel = p.sel;
          h2 += `<p class="note">${esc(p.label)} · ${tn(0)} × ${tn(1)}</p>`;
          if (p.win !== null && (!c || c.stage === "done")) h2 += `<div class="winm">Vyhrává ${tn(p.win)} (+${p.m === 2 ? 5 : 3} b)<button class="prim" data-act="pback" style="margin-top:10px;background:#08132e;color:#fff">Zpět na pavouka</button></div>`;
          h2 += `<div class="turn p${p.turn}"><span class="sp">Na tahu: ${tn(p.turn)}</span><button data-act="pturn">Přepnout</button></div>`;
          if (c && c.stage !== "done") h2 += `<div class="qc" style="border-color:var(--${c.team ? "b" : "a"})"><div class="st"><span>Pole ${lab(p, c.k)}${c.yn ? " · ano/ne" : c.fin ? " · začíná na " + lab(p, c.k) : ""} · ${c.stage === "steal" ? "šance pro soupeře: " : "odpovídá: "}${tn(c.team)}</span><span class="tnum"></span></div><div class="q">${esc(c.q)}</div><div class="an"><small>Správná odpověď</small>${esc(c.a)}</div><div class="tbarw"><i></i></div><div class="big2"><button class="bok" data-act="pok">Správně</button><button class="bbad" data-act="pbad">Špatně</button></div><div class="row"><button data-act="pshow">${c.showA ? "Skrýt odpověď na TV" : "Ukázat odpověď na TV"}</button><button data-act="ptimer">Znovu spustit čas</button></div><p class="note">${c.yn ? "Špatná odpověď na ano/ne dá pole soupeři." : c.stage === "ask" ? "Po „Špatně“ dostane šanci soupeř." : "Po „Špatně“ pole zčerná."}</p></div>`;
          else if (c) h2 += `<div class="qc"><div class="st"><span>${esc(c.res || "")}</span></div><div class="q">${esc(c.q)}</div><div class="an"><small>Odpověď</small>${esc(c.a)}</div><button class="prim" data-act="pclose">${p.win !== null ? "Zavřít otázku" : "Další tah – " + tn(p.turn)}</button></div>`;
          else if (p.win === null) h2 += `<div class="bd">${pyrSVG(p, sel, true)}</div>${sel !== null && p.cells[sel] === "x" ? '<p class="note">Černé pole: padne otázka ano/ne.</p>' : ""}<button class="prim" data-act="popen" ${sel !== null ? "" : "disabled"}>${sel !== null ? "Zobrazit otázku pro pole " + lab(p, sel) : "Ťukni na pole, které si hráč vybral"}</button>`;
          h2 += `<button data-act="preset">Zrušit tento zápas</button>`;
        } else {
          const br = bracket(S.az, P()), nx = nextMatch(), started = S.az.win.some((w) => w != null);
          h2 += `<div class="qc"><div class="q">Pavouk AZ-kvízu</div><div class="al">${br.map((m, j) => m ? `<div><span>${MATCH[j]}</span><b>${nm(m[0])} × ${nm(m[1])}${S.az.win[j] != null ? " → " + nm(S.az.win[j]) : ""}</b></div>` : "").join("")}</div>${P().length >= 4 && !started ? `<button data-act="draw">${S.az.order ? "Losovat znovu" : "Losovat dvojice"}</button>` : ""}</div>`;
          if (nx >= 0) h2 += `<button class="prim" data-act="play" data-k="${nx}">Hrát: ${MATCH[nx]} (${nm(br[nx][0])} × ${nm(br[nx][1])})</button>`;
          else h2 += `<div class="winm">AZ-kvíz vyhrál ${nm(S.az.win[2])}. Teď hraje sám o bonusy:</div><button class="prim" data-act="fstart">Rychlá minuta${S.az.fastDone ? " (znovu)" : ""}</button><p class="note">60 sekund, co nejvíc otázek. Každá správná je bod.</p><button class="prim" data-act="mstart">Mapa kraje</button><p class="note">Vybere si okres a dostane k němu pět otázek. Každá správná je bod.</p><button class="prim" data-act="sopen">Losování výhry</button><p class="note">Světlo běhá po polích pyramidy, soutěžící řekne stop a pole ukáže výhru.</p>`;
          if (started) h2 += `<button data-act="azreset">Začít AZ-kvíz od začátku</button>`;
        }
      } else if (S.part === "score") {
        h2 += `<div class="qc"><div class="q">Skóre</div><div class="al">${P().map((p, i) => `<div class="p${i}"><span>${esc(p.name)}</span><b>${p.score} b <button data-act="adj" data-k="${i}" style="min-height:32px;padding:2px 10px;margin-left:8px">±</button></b></div>`).join("")}</div></div><div class="row"><button data-act="showscore">Ukázat skóre na TV</button><button data-act="end">Vyhlásit konečné pořadí</button></div>`;
        const lgs = S.log || [], arch = LS.get("rk.arch") || [];
        h2 += `<div class="qc"><div class="q">Záznam hry</div><p class="note">Zapisuje se každá otázka, odpovědi všech a body (${lgs.length} záznamů). Ukládá se v tomto zařízení.</p>${lgs.slice(-5).map((l) => `<p class="note">${hm(l[0])} ${esc(l[1])}</p>`).join("")}<button data-act="dllog" ${lgs.length ? "" : "disabled"}>Stáhnout záznam této hry</button></div>`;
        if (arch.length) h2 += `<div class="qc"><div class="q">Dřívější hry</div><div class="ql">${arch.map((g, i) => `<button data-act="dlarch" data-k="${i}"><i>${dmy(g.t)}</i><span>${esc(g.players.map((p) => p.name + " " + p.score).join(", "))}</span></button>`).join("")}</div></div>`;
      } else {
        const inQ = S.phase === "q" && QL[S.qi] && QL[S.qi].ri === S.part, q = inQ ? QL[S.qi] : null;
        if (q) {
          const names = q.items || data.names, got = P().filter((_, i) => S.ans[i] != null).length;
          h2 += `<div class="qc"><div class="st"><span>${esc(q.part)} · ${q.ii + 1}/${q.of}${q.scored ? "" : " · bez bodů"}</span><span class="tnum"></span></div><div class="q">${esc(q.q)}</div>`;
          if (q.a != null) h2 += `<div class="an"><small>Správná odpověď</small>${ansText(q, q.a)}</div>`;
          else h2 += `<p class="note">${q.scored ? "Pravdu řekne někdo u stolu, zadáš ji po odhalení tipů." : "Bez správné odpovědi, jen k diskuzi."}</p>`;
          if (q.t === "hilo") h2 += `<p class="note">Tipuje ${esc(P()[S.tipper].name)}, ostatní volí víc/míň.</p>`;
          h2 += `<div class="al">${P().map((p, i) => `<div class="p${i}"><span>${esc(p.name)}</span><b>${S.ans[i] == null ? "…" : ansText(q, S.ans[i])}${S.stage === "truth" && S.gain && S.gain[i] ? " · +" + S.gain[i] : ""}</b></div>`).join("")}</div>`;
          if (S.stage === "ask" && q.batch && S.batch && !S.batch.eval) h2 += (allIn() ? `<div class="winm">Všichni odpověděli – můžeme dál</div>` : `<p class="note">Odpovědělo ${got} z ${P().length}. Odpovědi se odkryjí až na konci.</p>`) + `<button class="${allIn() ? "prim" : ""}" data-act="bnext">${QL[S.qi + 1] && QL[S.qi + 1].ri === q.ri ? "Další otázka" : "Konec testu"}</button>`;
          else if (S.stage === "ask") h2 += `<div class="tbarw"><i></i></div><button class="prim" data-act="showans">Odhalit odpovědi (${got}/${P().length})</button><button data-act="qtimer">Znovu spustit čas</button>`;
          else if (S.stage === "answers") {
            if (q.a != null) h2 += `<button class="prim" data-act="truthK">Ukázat správnou odpověď</button>`;
            else {
              if (q.t === "num" || q.t === "hilo") h2 += `<input id="tin" data-keep="1" inputmode="decimal" placeholder="Skutečné číslo"><button class="prim" data-act="truthN">Potvrdit správnou odpověď</button>`;
              else if (q.t === "who") h2 += `<div class="pool">${names.map((n) => `<button data-act="truthW" data-k="${esc(n)}">${esc(n)}</button>`).join("")}</div>`;
              else if (q.t === "abcd") h2 += `<div class="pool">${q.o.map((o, i) => `<button data-act="truthA" data-k="${i}">${ABCD[i]} – ${esc(o)}</button>`).join("")}</div>`;
              else if (q.t === "order" && q.scored) h2 += `<p class="note">Správné pořadí: ťukej jména od prvního.</p><div class="ord">${names.map((_, j) => `<div class="slot"><b>${j + 1}.</b><span>${esc(mOrd[j] || "")}</span></div>`).join("")}</div><div class="pool">${names.filter((n) => !mOrd.includes(n)).map((n) => `<button data-act="mord" data-k="${esc(n)}">${esc(n)}</button>`).join("")}</div><div class="row"><button data-act="mordx">Smazat</button><button class="bok" data-act="truthO" ${mOrd.length === names.length ? "" : "disabled"}>Potvrdit pořadí</button></div>`;
              h2 += q.scored ? `<button data-act="truthX">Přeskočit bez bodů</button>` : `<button class="prim" data-act="truthX">Hotovo</button>`;
            }
          } else h2 += `<button class="prim" data-act="next">${S.batch && S.batch.eval ? evalKeys().indexOf(S.qi) < evalKeys().length - 1 ? "Další otázka k vyhodnocení" : "Konec vyhodnocení – skóre" : QL[S.qi + 1] && QL[S.qi + 1].ri === q.ri ? "Další otázka" : "Konec kola – skóre"}</button>`;
          h2 += `</div>`;
        }
        if (S.batch && S.batch.ri === S.part && !S.batch.eval && Object.keys(S.batch.store).length) h2 += `<div class="winm">${S.phase === "bdone" ? "Všichni mají hotovo." : "Zodpovězeno otázek: " + Object.keys(S.batch.store).length + "."}<button class="prim" data-act="beval" style="margin-top:10px;background:#08132e;color:#fff">Spustit vyhodnocení</button></div>`;
        h2 += `<div class="ql">${QL.map((x, i) => x.ri === S.part ? `<button data-act="startq" data-k="${i}" class="${S.done[i] ? "dn" : ""}"><i>${x.ii + 1}.</i><span>${esc(x.q)}</span></button>` : "").join("")}</div>`;
      }
      const vOn = !!ttsOn(), sOn = ((_a = S.vol) != null ? _a : 1) > 0, sw = (a, t, on, off) => `<button data-act="${a}" class="sw${on ? " on" : ""}" aria-pressed="${on}">${t}<small>${on ? "zapnuto" : off}</small></button>`;
      h2 += `<div class="foot"><button data-act="undo" ${hist.length ? "" : "disabled"}>Zpět</button>${sw("tgv", "Hlas", vOn, tts.key && tts.voice ? "vypnuto" : "chybí klíč")}${sw("tgs", "Zvuky", sOn, "vypnuto")}<button data-act="set">Nastavení</button></div>`;
      app.innerHTML = `<div class="ph">${h2}</div>`;
      syncTimer({ id: S.timer.id, sec: S.timer.sec, tl: Math.max(0, (S.timer.end - Date.now()) / 1e3) });
    }
    document.addEventListener("click", (e) => {
      const el = e.target.closest("[data-act]");
      if (!el || el.disabled) return;
      const a = el.dataset.act, k = el.dataset.k;
      const A = {
        part: () => {
          const v = isNaN(+k) ? k : +k;
          sel = null;
          hush();
          act(() => {
            if (S.part !== v) fx("sect");
            S.part = v;
            if (v === "lobby") S.phase = v;
            else if (v === "pyr") S.phase = S.mapr ? "map" : S.spin ? "spin" : S.fast ? "fast" : S.pyr ? "pyr" : "az";
          });
        },
        sel: () => {
          sel = +k;
          if (S.pyr) {
            S.pyr.sel = sel;
            fx("pick");
            commit();
            const fq = ttsOn() && S.pyr.m === 2 && S.pyr.cells[sel] === null && finQ(sel);
            if (fq) voiceGet(tts, fq[0]).catch(() => {
            });
          } else render();
        },
        popen: pOpen,
        pok: pGood,
        pbad: pBad,
        pshow: () => act(() => {
          S.pyr.cur.showA = !S.pyr.cur.showA;
        }),
        ptimer: () => act(() => setTimer(S.pyr.cur.yn || S.pyr.cur.stage === "steal" ? 10 : 20)),
        pclose: () => act(() => {
          S.pyr.cur = null;
        }),
        pturn: () => act(() => {
          S.pyr.turn = 1 - S.pyr.turn;
        }),
        preset: () => sheet(`<h3>Zrušit tento zápas?</h3><p class="note">Vrátíš se na pavouka a zápas se dá rozehrát znovu.</p><div class="big2"><button class="bbad" data-act="presetY">Ano</button><button data-act="x">Ne</button></div>`),
        presetY: () => {
          closeSheet();
          act(() => {
            S.pyr = null;
            S.phase = "az";
          });
        },
        draw: () => act(() => {
          const o = [0, 1, 2, 3];
          for (let i = 3; i > 0; i--) {
            const j = crypto.getRandomValues(new Uint8Array(1))[0] % (i + 1);
            [o[i], o[j]] = [o[j], o[i]];
          }
          S.az.order = o;
          S.phase = "az";
          lg("Los: " + P()[o[0]].name + " × " + P()[o[1]].name + ", " + P()[o[2]].name + " × " + P()[o[3]].name);
          fx("show");
        }),
        play: () => {
          sel = null;
          act(() => {
            if (!S.az.order) S.az.order = P().map((_, i) => i);
            S.pyr = newPyr(+k);
            S.phase = "pyr";
            fx("match");
          });
        },
        pback: () => act(() => {
          const p = S.pyr;
          S.az.win[p.m] = p.pl[p.win];
          S.pyr = null;
          S.phase = "az";
        }),
        fstart: () => {
          act(() => {
            S.fast = { pl: S.az.win[2], n: 0, ok: 0, on: true, cur: deck("fast", "uf") };
            S.phase = "fast";
            setTimer(60);
            fx("match");
          });
          say(S.fast.cur[0]);
        },
        mstart: () => act(() => {
          S.mapr = { pl: S.az.win[2], ok: null, i: 0, score: 0, stage: "pick", done: {}, showA: false };
          S.phase = "map";
          fx("sect");
        }),
        mpick: () => {
          act(() => {
            const m = S.mapr;
            m.ok = +k;
            m.i = 0;
            m.score = 0;
            m.stage = "ask";
            m.showA = false;
            setTimer(20);
            fx("open");
          });
          say(mq()[0]);
        },
        mok: () => {
          mAns(true);
          if (S.mapr.stage === "ask") say(mq()[0]);
        },
        mbad: () => {
          mAns(false);
          if (S.mapr.stage === "ask") say(mq()[0]);
        },
        mshow: () => act(() => {
          S.mapr.showA = !S.mapr.showA;
        }),
        mmore: () => act(() => {
          S.mapr.stage = "pick";
          S.mapr.ok = null;
        }),
        mend: () => act(() => {
          S.mapr = null;
          S.phase = "az";
        }),
        sopen: () => act(() => {
          S.spin = { pl: S.az.win[2], on: false, prize: null };
          S.phase = "spin";
          fx("sect");
        }),
        sstart: () => act(() => {
          S.spin.on = true;
          S.spin.prize = null;
          fx("open");
        }),
        sstop: () => act(() => {
          const L = data.prizes || PRIZES;
          const rv = crypto.getRandomValues(new Uint32Array(2));
          S.spin.on = false;
          S.spin.k = rv[1] % 28;
          S.spin.prize = L[rv[0] % L.length];
          lg("Losování výhry: " + P()[S.spin.pl].name + " vyhrává " + S.spin.prize);
          fx("win");
        }),
        send: () => act(() => {
          S.spin = null;
          S.phase = "az";
        }),
        fok: () => fNext(true),
        fbad: () => fNext(false),
        fdone: () => act(() => {
          S.fast = null;
          S.phase = "az";
        }),
        azreset: () => sheet(`<h3>Začít AZ-kvíz od začátku?</h3><p class="note">Smaže výsledky semifinále i finále. Body zůstanou.</p><div class="big2"><button class="bbad" data-act="azresetY">Ano</button><button data-act="x">Ne</button></div>`),
        azresetY: () => {
          closeSheet();
          act(() => {
            S.az = { order: null, win: [null, null, null], fastDone: false };
            S.pyr = null;
            S.fast = null;
            S.mapr = null;
            S.spin = null;
            S.phase = "az";
          });
        },
        startq: () => startQ(+k),
        bnext: advanceBatch,
        beval: () => evalShow(evalKeys()[0]),
        showans: showAns,
        qtimer: () => act(() => setTimer(DUR[QL[S.qi].t] || 30)),
        truthK: () => setTruth(QL[S.qi].a),
        truthN: () => {
          const v = num($("tin").value);
          if (v === null) {
            $("tin").focus();
            return;
          }
          $("tin").blur();
          setTruth(v);
        },
        truthW: () => setTruth(k),
        truthA: () => setTruth(+k),
        truthO: () => {
          const v = mOrd.slice();
          mOrd = [];
          setTruth(v);
        },
        truthX: () => {
          setTruth(null);
        },
        mord: () => {
          mOrd.push(k);
          render();
        },
        mordx: () => {
          mOrd = [];
          render();
        },
        next: nextQ,
        showscore: () => act(() => {
          S.phase = "score";
          fx("show");
        }),
        end: () => act(() => {
          S.phase = "end";
          fx("final");
        }),
        adj: () => sheet(`<h3>Upravit body: ${esc(P()[+k].name)}</h3><div class="big2"><button class="bok" data-act="adjP" data-k="${k}">+1</button><button class="bbad" data-act="adjM" data-k="${k}">−1</button></div><button data-act="x">Hotovo</button>`),
        adjP: () => act(() => {
          P()[+k].score++;
        }),
        adjM: () => act(() => {
          P()[+k].score--;
        }),
        undo: () => {
          if (hist.length) {
            const { n, rev, vol, volP, fxId } = S;
            S = JSON.parse(hist.pop());
            Object.assign(S, { n, rev, vol, volP, fxId });
            sel = null;
            mOrd = [];
            commit();
          }
        },
        qr: () => sheet(`<h3>Kód pro hráče</h3><div class="qr">${qrSvg(link)}</div><button data-act="plink">Zkopírovat odkaz</button><button data-act="x">Zavřít</button>`),
        plink: () => {
          navigator.clipboard && navigator.clipboard.writeText(link).catch(() => {
          });
          el.textContent = "Zkopírováno";
        },
        clink: () => {
          navigator.clipboard && navigator.clipboard.writeText(BASE + "#c").catch(() => {
          });
          el.textContent = "Zkopírováno";
        },
        tsave: () => {
          tts = { off: !$("ton").checked, where: $("twh").value, key: $("tk").value.trim(), voice: $("tv").value.trim() };
          LS.set("rk.tts", tts);
          render();
          $("tmsg").textContent = "Uloženo.";
        },
        ttest: async () => {
          A.tsave();
          $("tmsg").textContent = "Zkouším…";
          let r;
          try {
            await sayNow("Dobrý večer, vítejte u Klimkovického á zet kvízu.");
            r = tts.where === "mod" ? "Přehráno." : "Odesláno na televizi. Pokud nic nezazní, stiskni na televizi úvodní tlačítko, nebo přepni přehrávání na ovladač.";
          } catch (e2) {
            r = String(e2.message || e2);
          }
          if ($("tmsg")) $("tmsg").textContent = r;
        },
        tgv: () => {
          if (!tts.key || !tts.voice) {
            A.set();
            const m = $("tk");
            if (m) m.scrollIntoView({ block: "center" });
            return;
          }
          if (!tts.off) hush();
          tts.off = !tts.off;
          LS.set("rk.tts", tts);
          if (tts.off) ttsErr = "";
          render();
        },
        tgs: () => {
          var _a, _b;
          if (((_a = S.vol) != null ? _a : 1) > 0) {
            S.volP = (_b = S.vol) != null ? _b : 1;
            S.vol = 0;
          } else {
            S.vol = S.volP || 1;
            fx("pick");
          }
          commit();
        },
        svol: () => {
          S.vol = +k;
          fx("pick");
          commit();
          el.parentNode.querySelectorAll("button").forEach((b) => b.style.borderColor = b === el ? "var(--gold)" : "");
        },
        mlink: () => {
          navigator.clipboard && navigator.clipboard.writeText(modLink).catch(() => {
          });
          el.textContent = "Zkopírováno";
        },
        tvlink: () => {
          navigator.clipboard && navigator.clipboard.writeText(tvLink).catch(() => {
          });
          el.textContent = "Zkopírováno";
        },
        set: () => sheet(`<h3>Nastavení</h3><label>Hráči nebo týmy (2–5, první čtyři hrají AZ-kvíz)${P().map((p, i) => `<input id="pn${i}" value="${esc(p.name)}" maxlength="24">`).join("")}</label><div class="row"><button data-act="padd" ${P().length < 5 ? "" : "disabled"}>Přidat hráče</button><button data-act="pdel" ${P().length > 2 ? "" : "disabled"}>Ubrat posledního</button></div><button class="bok" data-act="psave">Uložit jména</button>
        <label>Sada otázek: ${esc(data.title || "")} (${(data.pyr || []).length} do pyramidy, ${QL.length} v kolech)<input type="file" id="qf" accept=".json,application/json"></label><button data-act="qdemo">Vrátit ukázkové otázky</button>
        <h3>Znělky na televizi</h3><div class="pool">${[[0, "Vypnuto"], [0.45, "Tišší"], [1, "Normální"]].map((v) => {
          var _a;
          return `<button data-act="svol" data-k="${v[0]}" style="${((_a = S.vol) != null ? _a : 1) === v[0] ? "border-color:var(--gold)" : ""}">${v[1]}</button>`;
        }).join("")}</div>
        <h3>Čtení otázek hlasem (ElevenLabs)</h3><label><span><input type="checkbox" id="ton" ${tts.off ? "" : "checked"} style="width:auto"> Číst otázky nahlas</span></label><label>API klíč z ElevenLabs (zůstane jen v tomto zařízení)<input type="password" id="tk" value="${esc(tts.key)}" autocomplete="off"></label><label>ID hlasu (Voice ID)<input id="tv" value="${esc(tts.voice)}" autocomplete="off"></label><label>Přehrávat<select id="twh"><option value="tv" ${tts.where === "tv" ? "selected" : ""}>na televizi</option><option value="mod" ${tts.where === "mod" ? "selected" : ""}>na tomto zařízení</option></select></label><div class="row"><button data-act="tsave">Uložit hlas</button><button data-act="ttest">Vyzkoušet</button></div><p class="note" id="tmsg"></p>
        <button class="bbad" data-act="new">Nová hra (smaže skóre)</button><button data-act="x">Zavřít</button>`),
        psave: () => {
          const n = P().map((p, i) => $("pn" + i).value.trim() || p.name);
          closeSheet();
          act(() => {
            n.forEach((x, i) => P()[i].name = x);
          });
        },
        padd: () => {
          act(() => {
            P().push({ name: "Hráč " + (P().length + 1), score: 0 });
          });
          A.set();
        },
        pdel: () => {
          act(() => {
            P().pop();
          });
          A.set();
        },
        qdemo: () => {
          data = window.DEMO;
          try {
            localStorage.removeItem("rk.data");
          } catch (e2) {
          }
          build();
          hist = [];
          reset();
          closeSheet();
          commit();
          pubData();
        },
        new: () => sheet(`<h3>Začít novou hru?</h3><p class="note">Smaže skóre, pyramidu i odehrané otázky.</p><div class="big2"><button class="bbad" data-act="newY">Ano</button><button data-act="x">Zrušit</button></div>`),
        newY: () => {
          closeSheet();
          const names = P().map((p) => p.name);
          hist = [];
          reset();
          S.players = names.map((n) => ({ name: n, score: 0 }));
          commit();
        },
        dllog: () => dl("zaznam-hry.txt", logText({ title: S.title, t: Date.now(), players: P(), log: S.log })),
        dlarch: () => {
          const g = (LS.get("rk.arch") || [])[+k];
          if (g) dl("zaznam-hry-" + new Date(g.t).toISOString().slice(0, 10) + ".txt", logText(g));
        },
        fam: () => {
          const v = $("fpw").value;
          if (!v.trim()) return;
          $("fpw").blur();
          famMsg = "Načítám…";
          famTry(v, true);
        },
        famnew: () => {
          const d = famNew;
          famNew = null;
          applyData(d);
        },
        x: closeSheet
      };
      if (A[a]) A[a]();
    });
    document.addEventListener("change", (e) => {
      if (e.target.id !== "qf" || !e.target.files[0]) return;
      const fr = new FileReader();
      fr.onload = () => {
        try {
          const d = JSON.parse(fr.result);
          if (!d.rounds && !d.pyr) throw 0;
          data = d;
          LS.set("rk.data", d);
          build();
          hist = [];
          reset();
          closeSheet();
          commit();
          pubData();
        } catch (err) {
          sheet(`<h3>Soubor se nepodařilo načíst</h3><p class="note">Nevypadá jako sada otázek pro tento kvíz.</p><button data-act="x">Zavřít</button>`);
        }
      };
      fr.readAsText(e.target.files[0]);
    });
    render();
    try {
      bus = await openBus(M.room, M.b);
    } catch (e) {
      conn = "none";
      render();
      return;
    }
    conn = "ok";
    bus.on("ms", (m) => {
      var _a;
      if (m.cid !== cid && m.S && m.S.players && m.S.az && m.rev > ((_a = S.rev) != null ? _a : -1)) {
        const n = Math.max(S.n || 0, m.S.n || 0);
        S = m.S;
        S.rev = m.rev;
        S.n = n + 5;
        hist = [];
        sel = null;
        mOrd = [];
        ready = true;
        save();
        render();
        pubState();
      }
    });
    bus.on("md", (m) => {
      if (m.cid !== cid && m.data) {
        data = m.data;
        LS.set("rk.data", data);
        build();
        render();
      }
    });
    if (!ready) {
      let tries = 0;
      const ask = () => {
        if (ready) return;
        if (tries++ < 3) {
          bus.pub("mq", { from: cid });
          setTimeout(ask, 900);
        } else {
          ready = true;
          render();
          pubState();
          bus.pub("ms", { cid, rev: S.rev, S });
          pubData();
        }
      };
      ask();
    } else {
      bus.pub("ms", { cid, rev: S.rev, S });
      pubData();
    }
    bus.on("mq", (m) => {
      if (m.from !== cid && ready) {
        bus.pub("ms", { cid, rev: S.rev, S });
        pubData();
      }
    });
    bus.on("a", (m) => {
      if (m.k === "hi") {
        const was = m.r === "tv" ? Date.now() - seenTV < 13e3 : Date.now() - (seen[m.p] || 0) < 13e3;
        if (m.r === "tv") seenTV = Date.now();
        else if (m.p >= 0 && m.p < P().length) seen[m.p] = Date.now();
        if (!was) {
          render();
          pubState();
        }
        return;
      }
      if (m.k === "ans" && S.phase === "q" && S.stage === "ask" && m.qi === S.qi && m.p >= 0 && m.p < P().length) {
        const q = QL[S.qi];
        let v = m.v;
        if (q.t === "hilo") {
          if (m.p === S.tipper) {
            if (typeof v !== "number") return;
          } else if (!DIR[v] || S.ans[S.tipper] == null) return;
        } else if (q.t === "num" && typeof v !== "number") return;
        S.ans[m.p] = v;
        seen[m.p] = Date.now();
        commit();
      }
    });
    setInterval(() => {
      const c = bus.ok ? "ok" : "none";
      if (c !== conn) {
        conn = c;
        render();
      }
      pubState();
    }, 3e3);
    setInterval(() => {
      if (ready) bus.pub("ms", { cid, rev: S.rev, S });
    }, 7e3);
    setTimeout(() => {
      const fp = LS.get("rk.fampw");
      if (fp) famTry(fp, famForce);
    }, 4e3);
    let lastOn = "";
    setInterval(() => {
      const k = P().map((_, i) => Date.now() - (seen[i] || 0) < 13e3).join() + (Date.now() - seenTV < 13e3);
      if (k !== lastOn) {
        lastOn = k;
        render();
      }
    }, 2e3);
    render();
    pubState();
  }
  async function runPlayer(arg) {
    const [secret, bs] = arg.split("."), b = +bs || 0, KEY = "rk.p." + secret;
    let me = LS.get(KEY), st = null, sid = null, lastN = -1, lastKey = "", my = { qi: -1, v: null, sent: false, at: 0 }, ord = [], bus;
    me = me && typeof me.i === "number" ? me.i : null;
    awake();
    let vib = "";
    const wrap = (h2) => {
      app.innerHTML = `<div class="ph pl">${h2}</div>`;
    };
    wrap(`<div class="center"><h1>Připojuji…</h1></div>`);
    try {
      bus = await openBus(secret, b);
    } catch (e) {
      wrap(`<div class="center"><h1>Nejde se připojit</h1><p class="note">Zkontrolujte internet a načtěte stránku znovu.</p></div>`);
      return;
    }
    wrap(`<div class="center"><h1>Čekám na moderátora…</h1></div>`);
    const hi = () => {
      if (me !== null) bus.pub("a", { k: "hi", r: "p", p: me });
    };
    const send = () => {
      my.sent = true;
      my.at = Date.now();
      bus.pub("a", { k: "ans", p: me, qi: my.qi, v: my.v });
      draw(true);
    };
    bus.on("s", (m) => {
      if (m.sid !== sid) {
        sid = m.sid;
        lastN = -1;
      }
      if (m.n < lastN) return;
      lastN = m.n;
      st = m;
      syncTimer(m.timer);
      if (st.phase === "q" && my.sent && st.stage === "ask" && st.q.id === my.qi && !st.answered[me] && Date.now() - my.at > 3500) {
        my.at = Date.now();
        bus.pub("a", { k: "ans", p: me, qi: my.qi, v: my.v });
      }
      draw();
    });
    setInterval(hi, 4e3);
    function draw(force) {
      if (!st) return;
      if (me !== null && me >= st.players.length) me = null;
      if (st.phase === "q" && st.q.id !== my.qi) {
        my = { qi: st.q.id, v: null, sent: false, at: 0 };
        ord = [];
      }
      const key = JSON.stringify([me, st.phase, st.q && st.q.id, st.stage, st.players.map((p) => [p.name, p.score]), st.tip, st.truth, me !== null && st.answered && st.answered[me], st.pyr && [st.pyr.pl, st.pyr.turn, st.pyr.win, st.pyr.cur && [st.pyr.cur.stage, st.pyr.cur.team]], st.az, st.fast && [st.fast.pl, st.fast.on], st.mapr && st.mapr.pl, st.spin && [st.spin.pl, st.spin.prize]]);
      if (!force && key === lastKey) return;
      lastKey = key;
      if (st.phase !== "lobby") played();
      if (me === null) {
        wrap(`<h1>${esc(st.title)}</h1><p class="pq">Kdo jsi?</p><div class="ch">${st.players.map((p, i) => `<button class="p${i}" data-pa="me" data-k="${i}" style="border-color:var(--pc)"><span class="l">${i + 1}</span><span>${esc(p.name)}</span></button>`).join("")}</div>`);
        return;
      }
      const P = st.players, head = `<div class="me p${me}"><span class="sp">${esc(P[me].name)}</span><span class="sc">${P[me].score} b</span><button data-pa="chg">Změnit</button></div>`;
      let h2 = head;
      const hero = (t, sub, on) => `<div class="hero p${me}${on ? " on" : ""}"><h1>${t}</h1><p>${sub}</p></div>`;
      const buzz = (k) => {
        if (vib !== k) {
          vib = k;
          try {
            navigator.vibrate && navigator.vibrate([90, 60, 90]);
          } catch (e) {
          }
        }
      };
      if (st.phase === "lobby") h2 += hero("Jsi ve hře", "Sleduj televizi, za chvíli začínáme.");
      else if (st.phase === "bdone") h2 += hero("Hotovo", "Odpovědi se teď odkryjí na televizi.");
      else if (st.phase === "az") {
        const P4 = P.length >= 4, br = bracket(st.az, P), nx = P4 ? [0, 1, 2].find((j) => st.az.win[j] == null) : st.az.win[2] == null ? 2 : -1, m = br.findIndex((x, j) => x && x.includes(me) && st.az.win[j] == null);
        h2 += st.az.win[2] === me ? hero("Vyhráváš AZ-kvíz!", "Čekají tě bonusy.", 1) : m >= 0 && st.az.order ? hero(m === nx ? "Teď hraješ ty" : "Hraješ " + (m === 2 ? "finále" : "2. semifinále"), "Soupeř: " + br[m].filter((x) => x !== me).map((x) => x == null ? "ještě se neví" : esc(P[x].name)).join(""), m === nx) : hero(esc(st.azName || "AZ-kvíz"), "Sleduj televizi.");
      } else if (st.phase === "pyr" && st.pyr) {
        const p = st.pyr, t = p.pl.indexOf(me), c = p.cur && p.cur.stage !== "done" ? p.cur : null, nm = (i) => esc(P[p.pl[i]].name);
        if (t < 0) h2 += hero(nm(0) + " × " + nm(1), p.win !== null ? "Vítězí " + nm(p.win) + "." : "Teď fandíš. Neradit!");
        else if (p.win !== null) h2 += hero(p.win === t ? "Vyhráváš!" : "Dnes to nevyšlo", p.win === t ? "Gratulujeme." : "V dalších kolech to doženeš.", p.win === t);
        else if (c && c.team === t) {
          h2 += hero(c.stage === "steal" ? "Šance pro tebe!" : "Odpovídáš", c.fin ? "Odpověď začíná na " + lab(p, c.k) + ". Řekni ji nahlas." : "Řekni odpověď nahlas.", 1);
          buzz("a" + c.k + c.stage + p.turn);
        } else if (!c && p.turn === t) {
          h2 += hero("Jsi na tahu", p.m === 2 ? "Řekni písmeno, třeba K jako Karel." : "Řekni číslo pole, které chceš.", 1);
          buzz("t" + JSON.stringify(p.cells));
        } else h2 += hero("Hraje soupeř", "Buď ve střehu, můžeš dostat šanci.");
      } else if (["fast", "map", "spin"].includes(st.phase)) {
        const pl = (st.phase === "fast" ? st.fast : st.phase === "map" ? st.mapr : st.spin || {}) || {}, mine = pl.pl === me, w = st.phase === "fast" ? "Rychlá minuta" : st.phase === "map" ? "Mapa kraje" : "Losování výhry";
        h2 += mine ? hero(st.phase === "spin" ? st.spin.prize ? esc(st.spin.prize) : "Řekni STOP!" : w, st.phase === "spin" ? st.spin.prize ? "To je tvoje výhra." : "Až budeš chtít, světlo se zastaví." : "Hraješ ty. Odpovídej nahlas.", 1) : hero(w, "Hraje " + esc((P[pl.pl] || {}).name || "") + ".");
      } else if (st.phase === "score" || st.phase === "end") {
        const r = 1 + P.filter((p) => p.score > P[me].score).length;
        h2 += hero(P[me].score + " b", r + ". místo" + (st.phase === "end" && r === 1 ? " – vítěz večera!" : ""), st.phase === "end" && r === 1);
      } else {
        const q = st.q, names = q.items || st.names || [];
        h2 += `<p class="note">${esc(q.part)} · ${q.ii + 1}/${q.of} <span class="tnum"></span></p><div class="pq">${esc(q.q)}</div>`;
        if (st.stage === "ask") {
          if (st.timer.sec) h2 += `<div class="tbarw"><i></i></div>`;
          if (!my.sent) buzz("q" + st.sid + q.id);
          if (my.sent) h2 += `<div class="sent"><small>${st.answered[me] ? "Odesláno ✓" : "Odesílám…"}</small><b>${ansText(q, my.v)}</b></div><button data-pa="edit">Změnit odpověď</button>`;
          else if (q.t === "abcd") h2 += `<div class="ch">${q.o.map((o, i) => `<button data-pa="pick" data-k="${i}"><span class="l">${ABCD[i]}</span><span>${esc(o)}</span></button>`).join("")}</div>`;
          else if (q.t === "who") h2 += `<div class="ch">${names.map((n) => `<button data-pa="pickS" data-k="${esc(n)}"><span class="l">›</span><span>${esc(n)}</span></button>`).join("")}</div>`;
          else if (q.t === "num" || q.t === "hilo" && q.tipper === me) h2 += `${q.t === "hilo" ? '<p class="note">Tipuješ ty. Ostatní pak řeknou, jestli je pravda víc, nebo míň.</p>' : ""}<input class="numin" id="nin" inputmode="decimal" placeholder="${esc(q.unit || "číslo")}"><button class="prim" data-pa="num">Odeslat tip</button>`;
          else if (q.t === "hilo") h2 += st.tip == null ? `<div class="center"><p class="note">${esc(P[q.tipper].name)} právě tipuje…</p></div>` : `<div class="center"><p class="note">Tip soupeře</p><h1>${fmt(st.tip)} ${esc(q.unit || "")}</h1><p class="note">Je skutečnost víc, nebo míň?</p></div><div class="ch two"><button data-pa="pickS" data-k="up">VÍC</button><button data-pa="pickS" data-k="down">MÍŇ</button></div>`;
          else if (q.t === "order") h2 += `<p class="note">Ťukej jména v pořadí od prvního.</p><div class="ord">${names.map((_, j) => `<div class="slot"><b>${j + 1}.</b><span>${esc(ord[j] || "")}</span></div>`).join("")}</div><div class="pool">${names.filter((n) => !ord.includes(n)).map((n) => `<button data-pa="ord" data-k="${esc(n)}">${esc(n)}</button>`).join("")}</div><div class="row"><button data-pa="ordx">Smazat</button><button class="bok" data-pa="ordok" ${ord.length === names.length ? "" : "disabled"}>Odeslat pořadí</button></div>`;
        } else {
          const g = st.stage === "truth" && st.gain ? st.gain[me] : null;
          h2 += `<div class="okmsg" style="background:var(--card)">Tvoje odpověď: ${ansText(q, st.ans[me])}</div>`;
          if (st.stage === "truth") h2 += `<div class="center">${st.truth != null ? `<p class="note">Správně</p><h1>${ansText(q, st.truth)}</h1>` : ""}${q.scored && st.truth != null ? `<h1 style="color:var(--gold)">+${g || 0} b</h1>` : ""}</div>`;
          else h2 += `<div class="center"><h1>Sleduj televizi</h1><p class="note">Odkrývají se odpovědi.</p></div>`;
        }
      }
      wrap(h2);
    }
    document.addEventListener("click", (e) => {
      const el = e.target.closest("[data-pa]");
      if (!el || el.disabled) return;
      const a = el.dataset.pa, k = el.dataset.k;
      if (a === "me") {
        me = +k;
        LS.set(KEY, { i: me });
        hi();
        draw(true);
      } else if (a === "chg") {
        me = null;
        draw(true);
      } else if (a === "pick") {
        my.v = +k;
        send();
      } else if (a === "pickS") {
        my.v = k;
        send();
      } else if (a === "num") {
        const v = num($("nin").value);
        if (v === null) {
          $("nin").focus();
          return;
        }
        my.v = v;
        send();
      } else if (a === "edit") {
        my.sent = false;
        ord = [];
        draw(true);
      } else if (a === "ord") {
        ord.push(k);
        draw(true);
      } else if (a === "ordx") {
        ord = [];
        draw(true);
      } else if (a === "ordok") {
        my.v = ord.slice();
        send();
      }
    });
    hi();
  }
  async function runCam(arg) {
    const [secret, bs] = arg.split("."), b = +bs || 0, id = rnd(5);
    let slot = null, stream = null, pc = null, bus, face = "user", wl = null;
    const wrap = (h2) => {
      app.innerHTML = `<div class="ph pl">${h2}</div>`;
    };
    wrap(`<div class="center"><h1>Připojuji…</h1></div>`);
    try {
      bus = await openBus(secret, b);
    } catch (e) {
      wrap(`<div class="center"><h1>Nejde se připojit</h1></div>`);
      return;
    }
    const pick = () => wrap(`<h1>Kamera pro AZ-kvíz</h1><p class="note">Koho bude tenhle mobil snímat?</p><div class="ch"><button class="p0" data-ca="0" style="border-color:var(--pc)"><span class="l">1</span><span>Hráč vlevo (oranžový)</span></button><button class="p1" data-ca="1" style="border-color:var(--pc)"><span class="l">2</span><span>Hráč vpravo (modrý)</span></button></div><p class="note">Opři mobil <b>na výšku</b> asi metr od hráče a nech stránku otevřenou.</p>`);
    const view = (msg) => {
      wrap(`<div class="me p${slot}"><span class="sp">Kamera: hráč ${slot ? "vpravo" : "vlevo"}</span><button data-ca="chg">Změnit</button></div><video id="pv" class="${face === "user" ? "mir" : ""}" autoplay playsinline muted></video><p class="land">Otoč mobil na výšku, obraz na televizi je na výšku.</p><p class="note" id="cst">${esc(msg)}</p><button data-ca="flip">Přepnout přední / zadní kameru</button>`);
      if (stream) $("pv").srcObject = stream;
    };
    async function cam() {
      try {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: face, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } }, audio: false });
      } catch (e) {
        stream = null;
        view("Kamera není povolená. Povolte ji v prohlížeči a načtěte stránku znovu.");
        return;
      }
      try {
        wl = wl || navigator.wakeLock && await navigator.wakeLock.request("screen");
      } catch (e) {
      }
      view("Posílám obraz na televizi…");
      connect();
    }
    async function connect() {
      if (!stream || slot === null) return;
      try {
        if (pc) pc.close();
        const me = pc = new RTCPeerConnection(RTC);
        stream.getTracks().forEach((t) => me.addTrack(t, stream));
        me.onconnectionstatechange = () => {
          const el = $("cst");
          if (el && pc === me) el.textContent = me.connectionState === "connected" ? "Obraz běží na televizi." : me.connectionState === "failed" ? "Spojení se nepovedlo, zkouším znovu…" : "Posílám obraz na televizi…";
        };
        await me.setLocalDescription(await me.createOffer());
        await iceDone(me);
        if (pc === me) bus.pub("w", { k: "offer", id, slot, sdp: me.localDescription.sdp });
      } catch (e) {
      }
    }
    bus.on("w", (m) => {
      if (m.k === "answer" && m.id === id && pc && pc.signalingState === "have-local-offer") pc.setRemoteDescription({ type: "answer", sdp: m.sdp }).catch(() => {
      });
      if (m.k === "tvhello") connect();
    });
    setInterval(() => {
      if (stream && slot !== null && (!pc || !["connected", "connecting"].includes(pc.connectionState) || pc.signalingState === "have-local-offer")) connect();
    }, 6e3);
    document.addEventListener("click", (e) => {
      const el = e.target.closest("[data-ca]");
      if (!el) return;
      const a = el.dataset.ca;
      if (a === "chg") {
        slot = null;
        if (pc) pc.close();
        pick();
      } else if (a === "flip") {
        face = face === "user" ? "environment" : "user";
        cam();
      } else {
        slot = +a;
        cam();
      }
    });
    pick();
  }
  const h = location.hash.slice(1);
  addEventListener("hashchange", () => location.reload());
  if (!window.crypto || !crypto.subtle) app.innerHTML = `<div class="start"><div class="in"><h1>Tento prohlížeč nestačí</h1><p>Stránka potřebuje zabezpečené připojení (https) a novější prohlížeč.</p></div></div>`;
  else if (h.startsWith("tv")) runTV(null);
  else if (h.startsWith("m") || h.startsWith("pair")) runMod(null);
  else if (h.startsWith("p") || h.startsWith("c")) anyBroker().then((b) => (h.startsWith("c") ? runCam : runPlayer)(ROOM + "." + b)).catch(() => {
    app.innerHTML = `<div class="start"><div class="in"><h1>Nejde se připojit</h1><p>Zkontrolujte internet a načtěte stránku znovu.</p></div></div>`;
  });
  else runStart();
})();
