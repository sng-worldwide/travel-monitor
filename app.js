/* Travel Monitor app. Storage, sign-in and Claude come from adapter.js. */
(function(){
const DAY = 86400000, LIMIT = 90, WINDOW = 180;
const AREAS = [
  {id:"Schengen", c:"var(--a-sch)"}, {id:"EU (non-Schengen)", c:"var(--a-eu)"},
  {id:"UK", c:"var(--a-uk)"}, {id:"USA", c:"var(--a-us)"},
  {id:"Europe (other)", c:"var(--a-eur)"}, {id:"MENA", c:"var(--a-mena)"}, {id:"Africa", c:"var(--a-afr)"},
  {id:"Asia", c:"var(--a-asia)"}, {id:"Oceania", c:"var(--a-oce)"}, {id:"North America", c:"var(--a-nam)"},
  {id:"Latin America & Caribbean", c:"var(--a-lat)"}, {id:"Other", c:"var(--a-oth)"}];
const CORE_AREAS = ["Schengen", "EU (non-Schengen)", "UK", "USA"];
const PLACES = {
  "Schengen":["Austria","Belgium","Bulgaria","Croatia","Czechia","Denmark","Estonia","Finland","France","Germany","Greece","Hungary","Iceland","Italy","Latvia","Liechtenstein","Lithuania","Luxembourg","Malta","Netherlands","Norway","Poland","Portugal","Romania","Slovakia","Slovenia","Spain","Sweden","Switzerland"],
  "EU (non-Schengen)":["Ireland","Cyprus"],
  "UK":["United Kingdom","England","Scotland","Wales","Northern Ireland"],
  "USA":["United States"],
  "Europe (other)":["Albania","Andorra","Armenia","Azerbaijan","Belarus","Bosnia and Herzegovina","Georgia","Kosovo","Moldova","Monaco","Montenegro","North Macedonia","Russia","San Marino","Serbia","Ukraine","Vatican City","Gibraltar","Faroe Islands","Greenland","Jersey","Guernsey","Isle of Man"],
  "MENA":["Algeria","Bahrain","Egypt","Iran","Iraq","Israel","Jordan","Kuwait","Lebanon","Libya","Morocco","Oman","Palestine","Qatar","Saudi Arabia","Syria","Tunisia","Turkey","Türkiye","United Arab Emirates","UAE","Yemen"],
  "Africa":["Angola","Benin","Botswana","Burkina Faso","Burundi","Cameroon","Cape Verde","Central African Republic","Chad","Comoros","Congo","Democratic Republic of the Congo","Djibouti","Equatorial Guinea","Eritrea","Eswatini","Ethiopia","Gabon","Gambia","Ghana","Guinea","Guinea-Bissau","Ivory Coast","Kenya","Lesotho","Liberia","Madagascar","Malawi","Mali","Mauritania","Mauritius","Mozambique","Namibia","Niger","Nigeria","Rwanda","São Tomé and Príncipe","Senegal","Seychelles","Sierra Leone","Somalia","South Africa","South Sudan","Sudan","Tanzania","Togo","Uganda","Zambia","Zimbabwe"],
  "Asia":["Afghanistan","Bangladesh","Bhutan","Brunei","Cambodia","China","Hong Kong","India","Indonesia","Japan","Kazakhstan","Kyrgyzstan","Laos","Macau","Malaysia","Maldives","Mongolia","Myanmar","Nepal","North Korea","Pakistan","Philippines","Singapore","South Korea","Sri Lanka","Taiwan","Tajikistan","Thailand","Timor-Leste","Turkmenistan","Uzbekistan","Vietnam"],
  "Oceania":["Australia","Fiji","Kiribati","Marshall Islands","Micronesia","Nauru","New Zealand","Palau","Papua New Guinea","Samoa","Solomon Islands","Tonga","Tuvalu","Vanuatu","French Polynesia","New Caledonia","Guam","Cook Islands"],
  "North America":["Canada","Bermuda","Saint Pierre and Miquelon"],
  "Latin America & Caribbean":["Mexico","Belize","Costa Rica","El Salvador","Guatemala","Honduras","Nicaragua","Panama","Argentina","Bolivia","Brazil","Chile","Colombia","Ecuador","Guyana","Paraguay","Peru","Suriname","Uruguay","Venezuela","Antigua and Barbuda","Aruba","Bahamas","Barbados","Cayman Islands","Cuba","Curaçao","Dominica","Dominican Republic","Grenada","Haiti","Jamaica","Puerto Rico","Saint Kitts and Nevis","Saint Lucia","Saint Vincent and the Grenadines","Trinidad and Tobago","Turks and Caicos Islands","US Virgin Islands","British Virgin Islands","Anguilla","Sint Maarten","Saint Martin","Saint Barthélemy","Guadeloupe","Martinique","French Guiana"]
};
const US_STATES = {AL:"Alabama",AK:"Alaska",AZ:"Arizona",AR:"Arkansas",CA:"California",CO:"Colorado",CT:"Connecticut",DE:"Delaware",DC:"District of Columbia",FL:"Florida",GA:"Georgia",HI:"Hawaii",ID:"Idaho",IL:"Illinois",IN:"Indiana",IA:"Iowa",KS:"Kansas",KY:"Kentucky",LA:"Louisiana",ME:"Maine",MD:"Maryland",MA:"Massachusetts",MI:"Michigan",MN:"Minnesota",MS:"Mississippi",MO:"Missouri",MT:"Montana",NE:"Nebraska",NV:"Nevada",NH:"New Hampshire",NJ:"New Jersey",NM:"New Mexico",NY:"New York",NC:"North Carolina",ND:"North Dakota",OH:"Ohio",OK:"Oklahoma",OR:"Oregon",PA:"Pennsylvania",RI:"Rhode Island",SC:"South Carolina",SD:"South Dakota",TN:"Tennessee",TX:"Texas",UT:"Utah",VT:"Vermont",VA:"Virginia",WA:"Washington",WV:"West Virginia",WI:"Wisconsin",WY:"Wyoming"};
const stateCode = raw => { const v = String(raw || "").trim(); if (!v) return null; const up = v.toUpperCase(); if (US_STATES[up]) return up;
  const hit = Object.keys(US_STATES).find(k => US_STATES[k].toLowerCase() === v.toLowerCase()); return hit || null; };
const $ = id => document.getElementById(id);
const toNum = s => { const p = s.split("-").map(Number); return Math.round(Date.UTC(p[0], p[1]-1, p[2]) / DAY); };
const toISO = n => new Date(n*DAY).toISOString().slice(0,10);
const todayNum = () => { const t = new Date(); return Math.round(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY); };
const MON3 = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
/* displayed dates read DD Mon YYYY; yr === false drops the year for tight labels (chart ticks, the dial) */
const fmt = (n, yr) => { const d = new Date(n*DAY); return String(d.getUTCDate()).padStart(2, "0") + " " + MON3[d.getUTCMonth()] + (yr === false ? "" : " " + d.getUTCFullYear()); };
/* date fields are filled in as dd/mm/yyyy */
const fmtField = n => { const d = new Date(n*DAY); return String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + d.getUTCFullYear(); };
const yearOf = n => new Date(n*DAY).getUTCFullYear();
const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
const areaColor = a => (AREAS.find(x => x.id === a) || AREAS[AREAS.length - 1]).c;

let buffer = 10;
/* PER_PERSON: each signed-in person keeps their own private trips (for a copy shared with friends).
   Off: everyone who can open the page shares one trip list. */
const PER_PERSON = true;
let logShowAll = false;
let trips = [], loaded = false, db = null, dbPrefix = "", editingId = null, showAllPast = false, pendingDelete = null;
const col = name => db.collection(dbPrefix + name);

/* ---------- calculations ---------- */
const entryN = t => toNum(t.entry);
const exitN = t => t.exit ? toNum(t.exit) : Math.max(todayNum(), toNum(t.entry));
function daySet(area, list, nights){
  const s = new Set();
  for (const t of list){ if (t.area !== area) continue;
    const a = entryN(t), b = exitN(t) - (nights ? 1 : 0);
    for (let d = a; d <= b; d++) s.add(d); }
  return s;
}
function usedOn(set, day, extra){
  let n = 0;
  for (let d = day - WINDOW + 1; d <= day; d++) if (set.has(d) || (extra && extra.has(d))) n++;
  return n;
}
function countIn(set, a, b){ let n = 0; for (const d of set) if (d >= a && d <= b) n++; return n; }
function maxStay(set, start, cap){
  const extra = new Set(); let n = 0;
  for (let k = 0; k < (cap || 400); k++){ extra.add(start + k); if (usedOn(set, start + k, extra) > LIMIT) break; n++; }
  return n;
}
const asOf = () => $("asof").value ? toNum($("asof").value) : todayNum();

/* ---------- year dial ---------- */
const NS = "http://www.w3.org/2000/svg", TAU = Math.PI * 2, C = 220, GR = 92, GC = TAU * GR;
const MN = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const svg = $("dial");
function sv(name, attrs, parent){ const n = document.createElementNS(NS, name); for (const k in attrs) n.setAttribute(k, attrs[k]); (parent || svg).appendChild(n); return n; }
function pt(r, a){ return (C + r * Math.sin(a)).toFixed(2) + "," + (C - r * Math.cos(a)).toFixed(2); }
function wedge(r1, r2, a1, a2){ return "M" + pt(r2, a1) + "A" + r2 + "," + r2 + " 0 0 1 " + pt(r2, a2) + "L" + pt(r1, a2) + "A" + r1 + "," + r1 + " 0 0 0 " + pt(r1, a1) + "Z"; }
function ang(day){ const y = yearOf(day), s = Math.round(Date.UTC(y, 0, 1) / DAY), len = Math.round(Date.UTC(y + 1, 0, 1) / DAY) - s; return [(day - s) / len * TAU + Math.PI, (day - s + 1) / len * TAU + Math.PI]; }
sv("circle", {cx: C, cy: C, r: GR, "stroke-width": 16, "class": "gbg"});
const gbuf = sv("circle", {cx: C, cy: C, r: GR, "stroke-width": 16, "class": "gbuf"});
const gfill = sv("circle", {cx: C, cy: C, r: GR, "stroke-width": 16, "class": "gfill", transform: "rotate(-90 220 220)"});
const daysG = sv("g", {"class": "days"}), wedges = [];
for (let i = 0; i < 364; i++) wedges.push(sv("path", {}, daysG));
(function(){ const ML = [31,28,31,30,31,30,31,31,30,31,30,31]; let cum = 0;
  for (let k = 0; k < 12; k++){
    const a0 = cum / 365 * TAU + Math.PI, am = (cum + ML[k] / 2) / 365 * TAU + Math.PI;
    sv("path", {d: "M" + pt(148, a0) + "L" + pt(188, a0), "class": "mt"});
    sv("text", {x: (C + 207 * Math.sin(am)).toFixed(1), y: (C - 207 * Math.cos(am)).toFixed(1), "class": "ml"}).textContent = MN[k];
    cum += ML[k];
  } })();
const arc = sv("path", {"class": "arc"}), hand = sv("path", {"class": "hand"}), nowdot = sv("circle", {r: 5, "class": "nowdot"});
const dbig = sv("text", {x: C, y: C + 8, "class": "dbig num"});
sv("text", {x: C, y: C + 28, "class": "dsub"}).textContent = "of 90 days used";
const dleft = sv("text", {x: C, y: C - 42, "class": "dleft num"});

function renderDial(set, t){
  const today = todayNum(), c = usedOn(set, t), ws = t - WINDOW + 1, inS = d => set.has(d);
  for (let i = 0; i < 364; i++){
    const day = ws + i, a = ang(day); let cls;
    if (inS(day)) cls = usedOn(set, day) > LIMIT ? (day > t ? "x dim" : "x") : day <= t ? "c" : "f";
    else cls = day <= t ? "w" : "e";
    wedges[i].setAttribute("d", wedge(150, 186, a[0], a[1]));
    wedges[i].setAttribute("class", cls);
  }
  const a1 = ang(ws)[0], aT = ang(t), mid = (aT[0] + aT[1]) / 2;
  arc.setAttribute("d", "M" + pt(194, a1) + "A194,194 0 0 1 " + pt(194, aT[1]));
  hand.setAttribute("d", "M" + pt(112, mid) + "L" + pt(199, mid));
  const showNow = today !== t && today >= ws && today <= ws + 363;
  nowdot.style.display = showNow ? "" : "none";
  if (showNow){ const an = ang(today), p = pt(140, (an[0] + an[1]) / 2).split(","); nowdot.setAttribute("cx", p[0]); nowdot.setAttribute("cy", p[1]); }
  const over = c > LIMIT, soft = LIMIT - buffer;
  gfill.setAttribute("stroke-dasharray", (Math.min(c, LIMIT) / LIMIT * GC).toFixed(2) + " " + GC.toFixed(2));
  gfill.setAttribute("class", "gfill" + (over ? " bad" : c > soft ? " warn" : ""));
  gbuf.setAttribute("stroke-dasharray", (buffer / LIMIT * GC).toFixed(2) + " " + GC.toFixed(2));
  gbuf.setAttribute("transform", "rotate(" + (-90 + 360 * soft / LIMIT) + " 220 220)");
  dbig.textContent = c;
  dleft.textContent = over ? (c - LIMIT) + " over" : (LIMIT - c) + " left";
  $("scrub").value = t;

  const outDay = t - WINDOW, out = inS(outDay), inn = inS(t), net = (inn ? 1 : 0) - (out ? 1 : 0), dt = fmt(t, false), od = fmt(outDay, false);
  $("c1v").textContent = od;
  $("c1d").textContent = out ? "A day inside. One freed." : "A day outside. Nothing freed.";
  $("c2v").textContent = dt;
  $("c2d").textContent = inn ? "Inside. One used." : "Outside. Nothing used.";
  const c3 = $("c3v");
  c3.textContent = net > 0 ? "+1" : net < 0 ? "−1" : "0";
  c3.className = "v num" + (net > 0 ? " pos" : net < 0 ? " neg" : "");
  $("c3d").textContent = inn && out ? "One used, one freed." : inn ? "One used, none freed." : out ? "None used, one freed." : "Nothing either way.";
  const v = $("verdict"); let msg;
  if (over && inn) msg = "Overstay on " + dt + ". The window holds " + c + " days, " + (c - LIMIT) + " over the limit.";
  else if (over) msg = "Outside on " + dt + ", but the window still holds " + c + " days.";
  else if (inn && out) msg = "Day for day. " + od + " dropped off as " + dt + " was added, so the count holds at " + c + ".";
  else if (inn) msg = dt + " uses a day and nothing was freed. The count rises to " + c + ".";
  else if (out) msg = "Outside on " + dt + ". " + od + " dropped off, so one day comes back. The count falls to " + c + ".";
  else msg = "Outside on " + dt + ". Nothing entered or left the window. The count stays at " + c + ".";
  v.textContent = msg; v.className = "verdict" + (over ? " bad" : "");
  $("winline").textContent = "Window: " + fmt(ws) + " to " + fmt(t) + "." + (buffer > 0 && !over ? (c > soft ? " You are " + (c - soft) + " into your " + buffer + "-day buffer." : " " + plural(soft - c, "day") + " before your " + buffer + "-day buffer.") : "");
  const nOut = inS(ws), cIf = c - (nOut ? 1 : 0) + 1; let tm;
  if (cIf > LIMIT) tm = "Inside the next day? No. The window would hold " + cIf + " days" + (nOut ? "." : ", because the day dropping off (" + fmt(ws, false) + ") was not a day inside.");
  else if (c >= LIMIT) tm = "Inside the next day? Yes, even with 0 days left, but only because " + fmt(ws, false) + " drops off the back and frees one.";
  else tm = "Inside the next day? Yes, with " + (LIMIT - cIf) + " to spare after that.";
  $("tomorrow").textContent = tm;
}
function setRange(){
  const today = todayNum(); let lo = today - 200, hi = today + 400;
  trips.forEach(t => { if (t.area !== "Schengen") return; lo = Math.min(lo, entryN(t) - 10); hi = Math.max(hi, exitN(t) + 200); });
  const sc = $("scrub"); sc.min = lo; sc.max = hi;
}
let timer = null;
function stopPlay(){ if (timer){ clearInterval(timer); timer = null; $("play").textContent = "Play"; } }
function setDay(n){
  const sc = $("scrub"); n = Math.min(+sc.max, Math.max(+sc.min, n));
  $("asof").value = n === todayNum() ? "" : toISO(n); renderView();
}
/* each section renders on its own, so a fault in one leaves the rest working */
let faultShown = false;
function fault(where, e){
  try { console.error("Travel Monitor: " + where, e); } catch (x){}
  if (faultShown) return; faultShown = true;
  const b = document.getElementById("banner");
  if (b){ b.textContent = "Part of the page couldn't be shown. Reload to try again; your saved trips aren't affected."; b.hidden = false; }
}
function safe(where, fn){ try { return fn(); } catch (e){ fault(where, e); } }
function renderView(){ safe("balance", renderBalance); safe("breakdown", renderAreas); safe("trip log", renderTracker); }

/* ---------- tracker tab ---------- */
function kv(label, value, cls){ return '<div class="kv"><span>' + label + '</span><b' + (cls ? ' class="' + cls + '"' : '') + '>' + value + '</b></div>'; }
function countrySet(name){
  const s = new Set(), want = canonCountry(name);
  for (const t of trips){
    if (!tripCountries(t).includes(want)) continue;
    for (let d = entryN(t), b = exitN(t); d <= b; d++) s.add(d);
  }
  return s;
}
/* ---------- countries, tax years, profile ---------- */
const COUNTRY_ALIASES = {"england":"United Kingdom","scotland":"United Kingdom","wales":"United Kingdom","northern ireland":"United Kingdom","uk":"United Kingdom","great britain":"United Kingdom","britain":"United Kingdom",
  "usa":"United States","us":"United States","u.s.":"United States","united states of america":"United States","america":"United States","türkiye":"Turkey","turkiye":"Turkey","uae":"United Arab Emirates",
  "czech republic":"Czechia","holland":"Netherlands","the netherlands":"Netherlands","korea":"South Korea","cape verde":"Cape Verde","macao":"Macau"};
const NOT_COUNTRIES = new Set(["England","Scotland","Wales","Northern Ireland","UAE","Türkiye"]);
const ALL_COUNTRIES = [...new Set(Object.values(PLACES).flat())].filter(c => !NOT_COUNTRIES.has(c)).sort((a, b) => a.localeCompare(b));
const FREE_MOVEMENT = new Set(PLACES["Schengen"].concat(PLACES["EU (non-Schengen)"]));
function canonCountry(raw){
  const v = String(raw || "").trim(); if (!v) return ""; const l = v.toLowerCase();
  if (COUNTRY_ALIASES[l]) return COUNTRY_ALIASES[l];
  return ALL_COUNTRIES.find(c => c.toLowerCase() === l) || v;
}
const knownCountry = raw => { const c = canonCountry(raw); return ALL_COUNTRIES.includes(c) ? c : null; };
function tripCountries(t){
  const names = [...new Set(String(t.country || "").split(",").map(canonCountry).filter(Boolean))];
  if (!names.length && t.area === "UK") names.push("United Kingdom");
  if (!names.length && t.area === "USA") names.push("United States");
  return names;
}
/* tax years that don't follow the calendar; m is the month (0 = Jan) and d the day they start */
const TAX_YEARS = {"United Kingdom": {m: 3, d: 6, nights: true}, "Australia": {m: 6, d: 1}, "New Zealand": {m: 3, d: 1}, "India": {m: 3, d: 1, limit: 182}, "South Africa": {m: 2, d: 1}, "Egypt": {m: 0, d: 1}, "Pakistan": {m: 6, d: 1}, "Bangladesh": {m: 6, d: 1}};
function taxYearOf(country, day){
  const r = TAX_YEARS[country] || {m: 0, d: 1}, st = yy => Math.round(Date.UTC(yy, r.m, r.d) / DAY), y = yearOf(day);
  const s = day >= st(y) ? st(y) : st(y - 1), e = st(yearOf(s) + 1) - 1;
  return {s, e, nights: !!r.nights, limit: r.limit || 183, label: r.m === 0 && r.d === 1 ? String(yearOf(s)) : yearOf(s) + "/" + String(yearOf(s) + 1).slice(2)};
}
const presenceSet = country => country === "United Kingdom" ? daySet("UK", trips, true) : country === "United States" ? daySet("USA", trips) : countrySet(country);
function countryDays(a, b){
  const m = new Map();
  trips.forEach(t => { const lo = Math.max(entryN(t), a), hi = Math.min(exitN(t), b); if (hi < lo) return;
    tripCountries(t).forEach(n => { let s = m.get(n); if (!s){ s = new Set(); m.set(n, s); } for (let d = lo; d <= hi; d++) s.add(d); }); });
  return [...m].map(([n, s]) => ({n, days: s.size})).sort((x, y) => y.days - x.days || x.n.localeCompare(y.n));
}
const esc = v => String(v).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
let profile = null, profileReady = false, askedProfile = false;
function normProfile(d){
  /* keep only real country names (and "Schengen area" for places to avoid), whatever was stored */
  const list = (x, regions) => [...new Set((Array.isArray(x) ? x : []).filter(v => typeof v === "string")
    .map(v => regions && /^schengen/i.test(v.trim()) ? "Schengen area" : knownCountry(v)).filter(Boolean))].slice(0, 12);
  d = d && typeof d === "object" ? d : {};
  return {citizenships: list(d.citizenships), residence: typeof d.residence === "string" ? knownCountry(d.residence) || "" : "",
    taxResidency: list(d.taxResidency), avoid: list(d.avoid, true), done: d.done === true, skipped: d.skipped === true};
}
function sumCard(title, why, rows, whyCls){
  return '<div class="sum"><h3>' + esc(title) + '</h3>' + (why ? '<p class="why' + (whyCls ? " " + whyCls : "") + '">' + esc(why) + '</p>' : "") + rows.join("") + '</div>';
}
function taxCard(country, why, whyCls){
  const day = asOf();
  if (country === "United States"){
    const cit = profile && profile.done ? profile.citizenships.includes("United States") : true;
    return cit ? usCitizenCard(why, whyCls) : usPresenceCard(why, whyCls);
  }
  const ty = taxYearOf(country, day), pty = taxYearOf(country, ty.s - 1), set = presenceSet(country);
  const to = countIn(set, ty.s, day), all = countIn(set, ty.s, ty.e), prev = countIn(set, pty.s, pty.e), left = ty.limit - all;
  return sumCard(country + " tax year " + ty.label, why, [kv("Runs", fmt(ty.s) + " – " + fmt(ty.e)), kv("Days to as-of date", to), kv("Days incl. planned", all),
    kv("Days left before " + ty.limit, left, all >= ty.limit ? "st-bad" : all >= ty.limit - 33 ? "st-warn" : ""), kv("Previous tax year", prev)], whyCls);
}
function usCitizenCard(why, whyCls){
  /* US citizens are taxed on worldwide income wherever they live; the day count that matters is the foreign earned income
     exclusion's physical presence test: 330 full days abroad in 12 months. Over a calendar year that leaves 35 (36) days in the USA. */
  const day = asOf(), y = yearOf(day), us = daySet("USA", trips), c0 = Math.round(Date.UTC(y, 0, 1) / DAY), c1 = Math.round(Date.UTC(y + 1, 0, 1) / DAY) - 1, p0 = Math.round(Date.UTC(y - 1, 0, 1) / DAY);
  const to = countIn(us, c0, day), all = countIn(us, c0, c1), prev = countIn(us, p0, c0 - 1), room = (c1 - c0 + 1) - 330 - all;
  return sumCard("USA tax year " + y, why, [kv("Runs", fmt(c0) + " – " + fmt(c1)), kv("Days to as-of date", to), kv("Days incl. planned", all),
    kv("330-day foreign income exclusion test", room, room < 0 ? "st-bad" : room <= 7 ? "st-warn" : ""), kv("Previous year", prev)], whyCls);
}
function usPresenceCard(why, whyCls){
  /* substantial presence test for non-citizens: this year's days + 1/3 of last year's + 1/6 of the year before's, 183 or more (and at least 31 this year) */
  const day = asOf(), y = yearOf(day), us = daySet("USA", trips), yr = k => countIn(us, Math.round(Date.UTC(k, 0, 1) / DAY), Math.round(Date.UTC(k + 1, 0, 1) / DAY) - 1);
  const cur = yr(y), p1 = yr(y - 1), p2 = yr(y - 2), w = cur + p1 / 3 + p2 / 6, meets = cur >= 31 && w >= 183;
  const f1 = n => (Math.round(n * 10) / 10).toFixed(1);
  return sumCard("US substantial presence test " + y, why, [kv("Days this year incl. planned", cur), kv("⅓ of " + (y - 1) + " (" + p1 + " days)", f1(p1 / 3)), kv("⅙ of " + (y - 2) + " (" + p2 + " days)", f1(p2 / 6)),
    kv("Weighted total", f1(w), meets ? "st-bad" : w >= 150 ? "st-warn" : ""), kv("Status", meets ? "Meets the test" : "Below 183", meets ? "st-bad" : "st-ok")], whyCls);
}
function summaryCards(schCard, ukVisCard){
  if (!profile || !profile.done) return [schCard(), ukVisCard(), taxCard("United States"), taxCard("France"), taxCard("United Kingdom")];
  const out = [], seen = new Set(), add = (k, f) => { if (seen.has(k)) return; seen.add(k); out.push(f()); };
  const cit = new Set(profile.citizenships), schFree = [...cit].some(c => FREE_MOVEMENT.has(c)), ukFree = cit.has("United Kingdom") || cit.has("Ireland");
  const been = area => trips.some(t => t.area === area);
  profile.avoid.forEach(x => { if (x === "Schengen area") add("sch", () => schCard("Region you're avoiding", "avoid")); else add("tax:" + x, () => taxCard(x, "Avoiding residency here", "avoid")); });
  if (!schFree && (been("Schengen") || !out.length)) add("sch", () => schCard(""));
  if (!ukFree && been("UK")) add("ukv", () => ukVisCard(""));
  if (cit.has("United States")) add("tax:United States", () => taxCard("United States", "US citizen"));
  profile.taxResidency.forEach(c => add("tax:" + c, () => taxCard(c, "Your tax residency")));
  if (profile.residence) add("tax:" + profile.residence, () => taxCard(profile.residence, "Where you live"));
  const day = asOf();
  countryDays(day - 364, day).slice(0, 3).forEach(x => add("tax:" + x.n, () => taxCard(x.n, "Most days in the last 365")));
  return out;
}
function renderProfileLine(){
  const el = $("profileLine"); if (!el) return;
  if (!profile || !profile.done){ el.textContent = "Add your citizenship and residency so these tables show what matters to you."; return; }
  const bits = [];
  if (profile.citizenships.length) bits.push("Citizen of " + profile.citizenships.join(", "));
  if (profile.residence) bits.push("lives in " + profile.residence);
  if (profile.taxResidency.length) bits.push("tax resident in " + profile.taxResidency.join(", "));
  if (profile.avoid.length) bits.push("avoiding residency in " + profile.avoid.join(", "));
  el.textContent = bits.length ? "Tailored for you: " + bits.join(" · ") + "." : "No details given yet.";
}
function renderTracker(){
  const day = asOf(), today = todayNum(), sch = daySet("Schengen", trips);
  const used = usedOn(sch, day), left = LIMIT - used;
  $("sumAsOf").textContent = "As of " + fmt(day) + (day === today ? " (today)" : "");
  const schCls = left < 0 ? "st-bad" : (buffer > 0 && left < buffer) ? "st-warn" : "st-ok";
  const schSt = left < 0 ? "Over limit" : (buffer > 0 && left < buffer) ? "Into your buffer" : "OK";
  let ukNow = 0, ukLong = 0;
  trips.forEach(t => { if (t.area !== "UK") return; const a = entryN(t), b = exitN(t), d = b - a + 1;
    ukLong = Math.max(ukLong, d); if (a <= day && b >= day) ukNow = day - a + 1; });
  const ukCls = ukLong > 180 ? "st-bad" : ukLong >= 150 ? "st-warn" : "st-ok";
  const ukSt = ukLong > 180 ? "Over 6 months" : ukLong >= 150 ? "Close to limit" : "OK";
  const y = yearOf(day);
  const schCard = (why, cls) => sumCard("Schengen 90/180", why, [kv("Window start", fmt(day - WINDOW + 1)), kv("Days used in window", used),
    kv("Days remaining", left, left < 0 ? "st-bad" : ""), kv("Status", schSt, schCls)], cls);
  const ukVisCard = (why, cls) => sumCard("UK visitor limit", why, [kv("Current visit, days so far", ukNow), kv("Longest logged visit", plural(ukLong, "day")), kv("Status", ukSt, ukCls)], cls);
  $("sumGrid").innerHTML = summaryCards(schCard, ukVisCard).join("");
  renderProfileLine();
  updateSumSlider();

  const body = $("logRows"); body.textContent = "";
  if (!loaded || !trips.length){
    const tr = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = 10; td.className = "l"; td.style.textAlign = "center"; td.style.padding = "22px 6px"; td.style.color = "var(--muted)";
    td.textContent = loaded ? "No trips yet. Use Add a trip to log your first one." : "Loading your trips…";
    tr.appendChild(td); body.appendChild(tr);
  } else {
    /* the last two calendar years (and anything planned) show first; older trips wait behind Show more */
    const cutoff = Math.round(Date.UTC(yearOf(today) - 1, 0, 1) / DAY);
    const sortedAll = trips.slice().sort((p, q) => entryN(q) - entryN(p) || exitN(q) - exitN(p));
    const older = sortedAll.filter(t => exitN(t) < cutoff).length;
    const sorted = logShowAll ? sortedAll : sortedAll.filter(t => exitN(t) >= cutoff);
    const more = $("logMore"); more.hidden = !older;
    more.textContent = logShowAll ? "Show fewer" : "Show more (" + plural(older, "older trip") + ", before " + (yearOf(today) - 1) + ")";
    if (!sorted.length){ const tr = document.createElement("tr"), td = document.createElement("td"); td.colSpan = 10; td.className = "l"; td.style.textAlign = "center"; td.style.padding = "18px 6px"; td.style.color = "var(--muted)"; td.textContent = "No trips in " + (yearOf(today) - 1) + " or " + yearOf(today) + "."; tr.appendChild(td); body.appendChild(tr); }
    sorted.forEach(t => {
      const a = entryN(t), b = exitN(t), days = b - a + 1;
      const status = a > today ? "Planned" : (!t.exit || b >= today) ? "Current" : "Past";
      /* a shared travel day is normal; sharing two or more days with any other row means a date is likely wrong */
      const overlap = trips.reduce((m, o) => o.id === t.id ? m : Math.max(m, Math.min(b, exitN(o)) - Math.max(a, entryN(o)) + 1), 0);
      let usedX = "", leftX = "", check = "OK", ccls = "st-ok";
      if (t.area === "Schengen"){ const u = usedOn(sch, b); usedX = u; leftX = LIMIT - u; }
      if (b < a){ check = "Exit before entry"; ccls = "st-bad"; }
      else if (t.area === "Schengen" && usedX > LIMIT){ check = "Over 90/180"; ccls = "st-bad"; }
      else if (t.area === "UK" && days > 180){ check = "Over 6 months"; ccls = "st-bad"; }
      else if (overlap > 1){ check = "Overlaps another row by " + overlap + " days"; ccls = "st-warn"; }
      const tr = document.createElement("tr"); if (status === "Planned") tr.className = "planned";
      const cell = (txt, cls) => { const td = document.createElement("td"); if (cls) td.className = cls; td.textContent = txt; tr.appendChild(td); return td; };
      const c0 = cell("", "l keep"); const tag = document.createElement("span"); tag.className = "tag"; tag.style.setProperty("--c", areaColor(t.area)); tag.textContent = t.area; c0.appendChild(tag);
      cell(t.country || "", "l keep"); cell(fmt(a), "l"); cell(t.exit ? fmt(b) : "Still there", "l"); cell(days);
      cell(status, "l");
      cell(usedX); const lc = cell(leftX); if (leftX !== "" && leftX < 0) lc.className = "st-bad";
      cell(check, "l chk " + ccls);
      const act = cell("", "act"); const e = document.createElement("button"); e.type = "button"; e.className = "btn ghost sm"; e.textContent = "Edit";
      e.setAttribute("aria-label", "Edit " + (t.country || t.area) + " trip from " + fmt(a)); e.onclick = () => { showView("dashboard"); startEdit(t.id); };
      act.appendChild(e);
      body.appendChild(tr);
    });
  }

  const y0 = Math.round(Date.UTC(y, 0, 1) / DAY), py0 = Math.round(Date.UTC(y - 1, 0, 1) / DAY);
  $("thY2").textContent = y + " to date"; $("thPY").textContent = String(y - 1);
  const rows = $("byAreaRows"); rows.textContent = "";
  /* areas ordered by their highest figure across the three columns; areas with no days at all stay hidden, and zero cells stay blank */
  const areaRows = AREAS.map((ar, i) => { const set = daySet(ar.id, trips); return {ar, i, nums: [countIn(set, y0, day), countIn(set, py0, y0 - 1), countIn(set, day - 364, day)]}; })
    .filter(r => r.nums.some(n => n > 0))
    .sort((p, q) => Math.max(...q.nums) - Math.max(...p.nums) || q.nums[2] - p.nums[2] || p.i - q.i);
  if (!areaRows.length){ const tr = document.createElement("tr"), td = document.createElement("td"); td.colSpan = 4; td.style.textAlign = "center"; td.style.color = "var(--muted)"; td.textContent = "No days logged in these periods yet."; tr.appendChild(td); rows.appendChild(tr); }
  areaRows.forEach(({ar, nums}) => {
    const tr = document.createElement("tr");
    const c1 = document.createElement("td"); const tag = document.createElement("span"); tag.className = "tag"; tag.style.setProperty("--c", ar.c); tag.textContent = ar.id; c1.appendChild(tag);
    tr.appendChild(c1);
    nums.forEach(n => { const td = document.createElement("td"); td.textContent = n > 0 ? n : ""; tr.appendChild(td); });
    rows.appendChild(tr);
  });
}

/* ---------- import from documents ---------- */
let sample = null, sampleLimits = null, docs = [], inbox = [], extractCtl = null, pdfLib = null;
const ISO = {test: v => okDay(v)};
function okDay(v){
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const y = +v.slice(0, 4), m = +v.slice(5, 7), d = +v.slice(8, 10), dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= 2100 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
const MAX_DOC_CHARS = 12000, MAX_FILE = 20 * 1024 * 1024;
const ASSETS = window.TM_ASSETS || {};
const PDF_BASE = ASSETS.pdfBase || "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
const removedIds = new Set(), creating = new Set(), saveTimers = new Map(), saving = new Map();

function h(tag, props, kids){
  const n = document.createElement(tag);
  for (const k in (props || {})){
    const v = props[k]; if (v == null || v === false) continue;
    if (k === "text") n.textContent = v;
    else if (k === "class") n.className = v;
    else if (k === "for") n.htmlFor = v;
    else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked" || k === "disabled" || k === "hidden" || k === "type") n[k] = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  (kids || []).forEach(c => { if (c != null) n.append(c); });
  return n;
}
const newId = () => "in" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const areaFor = (country, area) => AREAS.some(a => a.id === area) ? area :
  (Object.keys(PLACES).find(k => PLACES[k].some(p => p.toLowerCase() === String(country || "").trim().toLowerCase())) || "");

/* reading files */
function loadScript(src){ return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("load")); document.head.appendChild(s); }); }
async function ensurePdf(){
  if (pdfLib) return pdfLib;
  await loadScript(PDF_BASE + "pdf.worker.min.js");
  await loadScript(PDF_BASE + "pdf.min.js");
  pdfLib = window.pdfjsLib; pdfLib.GlobalWorkerOptions.workerSrc = PDF_BASE + "pdf.worker.min.js";
  return pdfLib;
}
async function readPdf(file){
  const lib = await ensurePdf();
  const pdf = await lib.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false}).promise;
  let text = "";
  for (let i = 1; i <= Math.min(pdf.numPages, 8); i++){
    const tc = await (await pdf.getPage(i)).getTextContent();
    text += tc.items.map(it => it.str + (it.hasEOL ? "\n" : " ")).join("") + "\n";
  }
  const imgs = [];
  if (text.replace(/\s+/g, "").length < 150){
    for (let i = 1; i <= Math.min(pdf.numPages, 2); i++){
      const pg = await pdf.getPage(i), vp = pg.getViewport({scale: 2}), cv = document.createElement("canvas");
      cv.width = vp.width; cv.height = vp.height;
      await pg.render({canvasContext: cv.getContext("2d"), viewport: vp}).promise;
      const b = await new Promise(r => cv.toBlob(r, "image/png")); if (b) imgs.push(b);
    }
  }
  return {text, imgs};
}
function htmlToText(html){
  const d = new DOMParser().parseFromString(String(html).replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, "$&\n").replace(/<\/td>/gi, " </td>"), "text/html");
  d.querySelectorAll("script,style,head").forEach(n => n.remove());
  return d.body ? d.body.textContent : "";
}
function qpDecode(s){
  s = s.replace(/=\r?\n/g, ""); const bytes = [], enc = new TextEncoder();
  for (let i = 0; i < s.length; i++){
    if (s[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))){ bytes.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; }
    else { const c = s.charCodeAt(i); if (c < 128) bytes.push(c); else bytes.push(...enc.encode(s[i])); }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}
