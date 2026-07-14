/* PFAS Tap Water Map — EPA UCMR5 (Jan 2026 release) */
"use strict";

const MCL = { "PFOA": 4, "PFOS": 4, "PFHxS": 10, "PFNA": 10, "HFPO-DA": 10 };

const CHEM_NAMES = {
  "PFOA": "perfluorooctanoic acid",
  "PFOS": "perfluorooctanesulfonic acid",
  "PFHxS": "perfluorohexanesulfonic acid",
  "PFNA": "perfluorononanoic acid",
  "HFPO-DA": "GenX (hexafluoropropylene oxide dimer acid)",
  "PFBS": "perfluorobutanesulfonic acid",
  "PFBA": "perfluorobutanoic acid",
  "PFPeA": "perfluoropentanoic acid",
  "PFHxA": "perfluorohexanoic acid",
  "PFHpA": "perfluoroheptanoic acid",
  "PFDA": "perfluorodecanoic acid",
  "PFUnA": "perfluoroundecanoic acid",
  "PFDoA": "perfluorododecanoic acid",
  "PFTrDA": "perfluorotridecanoic acid",
  "PFTA": "perfluorotetradecanoic acid",
  "PFPeS": "perfluoropentanesulfonic acid",
  "PFHpS": "perfluoroheptanesulfonic acid",
  "4:2 FTS": "4:2 fluorotelomer sulfonic acid",
  "6:2 FTS": "6:2 fluorotelomer sulfonic acid",
  "8:2 FTS": "8:2 fluorotelomer sulfonic acid",
  "ADONA": "4,8-dioxa-3H-perfluorononanoic acid",
  "9Cl-PF3ONS": "9-chlorohexadecafluoro-3-oxanonane-1-sulfonic acid",
  "11Cl-PF3OUdS": "11-chloroeicosafluoro-3-oxaundecane-1-sulfonic acid",
  "PFEESA": "perfluoro(2-ethoxyethane)sulfonic acid",
  "PFMPA": "perfluoro-3-methoxypropanoic acid",
  "PFMBA": "perfluoro-4-methoxybutanoic acid",
  "NFDHA": "nonafluoro-3,6-dioxaheptanoic acid",
  "NEtFOSAA": "N-ethyl perfluorooctanesulfonamidoacetic acid",
  "NMeFOSAA": "N-methyl perfluorooctanesulfonamidoacetic acid"
};

const STATE_NAMES = {
  AL:"Alabama", AK:"Alaska", AZ:"Arizona", AR:"Arkansas", CA:"California",
  CO:"Colorado", CT:"Connecticut", DE:"Delaware", DC:"Washington, DC",
  FL:"Florida", GA:"Georgia", HI:"Hawaii", ID:"Idaho", IL:"Illinois",
  IN:"Indiana", IA:"Iowa", KS:"Kansas", KY:"Kentucky", LA:"Louisiana",
  ME:"Maine", MD:"Maryland", MA:"Massachusetts", MI:"Michigan",
  MN:"Minnesota", MS:"Mississippi", MO:"Missouri", MT:"Montana",
  NE:"Nebraska", NV:"Nevada", NH:"New Hampshire", NJ:"New Jersey",
  NM:"New Mexico", NY:"New York", NC:"North Carolina", ND:"North Dakota",
  OH:"Ohio", OK:"Oklahoma", OR:"Oregon", PA:"Pennsylvania",
  RI:"Rhode Island", SC:"South Carolina", SD:"South Dakota",
  TN:"Tennessee", TX:"Texas", UT:"Utah", VT:"Vermont", VA:"Virginia",
  WA:"Washington", WV:"West Virginia", WI:"Wisconsin", WY:"Wyoming",
  PR:"Puerto Rico", VI:"U.S. Virgin Islands", GU:"Guam",
  AS:"American Samoa", MP:"Northern Mariana Islands", NN:"Navajo Nation"
};
function stateName(s) {
  if (STATE_NAMES[s]) return STATE_NAMES[s];
  if (/^\d+$/.test(s)) return "Tribal water system (EPA Region " + (+s) + ")";
  return s;
}

const TIERS = [
  { label: "No PFAS detected", icon: "✓",
    desc: "None of the 29 PFAS were found above lab reporting limits.", color: "var(--tier0)", hex: "#0ca30c" },
  { label: "PFAS detected — none with a federal limit", icon: "●",
    desc: "PFAS were found, but only kinds that have no federal drinking-water limit yet.", color: "var(--tier1)", hex: "#fab219" },
  { label: "Regulated PFAS detected, below the limit", icon: "◆",
    desc: "PFAS that the EPA regulates were found, at levels below the 2024 limits.", color: "var(--tier2)", hex: "#ec835a" },
  { label: "At or above a 2024 EPA limit", icon: "▲",
    desc: "At least one sample measured a regulated PFAS at or above its 2024 EPA limit.", color: "var(--tier3)", hex: "#d03b3b" }
];

// systems.json row indexes
const P = { ID:0, NAME:1, ST:2, SIZE:3, LAT:4, LON:5, TIER:6, WCHEM:7, WPPT:8, NDET:9, NTEST:10 };

