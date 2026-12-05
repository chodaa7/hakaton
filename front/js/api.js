// Zajednički kod za sve stranice: veza sa backend-om, sesija, meni, pomoćne funkcije, kartica ankete, prozor.

const API_URL = "http://localhost:8000";

// ---------- sesija ----------
// localStorage: token, korisnikId, korisnickoIme, ulogovanKorisnik (ime i prezime), aktivanEmail
const jeUlogovan = () => !!localStorage.getItem("token");
const mojId = () => Number(localStorage.getItem("korisnikId")) || null;

// Stara verzija sajta je čuvala nalog bez tokena — takav "nalog" više ne važi.
if (!localStorage.getItem("token") && localStorage.getItem("ulogovanKorisnik")) {
    localStorage.removeItem("ulogovanKorisnik");
    localStorage.removeItem("aktivanEmail");
}

function ulogujKorisnika(korisnik, token) {
    localStorage.setItem("token", token);
    localStorage.setItem("korisnikId", korisnik.id);
    localStorage.setItem("korisnickoIme", korisnik.username);
    localStorage.setItem("ulogovanKorisnik", korisnik.ime);
    localStorage.setItem("aktivanEmail", korisnik.email);
    osveziProfilKrug();
}

function izlogujKorisnika() {
    ["token", "korisnikId", "korisnickoIme", "ulogovanKorisnik", "aktivanEmail"]
        .forEach(k => localStorage.removeItem(k));
    osveziProfilKrug();
}

async function odjaviSe() {
    try { await api("/auth/odjava", { metod: "POST" }); } catch { /* svejedno odjavi lokalno */ }
    izlogujKorisnika();
    location.href = "profil.html";
}

// ---------- poziv backend-a ----------
class ApiGreska extends Error {
    constructor(poruka, status) { super(poruka); this.status = status; }
}

function porukaGreske(podaci, status) {
    const d = podaci?.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d) && d.length) {                         // 422: greška u podacima
        const g = d[0];
        const polje = g.loc?.[g.loc.length - 1];
        const msg = String(g.msg || "").replace(/^Value error, /, "");
        return g.type === "value_error" ? msg : `Proveri polje „${polje}“: ${msg}`;
    }
    return `Greška na serveru (${status})`;
}

async function api(putanja, { metod = "GET", telo } = {}) {
    const headers = {};
    if (telo !== undefined) headers["Content-Type"] = "application/json";
    const token = localStorage.getItem("token");
    if (token) headers.Authorization = "Bearer " + token;

    let r;
    try {
        r = await fetch(API_URL + putanja, {
            method: metod, headers,
            body: telo !== undefined ? JSON.stringify(telo) : undefined,
            signal: AbortSignal.timeout(8000),
        });
    } catch {
        throw new ApiGreska("Server nije dostupan. Da li je backend pokrenut?", 0);
    }
    const podaci = await r.json().catch(() => null);
    if (!r.ok) {
        if (r.status === 401 && token) izlogujKorisnika();     // token više ne važi
        throw new ApiGreska(porukaGreske(podaci, r.status), r.status);
    }
    return podaci;
}

// ---------- pomoćne funkcije ----------
const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// 1 anketa, 2–4 ankete, 5+ anketa (11–14 uvek "anketa")
function mnozina(n, [jedan, dva, pet]) {
    const d = n % 10, s = n % 100;
    if (d === 1 && s !== 11) return jedan;
    if (d >= 2 && d <= 4 && (s < 12 || s > 14)) return dva;
    return pet;
}
const ANKETA = ["ANKETA", "ANKETE", "ANKETA"];
const TEMA = ["TEMA", "TEME", "TEMA"];