function emlToText(raw){
  const head = raw.split(/\r?\n\r?\n/)[0], hdr = re => (head.match(re) || [])[1] || "";
  const out = ["Subject: " + hdr(/^Subject:\s*(.*)$/mi), "From: " + hdr(/^From:\s*(.*)$/mi), "Date: " + hdr(/^Date:\s*(.*)$/mi)];
  const parts = raw.split(/\r?\n--[^\r\n]+\r?\n/); let got = false;
  for (const p of parts){
    const i = p.search(/\r?\n\r?\n/); if (i < 0) continue;
    const ph = p.slice(0, i), body = p.slice(i).trim();
    const ct = (ph.match(/Content-Type:\s*([^;\s]+)/i) || [])[1] || "";
    if (ct && !/^text\//i.test(ct)) continue;
    const enc = (ph.match(/Content-Transfer-Encoding:\s*(\S+)/i) || [])[1] || "";
    let txt = body;
    if (/base64/i.test(enc)){ try { txt = new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\s+/g, "")), c => c.charCodeAt(0))); } catch (e){ continue; } }
    else if (/quoted-printable/i.test(enc)) txt = qpDecode(body);
    if (/html/i.test(ct) || /<(html|body|table)\b/i.test(txt)) txt = htmlToText(txt);
    out.push(txt); got = true;
  }
  if (!got) out.push(raw.slice(head.length));
  return out.join("\n");
}
const condense = (t, max) => String(t).replace(/[ \t\u00a0]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim().slice(0, max || MAX_DOC_CHARS);
async function readDoc(d){
  if (d.kind === "pdf") return readPdf(d.file);
  const raw = await d.file.text();
  if (d.kind === "eml") return {text: emlToText(raw), imgs: []};
  if (d.kind === "html") return {text: htmlToText(raw), imgs: []};
  return {text: raw, imgs: []};
}
function classify(f){
  const n = f.name.toLowerCase(), t = f.type || "";
  if (/\.(heic|heif)$/.test(n) || /heic|heif/.test(t)) return {kind: "bad", note: "HEIC photos can't be read. Export as JPEG or take a screenshot."};
  if (f.size > MAX_FILE) return {kind: "bad", note: "Over 20 MB."};
  if (/^image\/(jpeg|png|webp|gif)$/.test(t) || /\.(jpe?g|png|webp|gif)$/.test(n)) return {kind: "image", label: "Image"};
  if (t === "application/pdf" || n.endsWith(".pdf")) return {kind: "pdf", label: "PDF"};
  if (n.endsWith(".csv") || t === "text/csv" || t === "application/vnd.ms-excel" && n.endsWith(".csv")) return {kind: "csv", label: "CSV"};
  if (n.endsWith(".eml") || t === "message/rfc822") return {kind: "eml", label: "Email"};
  if (/\.html?$/.test(n) || t === "text/html") return {kind: "html", label: "Web page or email"};
  if (n.endsWith(".txt") || /^text\//.test(t)) return {kind: "text", label: "Text"};
  return {kind: "bad", note: "This file type can't be read. Use an image, PDF, .csv, .eml, .txt or .html file."};
}
function addFiles(list){
  for (const f of list){
    const c = classify(f);
    if (c.kind === "image" && sampleLimits && !sampleLimits.images) { c.kind = "bad"; c.note = "Images can't be sent to Claude in this view. Use a PDF or paste the text."; }
    docs.push({id: newId(), name: f.name, file: f, kind: c.kind, label: c.label || "", note: c.note || ""});
  }
  renderDocs();
}
function renderDocs(){
  const ul = $("fileList"); ul.textContent = "";
  docs.forEach(d => {
    ul.appendChild(h("li", {class: d.kind === "bad" ? "err" : ""}, [
      h("span", {class: "fn", text: d.name, title: d.name}),
      h("span", {class: "fk", text: d.kind === "bad" ? d.note : (d.note || d.label)}),
      h("button", {class: "btn ghost sm", type: "button", text: "Remove", "aria-label": "Remove " + d.name, onclick: () => { docs = docs.filter(x => x.id !== d.id); renderDocs(); }})
    ]));
  });
  updateExtractBtn();
}
function updateExtractBtn(){
  const has = docs.some(d => d.kind !== "bad") || $("pasteIn").value.trim();
  $("extractBtn").disabled = !sample || !!extractCtl || !has;
}

/* asking Claude */
const areaGuide = () => "Areas, use exactly one of these names: Schengen (" + PLACES["Schengen"].join(", ") + "); EU (non-Schengen) (Ireland, Cyprus); UK (England, Scotland, Wales, Northern Ireland); USA (the 50 states and DC); Europe (other) (rest of Europe, e.g. Montenegro, Serbia, Albania, Ukraine, Georgia); MENA (Middle East and North Africa, incl. Turkey, Egypt, Morocco, Gulf states); Africa (sub-Saharan Africa); Asia; Oceania; North America (Canada, Bermuda); Latin America & Caribbean (Mexico, Central and South America, the Caribbean incl. Puerto Rico and US Virgin Islands); Other (anywhere that fits none of these).";
const tripLine = t => t.id + " | " + t.area + " | " + (t.country || "") + " | " + t.entry + " | " + (t.exit || "ongoing");
function extractPrompt(parts){
  return [
    "You read travel documents for a personal travel day tracker and propose stays to log. Today is " + toISO(todayNum()) + ".",
    areaGuide(),
    "A stay is one continuous period in one country. Entry date = the local date the traveller arrived in that country (an overnight flight arrives the next day; use the arrival date at the destination). Exit date = the local date they left it. Both days count as days present.",
    "Rules:",
    "- Use only facts in the documents. Never guess a date: if one can't be worked out, set it to null and ask about it.",
    "- A flight into a country gives that stay's entry; a later flight out of the same country gives its exit. A single boarding pass or one-way booking gives only one side: leave the other null and ask.",
    "- A connection where the traveller stays airside and flies on the same or next day is not a stay; mention it in notes instead.",
    "- Bookings for future dates are planned stays; propose them as normal.",
    "- The traveller may describe a trip in their own words (\"Lisbon 3–10 March, then Madrid until the 20th\", \"two weeks in Japan from next Monday\"). Treat their words as facts and turn them into stays: name the country for each city, when no year is given use the most recent past date if they speak in the past tense and the next future date otherwise, and ask them to confirm the year, work out relative dates and lengths from today, and say how you did in evidence. A change of city in another country starts a new stay; the day they move counts for both stays. Ask a short question about anything you had to assume and anything still missing, such as an end date, the year, which country a city is in, or whether a stopover included a night outside the airport.",
    "- Ask a question whenever something is uncertain: a missing year, a cancelled, changed or rebooked flight, whether a flight was actually taken, a gap between flights, a passenger name that may not be the traveller, several travellers on one booking, or anything else that affects the dates or country. At most 3 questions per stay, each specific and answerable by the traveller.",
    "- Compare with the logged stays below. If a document only confirms a logged stay as it is, list it in alreadyLogged instead of stays. If it changes or extends a logged stay, propose the corrected stay with existingId set to that stay's id.",
    "- country is the country name in English, such as Spain or United Kingdom. area is one of the area names exactly as written above.",
    "- Write entry and exit as YYYY-MM-DD. In questions, evidence and notes, write any date as DD Mon YYYY, such as 26 Jan 2027.",
    "",
    "Logged stays (id | area | country | entry | exit):",
    trips.slice().sort((a, b) => entryN(a) - entryN(b)).map(tripLine).join("\n") || "(none)",
    "",
    "Documents:",
    parts.join("\n\n"),
    "",
    'Reply with only JSON in this shape: {"stays":[{"country":"Spain","area":"Schengen","entry":"2027-01-26","exit":null,"existingId":null,"source":"Iberia boarding pass, IB6252 JFK-MAD","evidence":"Arrives MAD 26 Jan 07:40","questions":["Your return flight isn\'t in these documents. What date did you leave Spain?"]}],"alreadyLogged":[{"existingId":"t33","source":"..."}],"notes":["..."]}'
  ].join("\n");
}
function sampleErrorText(e){
  const c = e && e.code;
  if (c === "cancelled") return "Stopped.";
  if (c === "not_granted" || c === "sampling_disabled" || c === "not_declared" || c === "capability_disabled" || c === "capability_removed") return "Claude isn't available to this page, so documents can't be read here.";
  if (c === "rate_limited") return "Claude is busy or you've reached a usage limit. Try again later.";
  if (c === "session_expired") return "Sign in to Claude again, then try once more.";
  if (c === "image_rejected") return "One of the images couldn't be used. Try a JPEG or PNG screenshot.";
  if (c === "images_unavailable") return "Images can't be sent to Claude in this view. Use a PDF or paste the text.";
  if (c === "prompt_too_large") return "Too much at once. Try fewer documents.";
  if (c === "invalid_json") return "Claude's reply couldn't be read. Try again, perhaps with fewer documents.";
  if (c === "refused") return "Claude declined to read these documents.";
  return "Something went wrong reading the documents. Try again.";
}
function normQuestions(list){ return (Array.isArray(list) ? list : []).filter(q => typeof q === "string" && q.trim()).slice(0, 3).map(q => ({q: q.trim().slice(0, 300), answer: "", resolved: false})); }
function normStay(s){
  const ex = trips.find(t => t.id === s.existingId);
  const country = String(s.country || "").trim().slice(0, 80);
  return {id: newId(), country, area: areaFor(country, s.area), entry: ISO.test(s.entry) ? s.entry : "", exit: ISO.test(s.exit) ? s.exit : "", ongoing: false,
    existingId: ex ? ex.id : "", mode: ex ? "update" : "new", source: String(s.source || "").slice(0, 200), evidence: String(s.evidence || "").slice(0, 400),
    questions: normQuestions(s.questions), createdAt: new Date().toISOString()};
}
async function extract(){
  if (!sample || extractCtl) return;
  const msg = $("extractMsg"), notes = $("extractNotes"); notes.hidden = true; notes.textContent = "";
  const pasted = $("pasteIn").value.trim(), ready = docs.filter(d => d.kind !== "bad");
  if (!ready.length && !pasted){ msg.textContent = "Add a file or paste some text first."; return; }
  extractCtl = new AbortController(); const signal = extractCtl.signal;
  $("stopBtn").hidden = false; updateExtractBtn();
  const maxImg = sampleLimits && sampleLimits.images ? sampleLimits.images.maxCount : 0;
  const parts = [], images = [], used = [], skipped = [];
  try {
    msg.textContent = "Preparing documents…";
    let n = 0;
    for (const d of ready){
      if (signal.aborted) throw {code: "cancelled"};
      let text = "", imgs = [];
      if (d.kind === "image") imgs = [d.file];
      else { try { const r = await readDoc(d); text = condense(r.text, d.kind === "csv" ? 60000 : MAX_DOC_CHARS); imgs = r.imgs; } catch (e){ d.note = d.kind === "pdf" ? "This PDF couldn't be opened." : "This file couldn't be read."; d.kind = "bad"; continue; } }
      if (imgs.length && images.length + imgs.length > maxImg){ if (!text) { skipped.push(d); continue; } imgs = []; }
      if (!text && !imgs.length){ d.kind = "bad"; d.note = "No readable text found."; continue; }
      n++;
      const labels = imgs.map(b => { images.push(b); return "image " + images.length; });
      parts.push("=== Document " + n + ": " + d.name + (d.kind === "csv" ? " (CSV export; each row may be a stay or a flight)" : "") + (labels.length ? " (attached as " + labels.join(", ") + ")" : "") + " ===\n" + (text || "(see the attached image)"));
      used.push(d.id);
    }
    if (pasted){ n++; parts.push("=== Document " + n + ": text the traveller pasted or typed (it may be a copied email or itinerary, or their own description of a trip in plain words) ===\n" + condense(pasted)); }
    renderDocs();
    if (!parts.length){ msg.textContent = skipped.length ? "Too many images for one go. Remove some and try again." : "None of these files had anything to read."; return; }
    msg.textContent = "Claude is reading " + plural(parts.length, "document") + "…";
    const opts = {signal, cache: false};
    if (images.length) opts.images = images;
    const res = await sample.json(extractPrompt(parts), opts);
    const stays = (res && Array.isArray(res.stays) ? res.stays : []).filter(s => s && typeof s === "object").map(normStay);
    for (const it of stays){ inbox.push(it); await createItem(it); }
    docs = docs.filter(d => !used.includes(d.id)); if (pasted){ $("pasteIn").value = ""; $("pasteIn").style.height = ""; }
    renderDocs(); renderInbox();
    msg.textContent = stays.length ? "Found " + plural(stays.length, "stay") + " to review below." : "No new stays found in these documents.";
    const extra = [];
    (res && Array.isArray(res.alreadyLogged) ? res.alreadyLogged : []).forEach(a => { const t = a && trips.find(x => x.id === a.existingId); if (t) extra.push("Already in your tracker: " + (t.country || t.area) + ", " + fmt(entryN(t)) + (a.source ? " (" + String(a.source).slice(0, 120) + ")" : "") + "."); });
    (res && Array.isArray(res.notes) ? res.notes : []).slice(0, 6).forEach(x => { if (typeof x === "string" && x.trim()) extra.push(x.trim().slice(0, 300)); });
    if (skipped.length) extra.push("Not read yet, because one request can carry only " + maxImg + " images: " + skipped.map(d => d.name).join(", ") + ". Select Read documents again for these.");
    extra.forEach(x => notes.appendChild(h("li", {text: x}))); notes.hidden = !extra.length;
    if (stays.length) $("reviewCard").scrollIntoView({behavior: "smooth", block: "start"});
  } catch (e){
    msg.textContent = sampleErrorText(e);
    if (e && /not_granted|sampling_disabled|not_declared|capability_/.test(e.code || "")) setImportAvailable(false);
  } finally {
    extractCtl = null; $("stopBtn").hidden = true; renderDocs();
  }
}

/* review inbox */
const stripItem = it => { const o = JSON.parse(JSON.stringify(it)); delete o.id; return o; };
async function createItem(it){
  if (!db) return;
  creating.add(it.id);
  try { await col("inbox").doc(it.id).set(stripItem(it)); } catch (e){} finally { creating.delete(it.id); }
}
function queueSave(it){
  if (!db) return;
  clearTimeout(saveTimers.get(it.id));
  saveTimers.set(it.id, setTimeout(() => {
    const cur = inbox.find(x => x.id === it.id); if (!cur) return;
    const p = (saving.get(it.id) || Promise.resolve()).then(() => col("inbox").doc(it.id).set(stripItem(cur))).catch(() => {});
    saving.set(it.id, p);
  }, 600));
}
async function dropItem(it){
  removedIds.add(it.id); clearTimeout(saveTimers.get(it.id));
  inbox = inbox.filter(x => x.id !== it.id);
  if (db){ await (saving.get(it.id) || Promise.resolve()); await col("inbox").doc(it.id).delete(); }
}
function normStored(id, d){
  return {id, country: String(d.country || ""), area: String(d.area || ""), entry: ISO.test(d.entry) ? d.entry : "", exit: ISO.test(d.exit) ? d.exit : "",
    ongoing: !!d.ongoing, existingId: String(d.existingId || ""), mode: d.mode === "update" ? "update" : "new", source: String(d.source || ""), evidence: String(d.evidence || ""),
    questions: (Array.isArray(d.questions) ? d.questions : []).map(q => ({q: String(q && q.q || ""), answer: String(q && q.answer || ""), resolved: !!(q && q.resolved)})).filter(q => q.q),
    createdAt: String(d.createdAt || "")};
}
function itemIssues(it){
  const iss = [];
  if (!it.country.trim()) iss.push("Add the country.");
  if (!AREAS.some(a => a.id === it.area)) iss.push("Choose an area.");
  if (!it.entry) iss.push("Confirm the entry date.");
  if (!it.ongoing && !it.exit) iss.push("Confirm the exit date, or tick Still there.");
  if (it.entry && it.exit && !it.ongoing && it.exit < it.entry) iss.push("The exit date is before the entry date.");
  if (it.ongoing && it.entry && toNum(it.entry) > todayNum()) iss.push("Still there only fits a stay that has already started.");
  const open = it.questions.filter(q => !q.resolved).length;
  if (open) iss.push(open === 1 ? "Resolve the open question." : "Resolve the " + open + " open questions.");
  return iss;
}
function itemWarnings(it){
  const w = [];
  if (!it.entry || !(it.exit || it.ongoing) || !it.area) return w;
  const a = toNum(it.entry), b = it.ongoing ? Math.max(todayNum(), a) : toNum(it.exit);
  if (b < a) return w;
  const others = trips.filter(t => !(it.mode === "update" && t.id === it.existingId));
  others.forEach(t => { if (Math.min(b, exitN(t)) - Math.max(a, entryN(t)) + 1 > 1) w.push("Overlaps your logged " + (t.country || t.area) + " stay, " + fmt(entryN(t)) + " – " + (t.exit ? fmt(exitN(t)) : "still there") + "."); });
  if (it.area === "Schengen"){
    const set = daySet("Schengen", others.concat([{area: "Schengen", entry: it.entry, exit: it.ongoing ? "" : it.exit}]));
    let over = null; for (let d = a; d <= b; d++) if (usedOn(set, d) > LIMIT){ over = d; break; }
    w.push(over !== null ? "This stay would take you over 90/180 on " + fmt(over) + "." : "Schengen balance at exit: " + (LIMIT - usedOn(set, b)) + " days left.");
  }
  return w;
}
const cardRefs = new Map();
function renderInbox(){
  const list = $("reviewList"); list.textContent = ""; cardRefs.clear();
  inbox.sort((p, q) => (p.entry || "9999").localeCompare(q.entry || "9999") || p.createdAt.localeCompare(q.createdAt));
  inbox.forEach(it => list.appendChild(buildCard(it)));
  $("reviewCard").hidden = !inbox.length;
  $("reviewCount").textContent = inbox.length ? plural(inbox.length, "stay") : "";
}
function replaceCard(it){
  const old = cardRefs.get(it.id); if (!old) return renderInbox();
  const fresh = buildCard(it); old.card.replaceWith(fresh);
}
function refreshCard(it){
  const r = cardRefs.get(it.id); if (!r) return;
  const iss = itemIssues(it), ready = !iss.length;
  r.card.classList.toggle("ready", ready);
  r.issues.textContent = ""; r.issues.className = "issues" + (ready ? " ok" : "");
  (ready ? ["Ready to add."] : iss).forEach(x => r.issues.appendChild(h("li", {text: x})));
  r.warns.textContent = ""; itemWarnings(it).forEach(x => r.warns.appendChild(h("li", {text: x})));
  r.warns.hidden = !r.warns.children.length;
  r.add.disabled = !ready;
  r.exit.disabled = it.ongoing;
  if (r.apply) r.apply.hidden = !sample || !it.questions.some(q => !q.resolved && q.answer.trim());
}
function refreshAllCards(){ inbox.forEach(refreshCard); }
function buildCard(it){
  const pid = "rv-" + it.id, ex = it.existingId ? trips.find(t => t.id === it.existingId) : null;
  if (!ex && it.mode === "update"){ it.mode = "new"; it.existingId = ""; }
  const upd = (k, v) => { it[k] = v; queueSave(it); refreshCard(it); };
  const card = h("div", {class: "ritem"});
  const head = h("div", {class: "rhead"}, [
    h("span", {class: "t", text: it.country || "Unknown place"}),
    h("span", {class: "tag state", text: ex ? "Changes a logged stay" : "New stay"})
  ]);
  card.appendChild(head);
  if (it.source || it.evidence) card.appendChild(h("p", {class: "small muted", text: [it.source, it.evidence].filter(Boolean).join(" · ")}));
  if (ex){
    const nm = pid + "-mode";
    card.appendChild(h("div", {class: "mode", role: "radiogroup", "aria-label": "What to do with this stay"}, [
      h("label", {}, [h("input", {type: "radio", name: nm, checked: it.mode === "update", onchange: () => upd("mode", "update")}), document.createTextNode("Update the logged stay (" + (ex.country || ex.area) + ", " + fmt(entryN(ex)) + " – " + (ex.exit ? fmt(exitN(ex)) : "still there") + ")")]),
      h("label", {}, [h("input", {type: "radio", name: nm, checked: it.mode === "new", onchange: () => upd("mode", "new")}), document.createTextNode("Add as a separate stay")])
    ]));
  }
  const country = h("input", {type: "text", id: pid + "-c", value: it.country, list: "countries", autocomplete: "off",
    oninput: e => { it.country = e.target.value; const a = areaFor(it.country, ""); if (a){ it.area = a; area.value = a; } head.firstChild.textContent = it.country || "Unknown place"; queueSave(it); refreshCard(it); }});
  const area = h("select", {id: pid + "-a", onchange: e => upd("area", e.target.value)},
    [h("option", {value: "", text: "Choose…"})].concat(AREAS.map(a => h("option", {value: a.id, text: a.id}))));
  area.value = AREAS.some(a => a.id === it.area) ? it.area : "";
  const entry = h("input", {type: "date", id: pid + "-in", value: it.entry, oninput: e => upd("entry", e.target.value)});
  const exit = h("input", {type: "date", id: pid + "-out", value: it.exit, disabled: it.ongoing, oninput: e => upd("exit", e.target.value)});
  card.appendChild(h("div", {class: "rgrid"}, [
    h("div", {class: "field"}, [h("label", {for: pid + "-c", text: "Country"}), country]),
    h("div", {class: "field"}, [h("label", {for: pid + "-a", text: "Area"}), area]),
    h("div", {class: "field"}, [h("label", {for: pid + "-in", text: "Entry date"}), entry]),
    h("div", {class: "field"}, [h("label", {for: pid + "-out", text: "Exit date"}), exit])
  ]));
  card.appendChild(h("label", {class: "check"}, [
    h("input", {type: "checkbox", checked: it.ongoing, onchange: e => { it.ongoing = e.target.checked; if (it.ongoing){ it.exit = ""; exit.value = ""; } upd("ongoing", it.ongoing); }}),
    document.createTextNode("Still there (no exit date yet)")
  ]));
  let apply = null;
  if (it.questions.length){
    const qs = h("ul", {class: "qs"});
    it.questions.forEach((q, i) => {
      const li = h("li", {class: "q" + (q.resolved ? " done" : "")}, [h("span", {class: "qt", text: q.q})]);
      if (q.resolved){
        li.appendChild(h("div", {class: "qrow"}, [
          h("span", {class: "qa", text: q.answer.trim() ? "Resolved: " + q.answer.trim() : "Resolved"}),
          h("button", {class: "btn ghost sm", type: "button", text: "Reopen", onclick: () => { q.resolved = false; queueSave(it); replaceCard(it); }})
        ]));
      } else {
        li.appendChild(h("div", {class: "qrow"}, [
          h("input", {type: "text", value: q.answer, placeholder: "Your answer", "aria-label": "Answer: " + q.q, oninput: e => { q.answer = e.target.value; queueSave(it); refreshCard(it); }}),
          h("button", {class: "btn sm", type: "button", text: "Mark resolved", onclick: () => { q.resolved = true; queueSave(it); replaceCard(it); }})
        ]));
      }
      qs.appendChild(li);
    });
    card.appendChild(h("div", {class: "field"}, [h("span", {class: "legend", text: "Questions"}), qs]));
    apply = h("button", {class: "btn sm", type: "button", text: "Apply my answers", hidden: true, onclick: () => applyAnswers(it, apply, err)});
  }
  const issues = h("ul", {class: "issues", "aria-live": "polite"}), warns = h("ul", {class: "warns"});
  card.append(issues, warns);
  const err = h("span", {class: "error", role: "alert"});
  const add = h("button", {class: "btn primary sm", type: "button", text: it.mode === "update" ? "Confirm and update" : "Confirm and add", onclick: () => confirmItem(it, add, err)});
  const discardWrap = h("span", {});
  const discard = () => {
    discardWrap.textContent = "";
    discardWrap.append(h("span", {class: "small muted", text: "Discard this stay? "}),
      h("button", {class: "btn sm danger", type: "button", text: "Discard", onclick: async () => { try { await dropItem(it); renderInbox(); toast("Discarded"); } catch (e){ err.textContent = "Couldn't discard this stay."; } }}),
      h("button", {class: "btn ghost sm", type: "button", text: "Keep", onclick: resetDiscard}));
  };
  const resetDiscard = () => { discardWrap.textContent = ""; discardWrap.append(h("button", {class: "btn ghost sm", type: "button", text: "Discard", onclick: discard})); };
  resetDiscard();
  card.appendChild(h("div", {class: "actions"}, [add, apply, discardWrap, err]));
  cardRefs.set(it.id, {card, issues, warns, add, apply, exit});
  setTimeout(() => enhanceDates(card));
  refreshCard(it);
  return card;
}
async function applyAnswers(it, btn, err){
  const answered = it.questions.filter(q => !q.resolved && q.answer.trim());
  if (!answered.length || !sample) return;
  btn.disabled = true; btn.textContent = "Applying…"; err.textContent = "";
  const prompt = [
    "Correct one proposed stay for a personal travel day tracker, using the traveller's answers. Today is " + toISO(todayNum()) + ".",
    areaGuide(),
    "A stay is one continuous period in one country. Entry = local arrival date; exit = local departure date.",
    "Change only what the answers settle and keep every other field as it is. Never invent a date: if an answer doesn't settle a date, keep the current value (null if unknown). Set stillThere to true only if the traveller says they are still in that country.",
    "Stay as proposed: " + JSON.stringify({country: it.country, area: it.area, entry: it.entry || null, exit: it.exit || null, stillThere: it.ongoing}),
    "Where it came from: " + [it.source, it.evidence].filter(Boolean).join(" · "),
    "Questions and the traveller's answers:",
    answered.map(q => "- Q: " + q.q + "\n  A: " + q.answer.trim()).join("\n"),
    'Reply with only JSON: {"country":string,"area":string,"entry":"YYYY-MM-DD" or null,"exit":"YYYY-MM-DD" or null,"stillThere":boolean,"questions":[string]}. questions lists only new uncertainties the answers raise, usually none.'
  ].join("\n");
  try {
    const r = await sample.json(prompt, {cache: false});
    if (!r || typeof r !== "object") throw {code: "invalid_json"};
    if (typeof r.country === "string" && r.country.trim()) it.country = r.country.trim().slice(0, 80);
    if (AREAS.some(a => a.id === r.area)) it.area = r.area; else if (!it.area) it.area = areaFor(it.country, "");
    if (ISO.test(r.entry)) it.entry = r.entry;
    if (r.stillThere === true){ it.ongoing = true; it.exit = ""; }
    else if (ISO.test(r.exit)){ it.exit = r.exit; it.ongoing = false; }
    answered.forEach(q => { q.resolved = true; });
    normQuestions(r.questions).forEach(q => it.questions.push(q));
    queueSave(it); replaceCard(it); toast("Answers applied. Check the dates before confirming.");
  } catch (e){
    btn.disabled = false; btn.textContent = "Apply my answers"; err.textContent = sampleErrorText(e);
  }
}
/* ---------- asking before a trip overwrites or clashes with logged trips ---------- */
const tripLabel = t => (t.country || t.area) + ", " + fmt(entryN(t)) + " – " + (t.exit ? fmt(exitN(t)) : "still there");
function clashesWith(entry, exit, skipIds){
  const a = toNum(entry), b = exit ? toNum(exit) : Math.max(todayNum(), a);
  return trips.filter(t => !skipIds.includes(t.id) && Math.min(b, exitN(t)) - Math.max(a, entryN(t)) + 1 > 1);
}
function askChoice(title, lines, choices){
  return new Promise(resolve => {
    const dlg = $("confirmDlg"), body = $("cfBody"); body.textContent = "";
    const done = v => { try { dlg.close(); } catch (e){ dlg.removeAttribute("open"); } resolve(v); };
    body.append(h("h2", {id: "cf-h", text: title}));
    lines.forEach(l => body.append(Array.isArray(l) ? h("ul", {}, l.map(x => h("li", {text: x}))) : h("p", {class: "small", style: "margin:0", text: l})));
    body.append(h("div", {class: "row"}, choices.map(([v, label, cls]) => h("button", {class: "btn " + (cls || ""), type: "button", text: label, onclick: () => done(v)}))));
    dlg.oncancel = e => { e.preventDefault(); done("cancel"); };
    try { dlg.showModal(); } catch (e){ dlg.setAttribute("open", ""); }
    setTimeout(() => { const b = body.querySelector(".row .btn"); if (b) b.focus(); });
  });
}
/* returns the ids to delete before saving, or null if the person cancelled */
async function confirmClashes(data, skipIds, what){
  const clash = clashesWith(data.entry, data.exit, skipIds);
  if (!clash.length) return [];
  const v = await askChoice(clash.length === 1 ? "This " + what + " overlaps a logged trip" : "This " + what + " overlaps " + clash.length + " logged trips",
    ["The new dates (" + fmt(toNum(data.entry)) + " – " + (data.exit ? fmt(toNum(data.exit)) : "still there") + ") share more than a travel day with:", clash.map(tripLabel),
     "Replace removes the trips listed and saves the new one. Keep both saves it alongside them."],
    [["replace", clash.length === 1 ? "Replace that trip" : "Replace these trips", "danger"], ["both", "Keep both"], ["cancel", "Cancel", "ghost"]]);
  return v === "cancel" ? null : v === "replace" ? clash.map(t => t.id) : [];
}
async function removeTrips(ids){
  for (const id of ids){ if (db) await col("trips").doc(id).delete(); else trips = trips.filter(t => t.id !== id); }
}
async function confirmItem(it, btn, err){
  if (itemIssues(it).length) return;
  const ref = cardRefs.get(it.id), badD = ref && badDateField(ref.card); if (badD){ err.textContent = BAD_DATE_MSG; badD.focus(); return; }
  btn.disabled = true; err.textContent = "";
  const data = {area: it.area, country: it.country.trim(), entry: it.entry, exit: it.ongoing ? "" : it.exit};
  const updating = it.mode === "update" && trips.some(t => t.id === it.existingId);
  const prev = updating && trips.find(t => t.id === it.existingId);
  if (prev && data.area === "USA" && Array.isArray(prev.states) && prev.states.length) data.states = prev.states;
  if (prev){
    const v = await askChoice("Replace a logged stay?", ["This will overwrite:", [tripLabel(prev)], "with:", [(data.country || data.area) + ", " + fmt(toNum(data.entry)) + " – " + (data.exit ? fmt(toNum(data.exit)) : "still there")]],
      [["replace", "Replace it", "primary"], ["cancel", "Cancel", "ghost"]]);
    if (v !== "replace"){ btn.disabled = false; return; }
  }
  const drop = await confirmClashes(data, prev ? [prev.id] : [], "stay");
  if (drop === null){ btn.disabled = false; return; }
  try {
    await removeTrips(drop);
    if (db){
      if (updating) await col("trips").doc(it.existingId).set(data); else await col("trips").add(data);
    } else {
      if (updating) trips = trips.map(t => t.id === it.existingId ? Object.assign({id: t.id}, data) : t);
      else trips = trips.concat([Object.assign({id: "local" + Date.now()}, data)]);
    }
    await dropItem(it).catch(() => {});
    renderInbox(); if (!db) renderAll();
    toast(updating ? "Stay updated in the tracker" : "Stay added to the tracker");
  } catch (e){ btn.disabled = false; err.textContent = "Couldn't save this stay. Check your connection (and that you can edit this tracker), then try again."; }
}
function setImportAvailable(ok){
  const drop = $("drop");
  drop.setAttribute("aria-disabled", ok ? "false" : "true"); drop.tabIndex = ok ? 0 : -1;
  $("pasteIn").disabled = !ok;
  if (!ok){ sample = null; $("extractMsg").textContent = window.TM_NO_IMPORT_MSG || "Reading documents needs Claude, which isn't available in this view. You can still add stays by hand on the Schengen Wheel tab."; }
  else $("extractMsg").textContent = "";
  updateExtractBtn(); refreshAllCards();
}

/* ---------- Jetstream globe ---------- */
const D3_URL = ASSETS.d3 || "https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js", TOPO_URL = ASSETS.topojson || "https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js";
const SMALL_PLACES = {"Vatican":[12.43,41.9],"Micronesia":[153.3,7.54],"Marshall Is.":[170.33,7.02],"N. Mariana Is.":[145.62,15.83],"U.S. Virgin Is.":[-64.8,17.96],"Guam":[144.77,13.44],"American Samoa":[-170.72,-14.3],"S. Geo. and the Is.":[-36.49,-54.46],"Br. Indian Ocean Ter.":[72.45,-7.33],"Saint Helena":[-9.7,-12.35],"Pitcairn Is.":[-128.32,-24.36],"Anguilla":[-63.07,18.22],"Cayman Is.":[-80.91,19.43],"Bermuda":[-64.76,32.31],"British Virgin Is.":[-64.47,18.53],"Turks and Caicos Is.":[-71.97,21.83],"Montserrat":[-62.19,16.74],"Jersey":[-2.13,49.22],"Guernsey":[-2.57,49.47],"Isle of Man":[-4.54,54.22],"Tonga":[-174.8,-20.42],"Singapore":[103.82,1.36],"Seychelles":[55.48,-4.66],"São Tomé and Principe":[6.72,0.44],"San Marino":[12.46,43.94],"Samoa":[-172.16,-13.75],"St. Vin. and Gren.":[-61.2,13.23],"Saint Lucia":[-60.97,13.89],"St. Kitts and Nevis":[-62.69,17.26],"Palau":[134.41,7.29],"Niue":[-169.87,-19.05],"Cook Is.":[-159.79,-21.22],"Aruba":[-69.98,12.52],"Curaçao":[-68.97,12.2],"Nauru":[166.93,-0.52],"Monaco":[7.41,43.75],"Mauritius":[57.57,-20.28],"Malta":[14.41,35.92],"Maldives":[73.46,3.73],"Liechtenstein":[9.54,47.14],"Kiribati":[-167.92,0.89],"Grenada":[-61.68,12.12],"St. Pierre and Miquelon":[-56.3,46.92],"Wallis and Futuna Is.":[-177.35,-13.89],"St-Martin":[-63.06,18.09],"St-Barthélemy":[-62.84,17.9],"Fr. Polynesia":[-144.8,-14.73],"Åland":[19.95,60.22],"Dominica":[-61.36,15.44],"Faeroe Is.":[-6.88,62.05],"Comoros":[43.68,-11.88],"Macao":[113.51,22.22],"Hong Kong":[114.11,22.4],"Cabo Verde":[-23.96,15.96],"Barbados":[-59.56,13.18],"Bahrain":[50.54,26.04],"Indian Ocean Ter.":[104.86,-10.66],"Heard I. and McDonald Is.":[73.52,-53.09],"Norfolk Island":[167.95,-29.05],"Ashmore and Cartier Is.":[123.58,-12.43],"Antigua and Barb.":[-61.79,17.28],"Andorra":[1.56,42.54],"Siachen Glacier":[77.18,35.39],"Sint Maarten":[-63.06,18.05]};
const ANCHORS = {"United States of America":[-98,39],"France":[2.4,46.6],"Norway":[9,61.5],"Russia":[90,60],"Netherlands":[5.3,52.2],"United Kingdom":[-2,53.5],"Spain":[-3.7,40.2],"Portugal":[-8,39.6],"Denmark":[9.5,56],"Canada":[-100,57],"Chile":[-71,-33],"New Zealand":[172.5,-41.5],"Greece":[22,39.3],"Italy":[12.5,42.8],"Croatia":[16,45.2],"Japan":[138,36.5],"Indonesia":[113,-2],"Malaysia":[102,4],"Ecuador":[-78.4,-1.5]};
const ALIASES = {"united states":"United States of America","usa":"United States of America","us":"United States of America","america":"United States of America","england":"United Kingdom","scotland":"United Kingdom","wales":"United Kingdom","northern ireland":"United Kingdom","uk":"United Kingdom","great britain":"United Kingdom","britain":"United Kingdom","czech republic":"Czechia","bosnia and herzegovina":"Bosnia and Herz.","north macedonia":"Macedonia","dominican republic":"Dominican Rep.","uae":"United Arab Emirates","türkiye":"Turkey","turkiye":"Turkey","ivory coast":"Côte d'Ivoire","holland":"Netherlands","the netherlands":"Netherlands","korea":"South Korea","republic of korea":"South Korea","vatican city":"Vatican","holy see":"Vatican","eswatini":"eSwatini","swaziland":"eSwatini","cape verde":"Cabo Verde","faroe islands":"Faeroe Is.","drc":"Dem. Rep. Congo","democratic republic of the congo":"Dem. Rep. Congo","central african republic":"Central African Rep.","south sudan":"S. Sudan","western sahara":"W. Sahara","st lucia":"Saint Lucia","st. lucia":"Saint Lucia","antigua and barbuda":"Antigua and Barb.","st kitts and nevis":"St. Kitts and Nevis","saint kitts and nevis":"St. Kitts and Nevis","solomon islands":"Solomon Is.","cayman islands":"Cayman Is.","british virgin islands":"British Virgin Is.","us virgin islands":"U.S. Virgin Is.","french polynesia":"Fr. Polynesia","tahiti":"Fr. Polynesia","hong kong sar":"Hong Kong","macau":"Macao","sao tome and principe":"São Tomé and Principe","east timor":"Timor-Leste","burma":"Myanmar","persia":"Iran","palestinian territories":"Palestine"};
const jet = {ready: false, loading: null, failed: false, feats: [], byName: new Map(), names: [], coords: new Map(), year: "all", planned: false, data: null, sel: null, hover: null,
  rot: [20, -35, 0], k: 1, spin: true, usStates: [], usByName: new Map(), usMesh: null, hoverState: null, selState: null, usOpen: false, clickTimer: {}, seg: 0, pt: 0, followAfter: 0, drag: false, fly: null, t: 0, last: 0, raf: 0, w: 0, colors: null, dirty: true, motion: true, centred: false};
try { jet.motion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e){}
jet.spin = jet.motion;
try { const sp = localStorage.getItem("jetstream-spin"); if (sp === "on") jet.spin = true; else if (sp === "off") jet.spin = false; } catch (e){}
jet.wasSpinning = jet.spin;
function jetSetSpin(on, remember){
  jet.spin = !!on; const b = document.getElementById("gSpin"); if (b) b.textContent = jet.spin ? "Pause spin" : "Spin";
  if (remember){ try { localStorage.setItem("jetstream-spin", jet.spin ? "on" : "off"); } catch (e){} }
  jetKick();
}
function jetDeselect(){ if (!jet.sel) return; jet.sel = null; jet.selState = null; jetSetSpin(jet.wasSpinning); jetRender(); }

function jetColors(){
  const cs = getComputedStyle(document.documentElement), g = n => cs.getPropertyValue(n).trim();
  jet.colors = {ocean: g("--ocean"), land: g("--land"), line: g("--land-line"), grat: g("--grat"), arc: g("--window"), ink: g("--ink"), surface: g("--surface"),
    area: Object.fromEntries(AREAS.map(a => [a.id, g(a.c.slice(4, -1))]))};
}
const jetAreaColor = a => (jet.colors && jet.colors.area[a]) || (jet.colors && jet.colors.area.Other) || "#888";
function jetCanon(raw){
  const s = String(raw || "").trim(); if (!s) return null;
  const l = s.toLowerCase(); if (ALIASES[l]) return ALIASES[l];
  const hit = jet.names.find(n => n.toLowerCase() === l);
  return hit || s;
}
function jetCoord(name){
  if (jet.coords.has(name)) return jet.coords.get(name);
  let c = ANCHORS[name] || SMALL_PLACES[name] || null;
  if (!c){ const f = jet.byName.get(name); if (f) c = d3.geoCentroid(f); }
  jet.coords.set(name, c); return c;
}
function jetYears(){
  const ys = new Set(), today = todayNum();
  trips.forEach(t => { const a0 = entryN(t), b0 = jet.planned ? exitN(t) : Math.min(exitN(t), today); if (b0 < a0) return;
    for (let y = yearOf(a0); y <= yearOf(b0); y++) ys.add(y); });
  return [...ys].sort((a, b) => a - b);
}
function jetCompute(){
  const today = todayNum(); let lo = -Infinity, hi = Infinity;
  if (jet.year !== "all"){ lo = Math.round(Date.UTC(+jet.year, 0, 1) / DAY); hi = Math.round(Date.UTC(+jet.year + 1, 0, 1) / DAY) - 1; }
  if (!jet.planned) hi = Math.min(hi, today);
  const stays = [];
  trips.slice().sort((p, q) => entryN(p) - entryN(q) || exitN(p) - exitN(q)).forEach(t => {
    const a = Math.max(entryN(t), lo), b = Math.min(exitN(t), hi); if (b < a) return;
    let names = String(t.country || "").split(",").map(jetCanon).filter(Boolean);
    if (!names.length){ const fb = t.area === "USA" ? "United States of America" : t.area === "UK" ? "United Kingdom" : null; if (fb) names = [fb]; }
    if (names.length) stays.push({t, a, b, names});
  });
  const map = new Map(), abroad = new Set();
  stays.forEach(s => {
    s.names.forEach(n => {
      let c = map.get(n); if (!c){ c = {name: n, days: new Set(), stays: [], area: s.t.area}; map.set(n, c); }
      for (let d = s.a; d <= s.b; d++) c.days.add(d);
      c.stays.push(s);
    });
    if (s.t.area !== "USA") for (let d = s.a; d <= s.b; d++) abroad.add(d);
  });
  const lines = []; let prev = null;
  stays.forEach(s => {
    if (prev && prev !== s.names[0]) lines.push([prev, s.names[0]]);
    for (let i = 1; i < s.names.length; i++) if (s.names[i] !== s.names[i - 1]) lines.push([s.names[i - 1], s.names[i]]);
    prev = s.names[s.names.length - 1];
  });
  const list = [...map.values()].map(c => ({name: c.name, area: c.area, n: c.days.size, stays: c.stays, ll: jetCoord(c.name), onMap: jet.byName.has(c.name) || !!SMALL_PLACES[c.name]}))
    .sort((x, y) => y.n - x.n || x.name.localeCompare(y.name));
  const segs = lines.map(([f, to]) => ({f, to, a: jetCoord(f), b: jetCoord(to)})).filter(x => x.a && x.b);
  const usa = list.find(v => v.name === "United States of America");
  if (usa){
    const per = new Map(), all = new Set(), covered = new Set();
    usa.stays.forEach(st => {
      for (let d = st.a; d <= st.b; d++) all.add(d);
      (Array.isArray(st.t.states) ? st.t.states : []).forEach(sg => {
        const code = stateCode(sg.state); if (!code || !sg.entry) return;
        const a = Math.max(st.a, toNum(sg.entry)), b = Math.min(st.b, sg.exit ? toNum(sg.exit) : st.b);
        if (b < a) return;
        let set = per.get(code); if (!set){ set = new Set(); per.set(code, set); }
        for (let d = a; d <= b; d++){ set.add(d); covered.add(d); }
      });
    });
    usa.states = [...per.entries()].map(([code, set]) => ({code, name: US_STATES[code], n: set.size})).sort((x, y) => y.n - x.n || x.name.localeCompare(y.name));
    usa.unrecorded = [...all].filter(d => !covered.has(d)).length;
  }
  return {stays, list, byName: new Map(list.map(v => [v.name, v])), segs, abroad: abroad.size, lo, hi};
}
function jetRender(){
  if (!jet.ready) return;
  jet.data = jetCompute(); jet.dirty = false;
  const d = jet.data, today = todayNum();
  // period chips
  const box = $("jetYears"); box.textContent = "";
  [["all", "All time"]].concat(jetYears().reverse().map(y => [String(y), String(y)])).forEach(([v, label]) => {
    box.appendChild(h("button", {type: "button", text: label, "aria-pressed": String(jet.year === v), onclick: () => { jet.year = v; if (jet.sel){ jet.sel = null; jet.selState = null; jetSetSpin(jet.wasSpinning); } jetRender(); }}));
  });
  const span = d.stays.length ? fmt(Math.min.apply(null, d.stays.map(s => s.a))) + " – " + fmt(Math.max.apply(null, d.stays.map(s => s.b))) : "";
  $("jetCaption").textContent = (jet.year === "all" ? "All time" : jet.year) + (span ? " · " + span : "");
  const fact = (n, label) => h("div", {class: "fact"}, [h("b", {text: String(n)}), h("span", {class: "small muted", text: label})]);
  const st = $("jetStats"); st.textContent = "";
  st.append(fact(d.list.length, d.list.length === 1 ? "country" : "countries"), fact(d.stays.length, d.stays.length === 1 ? "stay" : "stays"),
    fact(d.segs.length, d.segs.length === 1 ? "journey" : "journeys"));
  // list
  const ol = $("jetList"); ol.textContent = "";
  if (!d.list.length){
    ol.appendChild(h("li", {class: "small muted", style: "padding:12px 4px", text: !jet.planned && jet.year !== "all" && +jet.year > yearOf(today) ? "Nothing here yet. Tick Include planned stays to see upcoming trips." : "No stays logged in this period."}));
  }
  d.list.forEach(v => {
    const hasStates = !!(v.states && v.states.length);
    /* a country with a state breakdown (the USA): one click selects it and folds the states away; a double click opens them */
    /* the first click waits a moment, so the page doesn't shift under a second click */
    const pick = () => {
      if (!hasStates){ Object.keys(jet.clickTimer).forEach(t => { clearTimeout(jet.clickTimer[t]); delete jet.clickTimer[t]; }); jet.selState = null; jetSelect(v.name, true); jetScrollTop(); return; }
      const k = "list:" + v.name;
      if (jet.clickTimer[k]){ clearTimeout(jet.clickTimer[k]); delete jet.clickTimer[k]; jet.usOpen = true; jet.selState = null; jetSelect(v.name, true); return; }
      jet.clickTimer[k] = setTimeout(() => { delete jet.clickTimer[k]; jet.usOpen = false; jet.selState = null; jetSelect(v.name, true); jetScrollTop(); }, 300);
    };
    const b = h("button", {type: "button", "aria-current": String(jet.sel === v.name && !jet.selState), onclick: pick,
      "aria-expanded": hasStates ? String(jet.usOpen) : null, title: hasStates ? (jet.usOpen ? "Click to fold the states away" : "Double-click to see each state") : null}, [
      h("span", {class: "sw", style: "--c:" + jetAreaColor(v.area)}),
      h("span", {class: "nm", text: v.name + (v.onMap ? "" : " (not on the map)") + (hasStates && !jet.usOpen ? " ▸" : hasStates ? " ▾" : "")}),
      h("span", {class: "dd", text: plural(v.n, "day")})
    ]);
    ol.appendChild(h("li", {}, [b]));
    if (hasStates && jet.usOpen){
      v.states.forEach(st => ol.appendChild(h("li", {class: "sub"}, [h("button", {type: "button", "aria-current": String(jet.sel === v.name && jet.selState === st.name),
        onclick: () => { jet.selState = st.name; jetSelect(v.name, true, st.name); jetScrollTop(); }}, [
        h("span", {class: "sw", style: "--c:" + jetAreaColor(v.area) + ";opacity:.55"}), h("span", {class: "nm", text: st.name}), h("span", {class: "dd", text: plural(st.n, "day")})])])));
      if (v.unrecorded) ol.appendChild(h("li", {class: "sub"}, [h("span", {class: "subnote", text: "State not recorded · " + plural(v.unrecorded, "day")})]));
    }
  });
  jetDetail();
  if (!jet.centred && d.list.length){ const top = d.list.find(v => v.ll); if (top){ jet.rot = [-top.ll[0], Math.max(-60, Math.min(60, -top.ll[1])), 0]; } jet.centred = true; }
  jetKick();
}
function jetDetail(){
  const el = $("jetDetail"), v = jet.sel && jet.data.byName.get(jet.sel);
  el.textContent = ""; el.hidden = !jet.sel;
  if (!jet.sel) return;
  el.appendChild(h("div", {class: "rhead"}, [h("span", {class: "t", text: jet.sel}),
    h("button", {class: "btn ghost sm", type: "button", text: "Close", onclick: jetDeselect})]));
  if (!v){ el.appendChild(h("span", {class: "muted", text: "No stays logged here in this period."})); return; }
  el.appendChild(h("span", {}, [h("span", {class: "tag", style: "--c:" + jetAreaColor(v.area), text: v.area}), document.createTextNode("  " + plural(v.n, "day") + " across " + plural(v.stays.length, "stay"))]));
  if (v.states && v.states.length && (jet.usOpen || jet.selState)){
    const st = jet.selState && v.states.find(z => z.name === jet.selState);
    if (jet.selState) el.appendChild(h("span", {class: "small", text: jet.selState + ": " + (st ? plural(st.n, "day") : "no days recorded in this period")}));
    el.appendChild(h("span", {class: "small muted", text: "By state: " + v.states.map(z => z.name + " " + z.n).join(", ") + (v.unrecorded ? "; not recorded " + v.unrecorded : "")}));
  }
  el.appendChild(h("ul", {}, v.stays.slice().reverse().map(s => {
    const sts = Array.isArray(s.t.states) ? [...new Set(s.t.states.filter(g => g.entry && toNum(g.entry) <= s.b && (!g.exit || toNum(g.exit) >= s.a)).map(g => g.state))] : [];
    return h("li", {text: fmt(s.a) + " – " + fmt(s.b) + " · " + plural(s.b - s.a + 1, "day") + (s.names.length > 1 ? " (" + s.names.join(", ") + ")" : "") + (sts.length ? " · " + sts.join(", ") : "")});
  })));
}
/* after picking from the list, bring the globe and the stay details back into view */
function jetScrollTop(){
  const g = $("globeBox"); if (!g) return; const top = g.getBoundingClientRect().top;
  if (top < 0 || top > window.innerHeight * 0.4) window.scrollTo({top: Math.max(0, window.scrollY + top - 12), behavior: jet.motion ? "smooth" : "auto"});
}
function jetSelect(name, fly, state){
  if (!jet.sel) jet.wasSpinning = jet.spin;
  jet.sel = name; jetSetSpin(false); jetRender();
  const sf = state && jet.usByName.get(state), ll = sf ? d3.geoCentroid(sf) : jetCoord(name);
  if (fly && ll){
    let lam = -ll[0]; while (lam - jet.rot[0] > 180) lam -= 360; while (lam - jet.rot[0] < -180) lam += 360;
    jet.fly = {start: performance.now(), from: jet.rot.slice(), to: [lam, Math.max(-70, Math.min(70, -ll[1])), 0]}; jetKick();
  }
}
/* ---------- full screen: the whole Worldview card, expanded ---------- */
const FULL_IN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>', FULL_OUT = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
function jetFullButton(){ const b = $("gFull"); b.innerHTML = jet.full ? FULL_OUT : FULL_IN; b.setAttribute("aria-label", jet.full ? "Exit full screen" : "Show Worldview full screen"); b.title = jet.full ? "Exit full screen (Esc)" : "Full screen"; }
function jetEnterFull(){
  if (jet.full) return; const card = $("jetCard");
  jet.full = true; card.classList.add("jfull"); document.documentElement.style.overflow = "hidden"; $("gtip").hidden = true;
  try { const p = card.requestFullscreen ? card.requestFullscreen({navigationUI: "hide"}) : card.webkitRequestFullscreen ? card.webkitRequestFullscreen() : null; if (p && p.catch) p.catch(() => {}); } catch (e){}
  try { if (navigator.wakeLock) navigator.wakeLock.request("screen").then(l => { jet.wake = l; }, () => {}); } catch (e){}
  jetFullButton(); requestAnimationFrame(() => { jet.w = 0; jetSize(); jetKick(); });
}
function jetExitFull(){
  if (!jet.full) return; const card = $("jetCard");
  jet.full = false; card.classList.remove("jfull"); document.documentElement.style.overflow = "";
  if (document.fullscreenElement || document.webkitFullscreenElement){ try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e){} }
  if (jet.wake){ try { jet.wake.release(); } catch (e){} jet.wake = null; }
  jetFullButton(); jet.w = 0; jetSize(); jetKick(); $("gFull").focus({preventScroll: true});
}
function jetSize(){
  const box = $("globeBox"), c = $("globe"), dpr = window.devicePixelRatio || 1;
  if (jet.full){ const room = Math.max(260, Math.min(box.parentNode.clientWidth, window.innerHeight - box.getBoundingClientRect().top + $("jetCard").getBoundingClientRect().top - 90)); box.style.maxWidth = Math.round(room) + "px"; }
  else box.style.maxWidth = "";
  const w = Math.round(box.clientWidth);
  if (!w || w === jet.w) return;
  jet.w = w; c.width = Math.round(w * dpr); c.height = Math.round(w * dpr);
  jetKick();
}
function jetDraw(){
  const c = $("globe"), w = jet.w; if (!w || !jet.data || !jet.colors) return;
  const ctx = c.getContext("2d"), dpr = window.devicePixelRatio || 1, col = jet.colors;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, w);
  const P = jet.proj.rotate(jet.rot).scale(w / 2 * 0.94 * jet.k).translate([w / 2, w / 2]), path = d3.geoPath(P, ctx);
  const centre = [-jet.rot[0], -jet.rot[1]], visible = ll => d3.geoDistance(ll, centre) < Math.PI / 2 - 0.01;
  ctx.beginPath(); path({type: "Sphere"}); ctx.fillStyle = col.ocean; ctx.fill();
  ctx.beginPath(); path(jet.grat); ctx.strokeStyle = col.grat; ctx.lineWidth = 0.6; ctx.stroke();
  ctx.beginPath(); path(jet.all); ctx.fillStyle = col.land; ctx.fill();
  const d = jet.data, max = Math.max(1, ...d.list.map(v => v.n));
  const usa = d.byName.get("United States of America"), byState = usa && usa.states && usa.states.length && jet.usStates.length;
  d.list.forEach(v => { const f = jet.byName.get(v.name); if (!f) return;
    if (byState && v === usa){ ctx.beginPath(); path(f); ctx.globalAlpha = 0.18; ctx.fillStyle = jetAreaColor(v.area); ctx.fill(); ctx.globalAlpha = 1; return; }
    ctx.beginPath(); path(f); ctx.globalAlpha = 0.4 + 0.55 * Math.log1p(v.n) / Math.log1p(max); ctx.fillStyle = jetAreaColor(v.area); ctx.fill(); ctx.globalAlpha = 1; });
  if (byState){
    const smax = Math.max(1, ...usa.states.map(x => x.n));
    usa.states.forEach(st => { const f = jet.usByName.get(st.name); if (!f) return;
      ctx.beginPath(); path(f); ctx.globalAlpha = 0.4 + 0.55 * Math.log1p(st.n) / Math.log1p(smax); ctx.fillStyle = jetAreaColor(usa.area); ctx.fill(); ctx.globalAlpha = 1; });
  }
  ctx.beginPath(); path(jet.mesh); ctx.strokeStyle = col.line; ctx.lineWidth = 0.5; ctx.stroke();
  if (jet.usMesh){ ctx.beginPath(); path(jet.usMesh); ctx.strokeStyle = col.line; ctx.lineWidth = 0.4; ctx.stroke(); }
  [jet.hoverState, jet.selState].forEach((n, i) => { const f = n && jet.usByName.get(n); if (!f) return; ctx.beginPath(); path(f); ctx.strokeStyle = col.ink; ctx.lineWidth = i ? 1.8 : 1.1; ctx.stroke(); });
  [jet.hover, jet.sel].forEach((n, i) => { const f = n && jet.byName.get(n); if (!f) return; ctx.beginPath(); path(f); ctx.strokeStyle = col.ink; ctx.lineWidth = i ? 2 : 1.2; ctx.stroke(); });
  // journeys in and out of the selected country only
  const seen = new Set(), segs = jet.sel ? d.segs.filter(s => (s.f === jet.sel || s.to === jet.sel) && !seen.has(s.f + ">" + s.to) && seen.add(s.f + ">" + s.to)) : [];
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = col.arc; ctx.lineWidth = 1.8;
  segs.forEach(s => { ctx.beginPath(); path({type: "LineString", coordinates: [s.a, s.b]}); ctx.stroke(); });
  ctx.restore();
  d.list.forEach(v => { if (!v.ll || !visible(v.ll)) return; const p = P(v.ll), r = Math.min(9, 3 + Math.sqrt(v.n) * 0.45);
    ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, TAU); ctx.fillStyle = jetAreaColor(v.area); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = col.surface; ctx.stroke();
    if (v.name === jet.sel){ ctx.beginPath(); ctx.arc(p[0], p[1], r + 3, 0, TAU); ctx.strokeStyle = col.ink; ctx.lineWidth = 1.5; ctx.stroke(); } });
  ctx.beginPath(); path({type: "Sphere"}); ctx.strokeStyle = col.line; ctx.lineWidth = 1; ctx.stroke();
  // a plane at each line's midpoint, pointing the way you flew
  segs.forEach(s => {
    const both = seen.has(s.to + ">" + s.f), t = both ? 0.38 : 0.5;
    const gi = d3.geoInterpolate(s.a, s.b), m = gi(t), m2 = gi(t + 0.01);
    if (!visible(m) || !visible(m2)) return;
    const p = P(m), q = P(m2), ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
    if (!isFinite(ang) || (q[0] === p[0] && q[1] === p[1])) return;
    ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(ang); ctx.scale(0.86, 0.86);
    ctx.beginPath();
    ctx.moveTo(10, 0); ctx.lineTo(4, 1.3); ctx.lineTo(1, 1.3); ctx.lineTo(-3, 7.5); ctx.lineTo(-5.2, 7.5); ctx.lineTo(-2.2, 1.3); ctx.lineTo(-6.5, 1.3); ctx.lineTo(-8.5, 4); ctx.lineTo(-10, 4); ctx.lineTo(-8.8, 0);
    ctx.lineTo(-10, -4); ctx.lineTo(-8.5, -4); ctx.lineTo(-6.5, -1.3); ctx.lineTo(-2.2, -1.3); ctx.lineTo(-5.2, -7.5); ctx.lineTo(-3, -7.5); ctx.lineTo(1, -1.3); ctx.lineTo(4, -1.3); ctx.closePath();
    ctx.lineJoin = "round"; ctx.lineWidth = 2.5; ctx.strokeStyle = col.surface; ctx.stroke();
    ctx.fillStyle = col.ink; ctx.fill();
    ctx.restore();
  });
}
function jetLoop(ts){
  jet.raf = 0;
  if ($("view-jetstream").hidden || document.hidden) { jet.last = 0; return; }
  const dt = jet.last ? Math.min(50, ts - jet.last) : 16; jet.last = ts; jet.t += dt;
  if (jet.fly){
    const p = Math.min(1, (ts - jet.fly.start) / 900), e = d3.easeCubicInOut(p);
    jet.rot = jet.fly.from.map((v, i) => v + (jet.fly.to[i] - v) * e);
    if (p >= 1) jet.fly = null;
  } else if (jet.spin && !jet.drag) jet.rot[0] += dt * 0.004;
  jetDraw();
  if (jet.fly || (jet.spin && !jet.drag)) jet.raf = requestAnimationFrame(jetLoop); else jet.last = 0;
}
function jetKick(){ if (jet.ready && !jet.raf) jet.raf = requestAnimationFrame(jetLoop); }
function jetHit(x, y){
  const P = jet.proj, tr = P.translate(); if (Math.hypot(x - tr[0], y - tr[1]) > P.scale()) return null;
  const ll = P.invert([x, y]);
  if (!ll || !isFinite(ll[0]) || !isFinite(ll[1])) return null;
  const centre = [-jet.rot[0], -jet.rot[1]];
  if (d3.geoDistance(ll, centre) > Math.PI / 2) return null;
  for (const v of jet.data.list){ if (!v.ll || d3.geoDistance(v.ll, centre) > Math.PI / 2) continue; const p = P(v.ll); if (Math.hypot(p[0] - x, p[1] - y) < 10) return v.name; }
  for (const f of jet.feats) if (d3.geoContains(f, ll)) return f.properties.name;
  return null;
}
function jetStateAt(x, y){
  if (!jet.usStates.length) return null;
  const ll = jet.proj.invert([x, y]); if (!ll || !isFinite(ll[0])) return null;
  for (const f of jet.usStates) if (d3.geoContains(f, ll)) return f.properties.name;
  return null;
}
function jetTip(name, x, y){
  const tip = $("gtip");
  if (!name){ tip.hidden = true; return; }
  const v = jet.data.byName.get(name); tip.textContent = "";
  if (name === "United States of America" && jet.hoverState){
    const st = v && v.states && v.states.find(z => z.name === jet.hoverState);
    tip.append(h("b", {text: jet.hoverState}), document.createTextNode(st ? plural(st.n, "day") : "No days recorded in this period"));
  } else tip.append(h("b", {text: name}), document.createTextNode(v ? plural(v.n, "day") + " · " + plural(v.stays.length, "stay") : "Not visited in this period"));
  tip.hidden = false;
  const bw = jet.w, tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = Math.min(bw - tw - 4, x + 14) + "px"; tip.style.top = Math.min(bw - th - 4, y + 14) + "px";
}
function jetWire(){
  const c = $("globe"), ptrs = new Map(); let down = null, pinch = null;
  const pos = e => { const r = c.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
  const setK = k => { jet.k = Math.max(0.9, Math.min(8, k)); jetKick(); };
  c.addEventListener("pointerdown", e => {
    c.setPointerCapture(e.pointerId); const p = pos(e); ptrs.set(e.pointerId, p);
    if (ptrs.size === 1){ down = {x: p.x, y: p.y, rot: jet.rot.slice(), moved: false}; jet.drag = true; jet.fly = null; c.classList.add("dragging"); }
    else if (ptrs.size === 2){ const [a, b] = [...ptrs.values()]; pinch = {d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: jet.k}; down = null; }
  });
  c.addEventListener("pointermove", e => {
    const p = pos(e);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, p);
    if (pinch && ptrs.size === 2){ const [a, b] = [...ptrs.values()]; setK(pinch.k * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d); return; }
    if (down){
      const dx = p.x - down.x, dy = p.y - down.y; if (Math.hypot(dx, dy) > 4) down.moved = true;
      const s = 0.28 / jet.k; jet.rot = [down.rot[0] + dx * s, Math.max(-85, Math.min(85, down.rot[1] - dy * s)), 0];
      $("gtip").hidden = true; jetKick(); return;
    }
    if (e.pointerType === "mouse" && jet.data){
      const st = jetStateAt(p.x, p.y), n = jetHit(p.x, p.y) || (st ? "United States of America" : null), hs = n === "United States of America" ? st : null;
      if (n !== jet.hover || hs !== jet.hoverState){ jet.hover = n; jet.hoverState = hs; jetKick(); }
      jetTip(n, p.x, p.y);
    }
  });
  const end = e => {
    const p = pos(e);
    if (down && !down.moved && ptrs.size === 1){
      const st = jetStateAt(p.x, p.y), n = jetHit(p.x, p.y) || (st ? "United States of America" : null);
      const hasStates = n && jet.data && jet.data.byName.get(n) && (jet.data.byName.get(n).states || []).length, k = "globe:" + n, pt0 = e.pointerType;
      if (hasStates && jet.clickTimer[k]){ clearTimeout(jet.clickTimer[k]); delete jet.clickTimer[k]; jet.usOpen = true; jet.selState = st; if (jet.sel !== n) jetSelect(n, false); else jetRender(); }
      else if (hasStates){
        jet.clickTimer[k] = setTimeout(() => { delete jet.clickTimer[k];
          if (jet.usOpen && jet.sel === n){ jet.usOpen = false; jet.selState = st; jetRender(); }
          else if (!(jet.sel === n && jet.selState === st)){ jet.usOpen = false; jet.selState = st; jetSelect(n, false); if (pt0 === "mouse") jetTip(n, p.x, p.y); }
          else { jetDeselect(); $("gtip").hidden = true; }
        }, 300);
      }
      else if (n === "United States of America" && !(jet.sel === n && jet.selState === st)){ jet.selState = st; jetSelect(n, false); if (e.pointerType === "mouse") jetTip(n, p.x, p.y); }
      else if (!n || n === jet.sel){ jetDeselect(); $("gtip").hidden = true; }
      else { jet.selState = null; jetSelect(n, false); if (e.pointerType === "mouse") jetTip(n, p.x, p.y); }
    }
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
    if (!ptrs.size){ down = null; jet.drag = false; c.classList.remove("dragging"); jetKick(); }
  };
  c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
  c.addEventListener("pointerleave", e => { if (e.pointerType === "mouse"){ jet.hover = null; $("gtip").hidden = true; jetKick(); } });
  c.addEventListener("wheel", e => { e.preventDefault(); setK(jet.k * Math.exp(-e.deltaY * 0.0015)); }, {passive: false});
  $("gZoomIn").addEventListener("click", () => setK(jet.k * 1.4));
  $("gZoomOut").addEventListener("click", () => setK(jet.k / 1.4));
  $("gReset").addEventListener("click", () => { jet.k = 1; jet.sel = null; jet.selState = null; jet.centred = false; jet.fly = null; jetSetSpin(jet.wasSpinning || jet.spin); jetRender(); });
  $("gFull").addEventListener("click", () => { if (jet.full) jetExitFull(); else jetEnterFull(); });
  document.addEventListener("keydown", e => { if (jet.full && e.key === "Escape") jetExitFull(); });
  const onFs = () => { if (jet.full && !(document.fullscreenElement || document.webkitFullscreenElement)) jetExitFull(); };
  document.addEventListener("fullscreenchange", onFs); document.addEventListener("webkitfullscreenchange", onFs);
  window.addEventListener("resize", () => { if (jet.full){ jet.w = 0; jetSize(); } });
  $("gSpin").addEventListener("click", () => { jetSetSpin(!jet.spin, true); if (!jet.sel) jet.wasSpinning = jet.spin; });
  $("jetPlanned").addEventListener("change", e => { jet.planned = e.target.checked; if (!jet.planned && jet.year !== "all" && !jetYears().includes(+jet.year)) jet.year = "all"; jetRender(); });
  $("gSpin").textContent = jet.spin ? "Pause spin" : "Spin";
  if (window.ResizeObserver) new ResizeObserver(jetSize).observe($("globeBox")); else window.addEventListener("resize", jetSize);
  try { window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { jetColors(); jetKick(); }); } catch (e){}
  new MutationObserver(() => { jetColors(); jetKick(); }).observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme", "class", "style"]});
  document.addEventListener("visibilitychange", jetKick);
}
async function jetOpen(){
  if (jet.ready){ if (jet.dirty) jetRender(); jetSize(); jetKick(); return; }
  if (jet.loading) return jet.loading;
  jet.loading = (async () => {
    try {
      if (!window.d3) await loadScript(D3_URL);
      if (!window.topojson) await loadScript(TOPO_URL);
      const res = await fetch("countries-110m.json"); if (!res.ok) throw new Error("map");
      const topo = await res.json();
      jet.feats = topojson.feature(topo, topo.objects.countries).features;
      jet.feats.forEach(f => jet.byName.set(f.properties.name, f));
      jet.names = jet.feats.map(f => f.properties.name).concat(Object.keys(SMALL_PLACES));
      jet.all = {type: "FeatureCollection", features: jet.feats};
      jet.mesh = topojson.mesh(topo, topo.objects.countries, (a, b) => a !== b);
      try {
        const ur = await fetch("us-states-10m.json");
        if (ur.ok){ const us = await ur.json();
          jet.usStates = topojson.feature(us, us.objects.states).features;
          jet.usStates.forEach(f => jet.usByName.set(f.properties.name, f));
          jet.usMesh = topojson.mesh(us, us.objects.states, (a, b) => a !== b); }
      } catch (e){}
      jet.grat = d3.geoGraticule10();
      jet.proj = d3.geoOrthographic().clipAngle(90).precision(0.6);
      jetColors(); jetWire(); jet.ready = true; $("gmsg").hidden = true;
      jetSize(); jetRender();
    } catch (e){
      jet.failed = true; jet.loading = null;
      $("gmsg").textContent = "The globe couldn't load. Check your connection, then open this tab again.";
    }
  })();
  return jet.loading;
}