let SYSTEMS = [], ZIPS = {}, MRL = {};
const byId = new Map();
const detailCache = {};
let map, markerLayer, highlight;
let onlyExceed = false;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const fmt = (v) => v >= 100 ? Math.round(v).toLocaleString() : (Math.round(v * 10) / 10).toLocaleString();

async function boot() {
  const base = "data/";
  const [systems, zips, mrl] = await Promise.all([
    fetch(base + "systems.json").then(r => r.json()),
    fetch(base + "zips.json").then(r => r.json()),
    fetch(base + "mrl.json").then(r => r.json())
  ]);
  SYSTEMS = systems; ZIPS = zips; MRL = mrl;
  for (const s of SYSTEMS) byId.set(s[P.ID], s);

  const nDet = SYSTEMS.filter(s => s[P.NDET] > 0).length;
  const nEx = SYSTEMS.filter(s => s[P.TIER] === 3).length;
  $("stat-total").textContent = SYSTEMS.length.toLocaleString();
  $("stat-det").textContent = nDet.toLocaleString();
  $("stat-exceed").textContent = nEx.toLocaleString();
  $("stats").hidden = false;

  initMap();
  renderLegend(nEx);

  $("q").addEventListener("input", onSearch);
  $("only-exceed").addEventListener("change", (e) => {
    onlyExceed = e.target.checked; drawMarkers();
  });

  const pws = new URLSearchParams(location.search).get("pws");
  if (pws && byId.has(pws)) showSystem(pws, { scroll: false });
  const zip = new URLSearchParams(location.search).get("zip");
  if (zip) { $("q").value = zip; onSearch(); }
}

/* ---------- search ---------- */

function onSearch() {
  const q = $("q").value.trim();
  const box = $("results");
  box.innerHTML = "";
  if (!/^\d{5}$/.test(q) && q.length < 3) return;

  let hits = [];
  if (/^\d{5}$/.test(q)) {
    hits = (ZIPS[q] || []).map(id => byId.get(id)).filter(Boolean);
    if (!hits.length) {
      box.innerHTML = '<div class="miss">No tested water system lists ZIP ' + esc(q) +
        '. Systems serving under 3,300 people mostly weren’t required to test, and private wells never are. ' +
        'Try a neighboring ZIP, or type your utility’s name from your water bill.</div>';
      return;
    }
  } else {
    const needle = q.toLowerCase();
    hits = SYSTEMS.filter(s => s[P.NAME].toLowerCase().includes(needle)).slice(0, 25);
    if (!hits.length) {
      box.innerHTML = '<div class="miss">No water system matches “' + esc(q) + '”. Try a shorter part of the name, or your ZIP code.</div>';
      return;
    }
  }
  hits.sort((a, b) => b[P.TIER] - a[P.TIER]);
  for (const s of hits) {
    const t = TIERS[s[P.TIER]];
    const btn = document.createElement("button");
    btn.className = "result-btn"; btn.setAttribute("role", "option");
    btn.innerHTML = '<span class="dot" style="background:' + t.color + '"></span>' +
      '<span><span class="result-name">' + esc(s[P.NAME]) + '</span><br>' +
      '<span class="result-sub">' + esc(stateName(s[P.ST])) + " · " + t.icon + " " + t.label + "</span></span>";
    btn.addEventListener("click", () => showSystem(s[P.ID]));
    box.appendChild(btn);
  }
}

/* ---------- detail card ---------- */

async function getDetail(s) {
  const st = s[P.ST];
  if (!detailCache[st]) {
    detailCache[st] = await fetch("data/details/" + st + ".json").then(r => r.json());
  }
  return detailCache[st][s[P.ID]];
}