function pre(datum) {
    const min = Math.max(0, Math.round((Date.now() - new Date(datum)) / 6e4));
    if (min < 1) return "upravo";
    if (min < 60) return `pre ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `pre ${h} h`;
    const d = Math.round(h / 24);
    return `pre ${d} ${d === 1 ? "dan" : "dana"}`;
}

const tempo = sek => `${Math.floor(sek / 60)}:${String(sek % 60).padStart(2, "0")}`;
const linkOpstine = ime => `zajednica.html?opstina=${encodeURIComponent(ime)}`;
const ovaStrana = () => location.pathname.split("/").pop() + location.search + location.hash;

const napraviInicijale = ime => {
    const d = ime.trim().split(/\s+/);
    return d.length >= 2 ? (d[0][0] + d[1][0]).toUpperCase() : d[0][0].toUpperCase();
};
const inicijaliKorisnika = username => napraviInicijale(username.replace(/[._-]+/g, " ").trim() || username);

// ?next=stranica.html… — prihvata samo lokalne stranice (da link ne može da vodi na tuđi sajt)
function bezbedanNext() {
    const n = new URLSearchParams(location.search).get("next") || "";
    return /^[\w-]+\.html([?#]\S*)?$/.test(n) ? n : null;
}

// ---------- kartica ankete (početna, forum, moj nalog) ----------
const CILJ = { "10K": "10K", polumaraton: "Polumaraton", maraton: "Maraton", rekreativno: "Rekreativno" };
const TERMIN = { jutro: "Jutro", popodne: "Popodne", "veče": "Veče", vikend: "Vikend" };

function kartaAnkete(a, akcija = "") {
    const termini = (a.termini || []).map(t => TERMIN[t] || t).join(" • ");
    return `
        <article class="card a-card" id="anketa-${a.id}">
          <div>
            <div class="a-head">
              <span class="av">${esc(inicijaliKorisnika(a.author.username))}</span>
              <div><strong>${esc(a.author.username)}</strong><small>${a.updated_at ? pre(a.updated_at) : "pregled"}</small></div>
              <span class="pill pill-red">${esc(a.opstina.toUpperCase())}</span>
            </div>
            <div class="num"><strong>${tempo(a.pace_sec_per_km)}</strong><span>/KM</span></div>
            <div class="a-meta">${esc(a.age)} god • ${esc(a.gender)} • ${esc(CILJ[a.cilj] || a.cilj)}</div>
            <p>${a.about ? esc(a.about) : "<em>Bez opisa.</em>"}</p>
          </div>
          <div class="card-ft flex"><span>${esc(termini) || "Termin po dogovoru"}</span>${akcija}</div>
        </article>`;
}

// ---------- prozor (modal) ----------
// dugmad: [{ tekst, href?, klasa?, onClick? }]; vraća funkciju za zatvaranje
function prozor({ eye = "", naslov, tekst, dugmad = [] }) {
    const bg = document.createElement("div");
    bg.className = "modal-bg";
    bg.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-naslov">
          <button type="button" class="modal-x" aria-label="Zatvori">×</button>
          ${eye ? `<span class="eye">${esc(eye)}</span>` : ""}
          <h3 id="modal-naslov">${esc(naslov)}</h3>
          <p>${esc(tekst)}</p>
          <div class="btns"></div>
        </div>`;
    const zatvori = () => { bg.remove(); document.removeEventListener("keydown", naEsc); };
    const naEsc = e => { if (e.key === "Escape") zatvori(); };
    for (const d of dugmad) {
        const el = document.createElement(d.href ? "a" : "button");
        el.className = "btn " + (d.klasa || "btn-red");
        el.textContent = d.tekst;
        if (d.href) el.href = d.href; else el.type = "button";
        el.addEventListener("click", () => (d.onClick ? d.onClick(zatvori) : !d.href && zatvori()));
        bg.querySelector(".btns").appendChild(el);
    }
    bg.addEventListener("click", e => { if (e.target === bg || e.target.closest(".modal-x")) zatvori(); });
    document.addEventListener("keydown", naEsc);
    document.body.appendChild(bg);
    bg.querySelector(".btns > *")?.focus();
    return zatvori;
}

// ---------- navigacija: profil krug, meni, tema ----------
function osveziProfilKrug() {
    const krug = document.querySelector(".profil");
    if (!krug) return;
    const ime = jeUlogovan() && localStorage.getItem("ulogovanKorisnik");
    krug.textContent = ime ? napraviInicijale(ime) : "?";
    krug.classList.toggle("ulogovan", !!ime);
}

function primeniTemu() {
    const svetla = localStorage.getItem("tema") === "light";
    document.body.classList.toggle("light", svetla);
    const btn = document.getElementById("temaTekstBtn");
    if (btn) btn.textContent = svetla ? "Dark mode" : "White mode";
}

function promeniTemu() {
    localStorage.setItem("tema", localStorage.getItem("tema") === "light" ? "dark" : "light");
    primeniTemu();
}

function napraviUserMeni() {
    const krug = document.querySelector(".profil");
    if (!krug) return;

    const wrap = document.createElement("div");
    wrap.className = "user-wrap";
    krug.parentNode.insertBefore(wrap, krug);
    wrap.appendChild(krug);

    const meni = document.createElement("div");
    meni.className = "user-meni";
    meni.innerHTML = jeUlogovan()
        ? `<a href="nalog.html">Moj nalog</a>
           <a href="nalog.html#anketa">Moja anketa</a>
           <button type="button" id="temaTekstBtn" onclick="promeniTemu()"></button>
           <button type="button" onclick="odjaviSe()">Odjavi se</button>`
        : `<a href="profil.html">Prijava</a>
           <a href="profil.html#registracija">Registracija</a>
           <button type="button" id="temaTekstBtn" onclick="promeniTemu()"></button>`;
    wrap.appendChild(meni);

    krug.addEventListener("click", e => { e.preventDefault(); meni.classList.toggle("otvoren"); });
    document.addEventListener("click", e => { if (!wrap.contains(e.target)) meni.classList.remove("otvoren"); });
}

// Šalje neulogovanog korisnika na stranicu za prijavu; posle prijave vraća ga na `nazad`.
function idiNaPrijavu(nazad, registracija = false) {
    const next = nazad ? "?next=" + encodeURIComponent(nazad) : "";
    location.href = "profil.html" + next + (registracija ? "#registracija" : "");
}

// Linkovi sa atributom data-nalog traže nalog: data-nalog="registracija" otvara SIGN UP, ostalo LOG IN.
// Delegiran klik, da radi i za kartice koje se crtaju iz JS-a.
document.addEventListener("click", e => {
    const link = e.target.closest("a[data-nalog]");
    if (!link || jeUlogovan()) return;
    e.preventDefault();
    idiNaPrijavu(link.getAttribute("href"), link.dataset.nalog === "registracija");
});

document.addEventListener("DOMContentLoaded", () => {
    napraviUserMeni();
    osveziProfilKrug();
    primeniTemu();
});