/* summary slider: one row of tables shows; the slider glides the others into view */
function updateSumSlider(){
  const g = $("sumGrid"), sl = $("sumSlider"), max = g.scrollWidth - g.clientWidth;
  $("sumSlide").hidden = max <= 2;
  if (document.activeElement !== sl) sl.value = String(max > 0 ? g.scrollLeft / max * 1000 : 0);
}
(function(){
  const g = $("sumGrid"), sl = $("sumSlider");
  sl.addEventListener("input", () => { g.scrollLeft = sl.value / 1000 * (g.scrollWidth - g.clientWidth); updateSumSlider(); });
  sl.addEventListener("change", updateSumSlider);
  g.addEventListener("scroll", updateSumSlider, {passive: true});
  if (window.ResizeObserver) new ResizeObserver(updateSumSlider).observe(g); else window.addEventListener("resize", updateSumSlider);
})();

/* ---------- date fields ---------- */
const VAL = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value"), DIS = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "disabled");
function parseDateText(raw){
  const s = String(raw || "").trim(); let y, m, d, x, yl = 4;
  if ((x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
  else if ((x = s.match(/^(\d{1,2})[\s\/.-]+([A-Za-z]{3,})\.?[\s\/.,-]+(\d{4}|\d{2})$/))) {
    d = +x[1]; y = +x[3]; yl = x[3].length; const k = x[2].slice(0, 3).toLowerCase(); m = MON3.findIndex(n => n.toLowerCase() === k) + 1; if (!m) return null;
  } else if ((x = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})$/))) { d = +x[1]; m = +x[2]; y = +x[3]; yl = x[3].length; }
  else if ((x = s.match(/^(\d{2})(\d{2})(\d{4}|\d{2})$/))) { d = +x[1]; m = +x[2]; y = +x[3]; yl = x[3].length; }
  else return null;
  if (yl === 2) y += 2000;
  if (y < 1900 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}