async function showSystem(id, opts = {}) {
  const s = byId.get(id);
  if (!s) return;
  const d = await getDetail(s);
  const t = TIERS[s[P.TIER]];
  const card = $("card");

  let h = '<div class="card">';
  h += "<h3>" + esc(s[P.NAME]) + "</h3>";
  h += '<div class="meta">' + esc(stateName(s[P.ST])) + " · " +
       (s[P.SIZE] === "L" ? "serves over 10,000 people" : "smaller system") +
       " · sampled " + esc(d.range[0] === d.range[1] ? d.range[0] : d.range[0] + " to " + d.range[1]) +
       " · system ID " + esc(s[P.ID]) + "</div>";

  h += '<div class="banner banner-' + s[P.TIER] + '"><span class="icon">' + t.icon + "</span>" +
       '<span><span class="blabel">' + t.label + "</span>" + t.desc;
  if (s[P.TIER] === 3) {
    const names = d.exceeds.map(c => c === "HI" ? "the combined-mixture hazard index" : c);
    h += " Here that means: <strong>" + esc(names.join(", ")) + "</strong>.";
  }
  h += "</span></div>";

  if (d.chems.length) {
    for (const [chem, maxp, avg, ndet, n] of d.chems) {
      const lim = MCL[chem];
      const over = lim !== undefined && maxp >= lim;
      h += '<div class="chem"><div class="chem-top"><div class="chem-name"><b>' + esc(chem) + "</b>";
      if (lim !== undefined) {
        h += over ? '<span class="tag tag-over">at/above EPA limit</span>'
                  : '<span class="tag tag-under">below EPA limit</span>';
      } else {
        h += '<span class="tag tag-none">no federal limit</span>';
      }
      h += '<span class="full">' + esc(CHEM_NAMES[chem] || "") + "</span></div>";
      h += '<div class="chem-val"><b>' + fmt(maxp) + '</b> <span>ppt<br>highest result</span></div></div>';
      h += '<div class="chem-sub">Detected in ' + ndet + " of " + n + " samples" +
           (ndet > 1 ? " · average when detected: " + fmt(avg) + " ppt" : "") + "</div>";
      if (lim !== undefined) {
        const pct = Math.min(maxp / lim * 50, 100);
        h += '<div class="limitbar-wrap"><div class="limitbar">' +
             '<div class="fill" style="width:' + pct.toFixed(1) + "%;background:" +
             (over ? "var(--tier3)" : "var(--tier2)") + '"></div></div><div class="tick"></div></div>' +
             '<div class="limitbar-cap">marker = 2024 EPA limit (' + lim + " ppt)</div>";
      }
      h += "</div>";
    }
    const rest = s[P.NTEST] - d.chems.length;
    h += '<div class="foot">The other ' + rest + " PFAS tested were not detected above lab reporting limits.";
    if (d.chems.some(c => c[0] === "PFOA" || c[0] === "PFOS")) {
      h += " Note: for PFOA and PFOS, the lowest reportable level (4 ppt) equals the EPA limit, so any detection is at or above it.";
    }
    if (d.hi >= 1) {
      h += " Worst-case hazard index for the PFHxS/PFNA/GenX/PFBS mixture: " + d.hi + " (the 2024 rule flags 1 or higher).";
    }
    h += "</div>";
  } else {
    h += '<div class="foot">All ' + s[P.NTEST] + " PFAS tested came back below lab reporting limits (typically 2–5 ppt). That doesn’t guarantee zero PFAS, but none were measurable.</div>";
  }
  h += "</div>";
  card.innerHTML = h;

  history.replaceState(null, "", "?pws=" + encodeURIComponent(id));
  if (opts.scroll !== false) card.scrollIntoView({ behavior: "smooth", block: "start" });

  if (map && s[P.LAT] != null) {
    if (highlight) highlight.remove();
    const theme = document.documentElement.dataset.theme;
    const dark = theme === "dark" ||
      (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    highlight = L.circleMarker([s[P.LAT], s[P.LON]], {
      radius: 11, color: dark ? "#ffffff" : "#0b0b0b", weight: 2, fill: false, opacity: 0.85
    }).addTo(map);
    map.setView([s[P.LAT], s[P.LON]], Math.max(map.getZoom(), 9));
  }
}
window.showSystem = showSystem;

/* ---------- map ---------- */

function initMap() {
  map = L.map("map", { preferCanvas: true, worldCopyJump: true })
    .setView([39.5, -96.5], 4);
  L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: "abcd", maxZoom: 18
  }).addTo(map);
  markerLayer = L.layerGroup().addTo(map);
  drawMarkers();
}

function drawMarkers() {
  markerLayer.clearLayers();
  const rows = SYSTEMS.filter(s => s[P.LAT] != null && (!onlyExceed || s[P.TIER] === 3))
    .sort((a, b) => a[P.TIER] - b[P.TIER]);
  for (const s of rows) {
    const t = TIERS[s[P.TIER]];
    const m = L.circleMarker([s[P.LAT], s[P.LON]], {
      radius: s[P.TIER] === 3 ? 4.5 : 3.5,
      fillColor: t.hex, fillOpacity: 0.8,
      color: "rgba(11,11,11,0.35)", weight: 0.8
    });
    m.bindPopup(() => popupHtml(s), { maxWidth: 260 });
    markerLayer.addLayer(m);
  }
}

function popupHtml(s) {
  const t = TIERS[s[P.TIER]];
  let h = '<b class="pname">' + esc(s[P.NAME]) + "</b><br>" + esc(stateName(s[P.ST]));
  h += '<div class="pop-tier"><span class="dot" style="background:' + t.hex + '"></span>' + t.icon + " " + t.label + "</div>";
  if (s[P.WCHEM]) {
    h += "Highest: <b>" + esc(s[P.WCHEM]) + " at " + fmt(s[P.WPPT]) + " ppt</b>" +
         (MCL[s[P.WCHEM]] ? " (EPA limit " + MCL[s[P.WCHEM]] + ")" : "") + "<br>";
  }
  h += '<button class="pop-btn" onclick="showSystem(\'' + s[P.ID] + '\')">See full results</button>';
  return h;
}

function renderLegend() {
  const counts = [0, 0, 0, 0];
  for (const s of SYSTEMS) counts[s[P.TIER]]++;
  $("legend").innerHTML = TIERS.map((t, i) =>
    '<span class="item"><span class="dot" style="background:' + t.color + '"></span>' +
    t.icon + " " + t.label + " (" + counts[i].toLocaleString() + ")</span>"
  ).reverse().join("");
}

boot();