const ICON_CAL = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>';
function enhanceDate(inp){
  if (!inp || inp.dataset.enh) return; inp.dataset.enh = "1";
  const wrap = document.createElement("span"); wrap.className = "dfield";
  inp.parentNode.insertBefore(wrap, inp);
  const txt = document.createElement("input"); txt.type = "text"; txt.className = "dtext"; txt.placeholder = "dd/mm/yyyy"; txt.inputMode = "numeric"; txt.autocomplete = "off"; txt.spellcheck = false;
  if (inp.id){ txt.id = inp.id + "-text"; document.querySelectorAll('label[for="' + inp.id + '"]').forEach(l => { l.htmlFor = txt.id; }); }
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "dpick"; btn.innerHTML = ICON_CAL; btn.setAttribute("aria-label", "Choose a date from the calendar");
  wrap.append(txt, btn, inp); inp.classList.add("dnative"); inp.tabIndex = -1; inp.setAttribute("aria-hidden", "true");
  const sync = () => { const v = VAL.get.call(inp); txt.value = v ? fmtField(toNum(v)) : inp.dataset.emptyToday ? fmtField(todayNum()) : ""; txt.classList.remove("bad"); txt.removeAttribute("aria-invalid"); };
  Object.defineProperty(inp, "value", {configurable: true, get(){ return VAL.get.call(inp); }, set(v){ VAL.set.call(inp, v); sync(); }});
  Object.defineProperty(inp, "disabled", {configurable: true, get(){ return DIS.get.call(inp); }, set(v){ DIS.set.call(inp, v); txt.disabled = !!v; btn.disabled = !!v; }});
  txt.disabled = btn.disabled = DIS.get.call(inp);
  inp.addEventListener("input", sync); inp.addEventListener("change", sync);
  if (inp.form) inp.form.addEventListener("reset", () => setTimeout(sync));
  const fire = () => { inp.dispatchEvent(new Event("input", {bubbles: true})); inp.dispatchEvent(new Event("change", {bubbles: true})); };
  const commit = () => {
    const raw = txt.value.trim();
    if (!raw){ if (VAL.get.call(inp)){ VAL.set.call(inp, ""); fire(); } sync(); return; }
    const iso = parseDateText(raw);
    if (!iso){ txt.classList.add("bad"); txt.setAttribute("aria-invalid", "true"); return; }
    if (iso !== VAL.get.call(inp)){ VAL.set.call(inp, iso); fire(); }
    sync();
  };
  txt.addEventListener("input", e => {
    let v = txt.value;
    if (e.inputType === "insertText"){
      if (e.data === "/" && /\/\/$/.test(v)) v = v.slice(0, -1);
      else if (/^\d$/.test(e.data || "") && /^(\d{2}|\d{2}\/\d{2})$/.test(v)) v += "/";
      if (v !== txt.value) txt.value = v;
    }
    txt.classList.remove("bad"); txt.removeAttribute("aria-invalid");
    const iso = /\d{4}$/.test(v.trim()) ? parseDateText(v) : null;
    if (iso && iso !== VAL.get.call(inp)){ VAL.set.call(inp, iso); fire(); }
  });
  txt.addEventListener("blur", commit);
  txt.addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); commit(); } });
  btn.addEventListener("click", () => { try { inp.showPicker(); } catch (e){ inp.style.pointerEvents = "auto"; inp.focus(); inp.click(); inp.style.pointerEvents = ""; } });
  sync();
}
function badDateField(root){ return (root || document).querySelector(".dtext.bad"); }
const BAD_DATE_MSG = "Enter dates as dd/mm/yyyy, for example 26/11/2026.";
function enhanceDates(root){ (root || document).querySelectorAll('input[type="date"]:not([data-enh])').forEach(enhanceDate); }

/* ---------- tabs ---------- */
function showView(name, fromHash){
  if (name !== "dashboard" && name !== "jetstream") name = "tracker";
  document.querySelectorAll(".tabs button").forEach(b => b.setAttribute("aria-selected", b.dataset.view === name ? "true" : "false"));
  $("view-dashboard").hidden = name !== "dashboard";
  $("view-tracker").hidden = name !== "tracker";
  $("view-jetstream").hidden = name !== "jetstream";
  if (name === "jetstream") jetOpen();
  if (!fromHash){ try { history.replaceState(null, "", "#" + name); } catch (e) { location.hash = name; } }
}

/* ---------- render ---------- */
function renderBalance(){
  const set = daySet("Schengen", trips), day = asOf(), today = todayNum();
  const used = usedOn(set, day), left = LIMIT - used;
  $("left").textContent = loaded ? left : "–";
  const st = $("status");
  const tight = buffer > 0 && left < buffer;
  st.className = "pill " + (left < 0 ? "bad" : tight ? "warn" : "ok");
  st.textContent = left < 0 ? "Over the limit" : tight ? "Into your buffer" : "Within the limit";
  $("balText").textContent = plural(used, "day") + " used in the 180 days to " + fmt(day) + (day === today ? " (today)." : ".");
  const pct = Math.min(100, used / LIMIT * 100);
  $("meterUsed").style.width = pct + "%";
  $("meterUsed").className = left < 0 ? "over" : "";
  $("meter").setAttribute("aria-label", used + " of 90 days used");
  $("usedTxt").textContent = used + " used";
  $("leftTxt").textContent = left < 0 ? Math.abs(left) + " over" : left + " left";

  renderDial(set, day);
  renderChart(set, day);
}

function renderChart(set, day){
  const W = 640, H = 170, L = 34, R = 14, T = 14, B = 26, n = WINDOW;
  const vals = []; for (let i = 0; i <= n; i++) vals.push(usedOn(set, day + i));
  const top = Math.max(100, Math.ceil((Math.max.apply(null, vals) + 8) / 10) * 10);
  const x = i => L + (W - L - R) * i / n, y = v => T + (H - T - B) * (1 - v / top);
  let line = "M" + x(0) + " " + y(vals[0]);
  for (let i = 1; i <= n; i++) line += " H" + x(i).toFixed(1) + " V" + y(vals[i]).toFixed(1);
  const area = line + " V" + y(0) + " H" + x(0) + " Z";
  const tick = (i, anchor) => '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="' + anchor + '">' + fmt(day + i, false) + '</text>';
  $("chart").innerHTML =
    '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '"/>' +
    '<path class="area" d="' + area + '"/><path class="line" d="' + line + '"/>' +
    '<line class="limit" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(LIMIT) + '" y2="' + y(LIMIT) + '"/>' +
    '<text class="lim-t" x="' + (L - 6) + '" y="' + (y(LIMIT) + 4) + '" text-anchor="end">90</text>' +
    '<text x="' + (L - 6) + '" y="' + (y(0) + 4) + '" text-anchor="end">0</text>' +
    '<circle class="dot" r="4" cx="' + x(0) + '" cy="' + y(vals[0]) + '"/>' +
    tick(0, "start") + tick(60, "middle") + tick(120, "middle") + tick(180, "end");
  let last = -Infinity; for (const d of set) if (d > last) last = d;
  $("clearTxt").textContent = !set.size ? "" :
    last + WINDOW <= day ? "Your window is completely clear." :
    "Days drop out of the window 180 days after you spent them. With no further trips, the window is completely clear from " + fmt(last + WINDOW) + ".";
}

function renderEarliest(set){
  const out = $("earliestOut"), today = todayNum();
  if (!loaded){ out.textContent = ""; return; }
  let last = -Infinity; for (const d of set) if (d > last) last = d;
  const from = Math.max(today, last + 1);
  const tiers = []; let best = 0;
  for (let k = 0; k <= 200 && best < LIMIT; k++){
    const n = maxStay(set, from + k, LIMIT);
    if (n > best){ best = n; tiers.push({day: from + k, n}); }
  }
  const basis = last >= today ? "Counted from the end of your last logged Schengen trip (" + fmt(last) + ")." : "Counted from today; no current or planned Schengen trips are logged.";
  const when = d => d === from ? (last >= today ? fmt(d) + ", straight after that trip" : "today") : fmt(d);
  let html;
  if (!tiers.length) html = "No Schengen days become available in the next 200 days.";
  else {
    const first = tiers[0], full = tiers[tiers.length - 1];
    html = first.n >= LIMIT ? "A full <b>90 days</b> from <b>" + when(first.day) + "</b>."
      : "Up to <b>" + plural(first.n, "day") + "</b> from <b>" + when(first.day) + "</b>." +
        (full.n >= LIMIT ? " A full <b>90 days</b> from <b>" + fmt(full.day) + "</b>." : "") +
        (tiers.length > 2 ? " In between, the maximum rises step by step; check a date below." : "");
  }
  out.innerHTML = html + '<br><span class="small muted">' + basis + "</span>";
}
function renderPlanner(set){
  renderEarliest(set);
  const v = $("planDate").value, out = $("planOut");
  if (!v){ out.textContent = "Pick a date to see the longest continuous stay your logged trips allow."; out.className = "out muted"; return; }
  const start = toNum(v), n = maxStay(set, start);
  out.className = "out";
  if (n > 0){ out.innerHTML = "Up to <b>" + plural(n, "day") + "</b>, leaving by <b>" + fmt(start + n - 1) + "</b>."; return; }
  let next = null; for (let k = 1; k < 400; k++) if (maxStay(set, start + k) > 0){ next = start + k; break; }
  out.innerHTML = "<b>No days available</b> on that date." + (next ? " The earliest you could enter is " + fmt(next) + "." : "");
}

function tripRow(t, schSet){
  const today = todayNum(), a = entryN(t), b = exitN(t), days = b - a + 1;
  const state = a > today ? "Planned" : (!t.exit || b >= today) ? "Now" : "";
  const row = document.createElement("div"); row.className = "trip";
  const main = document.createElement("div"); main.style.minWidth = "0";
  const where = document.createElement("div"); where.className = "where";
  const name = document.createElement("span"); name.textContent = t.country || t.area; where.appendChild(name);
  const tag = document.createElement("span"); tag.className = "tag"; tag.style.setProperty("--c", areaColor(t.area)); tag.textContent = t.area; where.appendChild(tag);
  if (state){ const s = document.createElement("span"); s.className = "tag state"; s.textContent = state; where.appendChild(s); }
  const meta = document.createElement("div"); meta.className = "meta num";
  meta.textContent = fmt(a) + " – " + (t.exit ? fmt(b) : "still there") + " · " + plural(days, "day");
  main.appendChild(where); main.appendChild(meta);
  if (t.area === "Schengen"){
    const left = LIMIT - usedOn(schSet, b);
    const l = document.createElement("div"); l.className = "meta num";
    l.innerHTML = 'Balance at exit: <span class="left' + (left < 0 ? ' bad' : '') + '">' + (left < 0 ? Math.abs(left) + " over the limit" : left + " left") + '</span>';
    main.appendChild(l);
  }
  const side = document.createElement("div"); side.className = "side";
  if (pendingDelete === t.id){
    const q = document.createElement("span"); q.className = "small muted"; q.textContent = "Delete?";
    const yes = document.createElement("button"); yes.className = "btn sm danger"; yes.type = "button"; yes.textContent = "Delete";
    yes.onclick = () => removeTrip(t.id);
    const no = document.createElement("button"); no.className = "btn ghost sm"; no.type = "button"; no.textContent = "Keep";
    no.onclick = () => { pendingDelete = null; renderTrips(); };
    side.append(q, yes, no);
  } else {
    const e = document.createElement("button"); e.className = "btn ghost sm"; e.type = "button"; e.textContent = "Edit"; e.onclick = () => startEdit(t.id);
    const d = document.createElement("button"); d.className = "btn ghost sm"; d.type = "button"; d.textContent = "Delete"; d.onclick = () => { pendingDelete = t.id; renderTrips(); };
    side.append(e, d);
  }
  row.append(main, side); return row;
}

function renderTrips(){
  const box = $("tripList"); box.textContent = "";
  $("tripCount").textContent = loaded ? plural(trips.length, "trip") : "";
  if (!loaded){ box.innerHTML = '<p class="empty">Loading your trips…</p>'; return; }
  if (!trips.length){ box.innerHTML = '<p class="empty">No trips yet. Add your first one above and your Schengen balance will update straight away.</p>'; return; }
  const today = todayNum(), schSet = daySet("Schengen", trips);
  const sorted = trips.slice().sort((p, q) => entryN(q) - entryN(p));
  const upcoming = sorted.filter(t => exitN(t) >= today || !t.exit), past = sorted.filter(t => !(exitN(t) >= today || !t.exit));
  const section = (title, list) => {
    if (!list.length) return;
    const g = document.createElement("p"); g.className = "group"; g.textContent = title; g.style.marginTop = box.children.length ? "14px" : "0";
    const wrap = document.createElement("div"); wrap.className = "trips";
    list.forEach(t => wrap.appendChild(tripRow(t, schSet)));
    box.append(g, wrap);
  };
  section("Current and planned", upcoming.reverse());
  section("Past", showAllPast ? past : past.slice(0, 6));
  if (past.length > 6){
    const b = document.createElement("button"); b.className = "btn sm"; b.type = "button"; b.style.marginTop = "12px";
    b.textContent = showAllPast ? "Show fewer" : "Show all " + past.length + " past trips";
    b.onclick = () => { showAllPast = !showAllPast; renderTrips(); };
    box.appendChild(b);
  }
}

function renderAreas(){
  const day = asOf();
  const box = $("ukFacts"); box.textContent = "";
  let ranked = countryDays(day - 364, day), recent = true;
  if (!ranked.length){ ranked = countryDays(-Infinity, day); recent = false; }
  const top = ranked[0];
  if (!top){ box.appendChild(h("p", {class: "small muted", style: "margin:0", text: "Log a trip to see the country where you spend the most time."})); return; }
  const ty = taxYearOf(top.n, day), set = presenceSet(top.n), tyDays = countIn(set, ty.s, ty.e);
  let longest = 0; trips.forEach(t => { if (tripCountries(t).includes(top.n)) longest = Math.max(longest, exitN(t) - entryN(t) + 1); });
  const fact = (n, label, cls) => h("div", {class: "fact"}, [h("b", {text: String(n), class: cls || ""}), h("span", {class: "small muted", text: label})]);
  box.append(
    fact(top.days, top.n + ": most days " + (recent ? "in the last 365" : "logged")),
    fact(tyDays, top.n + " days in tax year " + ty.label + ", incl. planned"),
    fact(ty.limit - tyDays, "Days left before " + ty.limit, tyDays >= ty.limit ? "st-bad" : tyDays >= ty.limit - 33 ? "st-warn" : ""),
    fact(longest, "Longest " + top.n + " visit in days"));
}

function renderAll(){ safe("range", setRange); safe("balance", renderBalance); safe("planner", () => renderPlanner(daySet("Schengen", trips))); safe("trips", renderTrips); safe("breakdown", renderAreas); safe("trip log", renderTracker); safe("preview", renderPreview); safe("review", refreshAllCards); jet.dirty = true; if (jet.ready && !$("view-jetstream").hidden) safe("globe", jetRender); }

/* ---------- form ---------- */
let editStates = null, editStatesText = "";
const statesText = list => [...new Set((list || []).map(s => s.state))].map(c => US_STATES[c] || c).join(", ");
function readForm(){
  const area = (document.querySelector('input[name="area"]:checked') || {}).value || "";
  const f = { area, country: $("country").value.trim(), entry: $("entry").value, exit: $("ongoing").checked ? "" : $("exit").value };
  if (area === "USA"){
    const txt = $("statesIn").value.trim();
    if (editStates && txt === editStatesText) f.states = editStates;
    else {
      const codes = [...new Set(txt.split(",").map(stateCode).filter(Boolean))];
      if (codes.length) f.states = codes.map(c => ({state: c, entry: f.entry, exit: f.exit}));
    }
  }
  return f;
}
function badStates(){
  if (($("statesField").hidden)) return [];
  return $("statesIn").value.split(",").map(x => x.trim()).filter(x => x && !stateCode(x));
}
function syncStatesField(){
  const area = (document.querySelector('input[name="area"]:checked') || {}).value || "";
  $("statesField").hidden = area !== "USA";
}
function renderPreview(){
  const f = readForm(), p = $("preview"); p.className = "preview";
  if (!f.area || !f.entry || (!f.exit && !$("ongoing").checked)){ p.textContent = "Pick an area and dates to see what this trip does to your balance."; return; }
  const a = toNum(f.entry), b = f.exit ? toNum(f.exit) : Math.max(todayNum(), a);
  if (b < a){ p.className = "preview bad"; p.textContent = "The exit date is before the entry date."; return; }
  const days = b - a + 1;
  if (f.area !== "Schengen"){ p.textContent = plural(days, "day") + " in " + f.area + ". This trip does not use Schengen days."; return; }
  const others = trips.filter(t => t.id !== editingId), set = daySet("Schengen", others.concat([{area:"Schengen", entry:f.entry, exit:f.exit}]));
  let last = b; for (const d of set) if (d > last) last = d;
  let firstOver = null; for (let d = a; d <= last; d++) if (usedOn(set, d) > LIMIT){ firstOver = d; break; }
  const atExit = usedOn(set, b);
  if (firstOver !== null){ p.className = "preview bad"; p.textContent = plural(days, "day") + ". This would put you over 90 days on " + fmt(firstOver) + (firstOver > b ? ", during a later logged trip." : ". The balance at exit would be " + (atExit - LIMIT) + " over."); }
  else { p.className = "preview ok"; p.textContent = plural(days, "day") + ". At exit you would have used " + atExit + " of 90, with " + (LIMIT - atExit) + " left."; }
}
function resetForm(){
  editStates = null; editStatesText = ""; $("statesIn").value = ""; syncStatesField();
  editingId = null; $("form").reset(); $("exit").disabled = false;
  $("h-form").textContent = "Add a trip"; $("save").textContent = "Add trip"; $("cancelEdit").hidden = true; $("formErr").textContent = "";
  renderPreview();
}
function startEdit(id){
  const t = trips.find(x => x.id === id); if (!t) return;
  editingId = id; $("country").value = t.country || "";
  document.querySelectorAll('input[name="area"]').forEach(r => r.checked = r.value === t.area);
  $("entry").value = t.entry; $("exit").value = t.exit || ""; $("ongoing").checked = !t.exit; $("exit").disabled = !t.exit;
  editStates = Array.isArray(t.states) && t.states.length ? t.states : null; editStatesText = statesText(editStates); $("statesIn").value = editStatesText; syncStatesField();
  $("h-form").textContent = "Edit trip"; $("save").textContent = "Save changes"; $("cancelEdit").hidden = false; $("formErr").textContent = "";
  renderPreview(); $("h-form").scrollIntoView({behavior:"smooth", block:"start"}); $("country").focus({preventScroll:true});
}
let toastTimer;
function toast(msg){ const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 2600); }

async function saveTrip(ev){
  ev.preventDefault();
  const f = readForm(), err = $("formErr"); err.textContent = "";
  const badD = badDateField($("form")); if (badD){ err.textContent = BAD_DATE_MSG; badD.focus(); return; }
  if (!f.area){ err.textContent = "Choose an area."; return; }
  if (!f.entry){ err.textContent = "Add an entry date."; return; }
  if (!f.exit && !$("ongoing").checked){ err.textContent = "Add an exit date, or tick that you are still there."; return; }
  if (f.exit && toNum(f.exit) < toNum(f.entry)){ err.textContent = "The exit date is before the entry date."; return; }
  const bad = badStates(); if (bad.length){ err.textContent = "Not a US state: " + bad.join(", ") + ". Use a state name or its two-letter code."; return; }
  const wasEdit = !!editingId; $("save").disabled = true;
  const drop = await confirmClashes(f, wasEdit ? [editingId] : [], "trip");
  if (drop === null){ $("save").disabled = false; return; }
  try {
    await removeTrips(drop);
    if (db){
      if (wasEdit) await col("trips").doc(editingId).set(f); else await col("trips").add(f);
    } else {
      if (wasEdit) trips = trips.map(t => t.id === editingId ? Object.assign({id: editingId}, f) : t);
      else trips = trips.concat([Object.assign({id: "local" + Date.now()}, f)]);
    }
    resetForm(); if (!db) renderAll(); toast(wasEdit ? "Trip updated" : "Trip added");
  } catch (e){ err.textContent = "Couldn't save this trip. Check your connection (and that you can edit this tracker), then try again."; }
  $("save").disabled = false;
}
async function removeTrip(id){
  pendingDelete = null;
  try {
    if (db) await col("trips").doc(id).delete(); else { trips = trips.filter(t => t.id !== id); renderAll(); }
    if (editingId === id) resetForm(); toast("Trip deleted");
  } catch (e){ toast("Couldn't delete this trip"); renderTrips(); }
}

/* ---------- setup ---------- */
$("areas").innerHTML = AREAS.map((a, i) => '<label style="--c:' + a.c + '"><input type="radio" name="area" id="area' + i + '" value="' + a.id + '"><span>' + a.id + '</span></label>').join("");
$("countries").innerHTML = Object.keys(PLACES).map(k => PLACES[k].map(p => '<option value="' + p + '">').join("")).join("");
$("lens").innerHTML = [[7,"1 week"],[14,"2 weeks"],[30,"30 days"],[90,"90 days"]].map(l => '<button class="btn sm" type="button" data-len="' + l[0] + '">' + l[1] + '</button>').join("");
$("lens").addEventListener("click", e => {
  const n = e.target && e.target.dataset && e.target.dataset.len; if (!n) return;
  if (!$("entry").value){ $("formErr").textContent = "Add an entry date first."; return; }
  $("ongoing").checked = false; $("exit").disabled = false; $("exit").value = toISO(toNum($("entry").value) + Number(n) - 1); $("formErr").textContent = ""; renderPreview();
});
$("country").addEventListener("input", () => {
  const v = $("country").value.trim().toLowerCase(); if (!v) return;
  for (const k of Object.keys(PLACES)) if (PLACES[k].some(p => p.toLowerCase() === v)){
    document.querySelectorAll('input[name="area"]').forEach(r => r.checked = r.value === k); syncStatesField(); renderPreview(); break; }
});
$("ongoing").addEventListener("change", () => { $("exit").disabled = $("ongoing").checked; renderPreview(); });
["entry","exit"].forEach(id => $(id).addEventListener("input", renderPreview));
$("areas").addEventListener("change", () => { syncStatesField(); renderPreview(); });
$("usStatesList").innerHTML = Object.values(US_STATES).map(n => '<option value="' + n + '">').join("");
$("form").addEventListener("submit", saveTrip);
$("cancelEdit").addEventListener("click", resetForm);
$("asof").addEventListener("input", () => { stopPlay(); renderView(); });
$("asofToday").addEventListener("click", () => { stopPlay(); $("asof").value = ""; renderView(); });
$("scrub").addEventListener("input", e => { stopPlay(); setDay(+e.target.value); });
$("prev").addEventListener("click", () => { stopPlay(); setDay(asOf() - 1); });
$("next").addEventListener("click", () => { stopPlay(); setDay(asOf() + 1); });
$("play").addEventListener("click", () => {
  if (timer){ stopPlay(); return; }
  if (asOf() >= +$("scrub").max) setDay(+$("scrub").min);
  $("play").textContent = "Pause";
  timer = setInterval(() => { if (asOf() >= +$("scrub").max) stopPlay(); else setDay(asOf() + 1); }, 80);
});
try { const b = parseInt(localStorage.getItem("border-days-buffer"), 10); if (!isNaN(b)) buffer = Math.max(0, Math.min(60, b)); } catch (e) {}
$("buffer").value = buffer;
$("buffer").addEventListener("input", e => {
  const n = parseInt(e.target.value, 10); if (isNaN(n)) return;
  buffer = Math.max(0, Math.min(60, n)); try { localStorage.setItem("border-days-buffer", String(buffer)); } catch (err) {}
  renderView();
});
$("planDate").addEventListener("input", () => renderPlanner(daySet("Schengen", trips)));
/* ---------- about-you questionnaire ---------- */
$("pfCountries").innerHTML = ALL_COUNTRIES.map(c => '<option value="' + esc(c) + '">').join("");
$("pfRegions").innerHTML = ['<option value="Schengen area">'].concat(ALL_COUNTRIES.map(c => '<option value="' + esc(c) + '">')).join("");
const pfState = {citizenships: [], taxResidency: [], avoid: []};
function chipBox(key, inputId, regions){
  const inp = $(inputId), box = inp.parentNode.querySelector(".chipset");
  const draw = () => { box.textContent = ""; pfState[key].forEach((c, i) => box.appendChild(h("span", {class: "chip"}, [document.createTextNode(c),
    h("button", {type: "button", text: "×", "aria-label": "Remove " + c, onclick: () => { pfState[key].splice(i, 1); draw(); inp.focus(); }})]))); };
  const commit = () => {
    /* a typed or pasted list ("Spain, France; Portugal") adds each entry as its own chip */
    const parts = inp.value.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean); if (!parts.length){ inp.value = ""; return true; }
    const bad = [];
    parts.forEach(v => { const c = regions && /^schengen/i.test(v) ? "Schengen area" : knownCountry(v);
      if (!c){ bad.push(v); return; } if (!pfState[key].includes(c)) pfState[key].push(c); });
    inp.value = bad.join(", "); draw();
    if (bad.length){ $("pf-err").textContent = '"' + bad.join('", "') + '" ' + (bad.length > 1 ? "aren't" : "isn't") + ' on the country list. Pick from the suggestions.'; return false; }
    $("pf-err").textContent = ""; return true;
  };
  inp.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === ","){ e.preventDefault(); commit(); }
    else if (e.key === "Backspace" && !inp.value && pfState[key].length){ pfState[key].pop(); draw(); }
  });
  inp.addEventListener("input", e => { if (e.inputType === "insertReplacementText" || !e.inputType) commit(); });
  inp.addEventListener("change", commit);
  return {draw, commit};
}
const pfBoxes = {citizenships: chipBox("citizenships", "pf-cit"), taxResidency: chipBox("taxResidency", "pf-tax"), avoid: chipBox("avoid", "pf-avoid", true)};
function openProfile(){
  const p = profile || normProfile({});
  pfState.citizenships = p.citizenships.slice(); pfState.taxResidency = p.taxResidency.slice(); pfState.avoid = p.avoid.slice();
  Object.values(pfBoxes).forEach(b => b.draw());
  ["pf-cit", "pf-tax", "pf-avoid"].forEach(id => { $(id).value = ""; });
  $("pf-res").value = p.residence; $("pf-err").textContent = "";
  const dlg = $("profileDlg");
  try { dlg.showModal(); } catch (e){ dlg.setAttribute("open", ""); }
  setTimeout(() => $("pf-cit").focus());
}
function closeProfile(){ const dlg = $("profileDlg"); try { dlg.close(); } catch (e){ dlg.removeAttribute("open"); } }
async function saveProfile(p){
  profile = p; renderProfileLine(); renderTracker(); renderAreas();
  if (db){ try { await col("profile").doc("me").set(Object.assign({}, p, {updatedAt: new Date().toISOString()})); } catch (e){ toast("Couldn't save your details"); } }
}
function maybeAskProfile(){
  if (askedProfile || !profileReady || !loaded) return;
  if (profile && (profile.done || profile.skipped)) return;
  askedProfile = true; openProfile();
}
$("profileForm").addEventListener("submit", e => {
  e.preventDefault();
  if (!Object.values(pfBoxes).every(b => b.commit())) return;
  const resRaw = $("pf-res").value.trim(), res = resRaw ? knownCountry(resRaw) : "";
  if (resRaw && !res){ $("pf-err").textContent = '"' + resRaw + '" isn\'t on the country list. Pick one of the suggestions.'; $("pf-res").focus(); return; }
  if (!pfState.citizenships.length){ $("pf-err").textContent = "Add at least one citizenship."; $("pf-cit").focus(); return; }
  saveProfile({citizenships: pfState.citizenships.slice(), residence: res, taxResidency: pfState.taxResidency.slice(), avoid: pfState.avoid.slice(), done: true, skipped: false});
  closeProfile(); toast("Saved. The summary now puts these first.");
});
$("pf-skip").addEventListener("click", () => { closeProfile(); if (!profile || !profile.done) saveProfile(Object.assign(normProfile(profile || {}), {skipped: true})); });
$("profileDlg").addEventListener("cancel", () => { if (!profile || !profile.done) saveProfile(Object.assign(normProfile(profile || {}), {skipped: true})); });
$("profileBtn").addEventListener("click", openProfile);
enhanceDates(document);
document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));
/* ---------- backup and restore ---------- */
function backupData(){
  const clean = t => { const o = {}; ["area", "country", "entry", "exit", "states"].forEach(k => { if (t[k] !== undefined) o[k] = t[k]; }); return o; };
  return {app: "travel-monitor", version: 1, exportedAt: new Date().toISOString(), trips: trips.map(t => Object.assign({id: t.id}, clean(t))), profile: profile || null};
}
$("backupDown").addEventListener("click", async () => {
  const text = JSON.stringify(backupData(), null, 1), name = "travel-monitor-backup-" + toISO(todayNum()) + ".json";
  /* inside Claude the viewer hands over the file; on a normal website a download link does */
  let dl = null; try { dl = window.claude && window.claude.use ? await window.claude.use("downloads") : null; } catch (e){ dl = null; }
  if (dl){ try { await dl.save({filename: name, data: text}); toast("Backup saved"); } catch (e){ if (!(e && /cancel|declin|denied/i.test(String(e.code || e.message)))) toast("Couldn't save the backup"); } return; }
  const blob = new Blob([text], {type: "application/json"});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast("Backup downloaded");
});
$("backupUp").addEventListener("click", () => $("backupFile").click());
$("backupFile").addEventListener("change", async () => {
  const f = $("backupFile").files[0]; $("backupFile").value = ""; if (!f) return;
  let data;
  try { if (f.size > 5 * 1024 * 1024) throw 0; data = JSON.parse(await f.text()); } catch (e){ toast("That file isn't a Travel Monitor backup"); return; }
  const list = (data && Array.isArray(data.trips) ? data.trips : []).filter(t => t && typeof t === "object" && okDay(t.entry) && (!t.exit || okDay(t.exit)) && typeof t.area === "string" && AREAS.some(a => a.id === t.area)).slice(0, 4000);
  if (!list.length){ toast("No trips found in that file"); return; }
  const have = new Set(trips.map(t => t.id)), sameId = list.filter(t => typeof t.id === "string" && have.has(t.id)).length;
  const p = data.profile && data.profile.done ? normProfile(data.profile) : null;
  const v = await askChoice("Restore " + plural(list.length, "trip") + "?",
    ["From " + f.name + (data.exportedAt ? ", saved " + fmt(toNum(String(data.exportedAt).slice(0, 10))) : "") + ".",
     sameId ? plural(sameId, "trip") + " already here will be replaced by the version in the file; your other trips stay as they are." : "Your current trips stay as they are; these are added alongside them.",
     p ? "Your About you answers will be replaced by the ones in the file." : ""].filter(Boolean),
    [["go", "Restore", "primary"], ["cancel", "Cancel", "ghost"]]);
  if (v !== "go") return;
  toast("Restoring " + plural(list.length, "trip") + "…");
  let done = 0, failed = 0;
  const one = async t => {
    const id = typeof t.id === "string" && /^[\w.:-]{1,100}$/.test(t.id) ? t.id : "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const d = {area: t.area, country: typeof t.country === "string" ? t.country.slice(0, 120) : "", entry: t.entry, exit: t.exit || ""};
    if (Array.isArray(t.states)) d.states = t.states.filter(g => g && typeof g === "object" && okDay(g.entry) && (!g.exit || okDay(g.exit)) && stateCode(g.state)).map(g => ({state: stateCode(g.state), entry: g.entry, exit: g.exit || ""}));
    try { if (db) await col("trips").doc(id).set(d); else trips = trips.filter(x => x.id !== id).concat([Object.assign({id}, d)]); done++; } catch (e){ failed++; }
  };
  for (let i = 0; i < list.length; i += 8) await Promise.all(list.slice(i, i + 8).map(one));
  if (p) await saveProfile(p);
  if (!db) renderAll();
  toast(failed ? "Restored " + done + ", " + failed + " couldn't be saved" : "Restored " + plural(done, "trip"));
});
$("logMore").addEventListener("click", () => { logShowAll = !logShowAll; renderTracker(); if (!logShowAll) $("h-log").scrollIntoView({block: "start"}); });
$("addFromTracker").addEventListener("click", () => { showView("dashboard"); resetForm(); $("h-form").scrollIntoView({behavior:"smooth", block:"start"}); $("country").focus({preventScroll:true}); });
window.addEventListener("hashchange", () => showView(location.hash.slice(1), true));
(function(){
  const drop = $("drop"), fileIn = $("fileIn");
  const open = () => { if (drop.getAttribute("aria-disabled") !== "true") fileIn.click(); };
  drop.addEventListener("click", open);
  drop.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " "){ e.preventDefault(); open(); } });
  drop.addEventListener("dragover", e => { e.preventDefault(); if (drop.getAttribute("aria-disabled") !== "true") drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); if (drop.getAttribute("aria-disabled") !== "true" && e.dataTransfer) addFiles(e.dataTransfer.files); });
  fileIn.addEventListener("change", () => { addFiles(fileIn.files); fileIn.value = ""; });
  /* one line to start; grows only when pasted text needs it; Enter reads it, Shift+Enter adds a line */
  const pi = $("pasteIn"), fit = () => { pi.style.height = "auto"; pi.style.height = Math.min(200, pi.scrollHeight + 2) + "px"; pi.style.overflowY = pi.scrollHeight > 198 ? "auto" : "hidden"; };
  pi.addEventListener("input", () => { fit(); updateExtractBtn(); });
  pi.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing){ e.preventDefault(); if (!$("extractBtn").disabled) extract(); } });
  $("extractBtn").addEventListener("click", extract);
  $("stopBtn").addEventListener("click", () => { if (extractCtl) extractCtl.abort(); });
})();
(async function(){
  let s = null;
  try { s = window.claude && window.claude.use ? await window.claude.use("sample") : null; } catch (e){ s = null; }
  if (s){ sample = s; try { sampleLimits = await s.limits(); } catch (e){ sampleLimits = null; } }
  setImportAvailable(!!s);
})();
showView(location.hash.slice(1), true);
renderAll();

function localMode(msg){ loaded = true; profileReady = true; $("banner").textContent = msg; $("banner").hidden = false; renderAll(); maybeAskProfile(); }
(async function(){
  try { db = window.claude && window.claude.use ? await window.claude.use("db") : null; } catch (e){ db = null; }
  if (!db){ localMode(window.TM_LOCAL_MSG || "Saving isn't available in this view, so trips you add here last only until you close the page."); return; }
  if (PER_PERSON){
    let u = null, id = null;
    try { u = await window.claude.use("user"); id = u ? await u.id() : null; } catch (e){ id = null; }
    if (!id){ db = null; localMode("Sign in to Claude to save your trips. Trips you add now last only until you close the page."); return; }
    dbPrefix = "data/users/" + id + "/";
    try { if (u.can && (await u.can("data.write")) === false){ $("banner").textContent = "You can try this tracker, but saving trips needs edit access. Ask the person who shared it with you."; $("banner").hidden = false; } } catch (e){}
  }
  const slow = setTimeout(() => { if (!loaded){ $("banner").textContent = "Your saved trips are taking a while to load…"; $("banner").hidden = false; } }, 10000);
  col("trips").limit(1000).onSnapshot(snap => {
    clearTimeout(slow);
    if (/taking a while/.test($("banner").textContent)) $("banner").hidden = true;
    trips = snap.docs.map(d => { try { return Object.assign({id: d.id}, d.data()); } catch (e){ return null; } })
      .filter(t => t && okDay(t.entry) && (!t.exit || okDay(t.exit)) && typeof t.area === "string" && t.area)
      .map(t => Object.assign(t, {country: typeof t.country === "string" ? t.country.slice(0, 120) : "", states: Array.isArray(t.states) ? t.states.filter(g => g && typeof g === "object" && okDay(g.entry) && (!g.exit || okDay(g.exit))) : undefined}));
    loaded = true; renderAll(); maybeAskProfile();
  }, () => { clearTimeout(slow); db = null; localMode("Your saved trips couldn't be loaded. Changes made now won't be kept."); });
  col("profile").limit(5).onSnapshot(snap => {
    const d = snap.docs.find(x => x.id === "me");
    profile = d ? normProfile(d.data()) : null; profileReady = true;
    renderProfileLine(); renderTracker(); renderAreas(); maybeAskProfile();
  }, () => { profileReady = true; maybeAskProfile(); });
  col("inbox").limit(200).onSnapshot(snap => {
    if (!db) return;
    const ids = new Set(snap.docs.map(d => d.id)); let changed = false;
    snap.docs.forEach(d => { if (!removedIds.has(d.id) && !inbox.some(x => x.id === d.id)){ inbox.push(normStored(d.id, d.data())); changed = true; } });
    const n = inbox.length; inbox = inbox.filter(x => ids.has(x.id) || creating.has(x.id));
    if (changed || inbox.length !== n) renderInbox();
  }, () => {});
})();
})();
