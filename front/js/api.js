// Zajednički kod za sve stranice: veza sa backend-om, sesija, meni, pomoćne funkcije, kartica ankete, prozor.

// Lokalno (localhost, 127.0.0.1 ili otvoren fajl) koristi lokalni backend, na domenu produkcijski.
const LOKALNO = ["localhost", "127.0.0.1", ""].includes(location.hostname);
const API_URL = LOKALNO ? "http://localhost:8000" : "https://api.bgmaratonforum.online";

// ---------- sesija ----------
// localStorage: token, korisnikId, korisnickoIme, ulogovanKorisnik (ime i prezime), aktivanEmail, uloga
const jeUlogovan = () => !!localStorage.getItem("token");
const mojId = () => Number(localStorage.getItem("korisnikId")) || null;
// Samo za prikaz dugmadi — server ionako proverava ulogu na svakoj ruti moderacije.
const mojaUloga = () => (jeUlogovan() && localStorage.getItem("uloga")) || "korisnik";
const jeModerator = () => ["moderator", "admin"].includes(mojaUloga());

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
    localStorage.setItem("uloga", korisnik.uloga || "korisnik");
    osveziProfilKrug();
}

function izlogujKorisnika() {
    ["token", "korisnikId", "korisnickoIme", "ulogovanKorisnik", "aktivanEmail", "uloga"]
        .forEach(k => localStorage.removeItem(k));
    osveziProfilKrug();
}

async function odjaviSe() {
    try { await api("/auth/odjava", { metod: "POST" }); } catch { /* svejedno odjavi lokalno */ }
    izlogujKorisnika();
    location.href = "profil.html";
}

// ---------- poziv backend-a ----------
// Mala traka na dnu ekrana dok server odgovara sporo (budi se).
let zahteviNaCekanju = 0;
function porukaServerSeBudi(prikazi) {
    zahteviNaCekanju = Math.max(0, zahteviNaCekanju + (prikazi ? 1 : -1));
    let el = document.getElementById("server-budi");
    if (!el && zahteviNaCekanju) {
        el = document.createElement("div");
        el.id = "server-budi";
        el.innerHTML = "<i></i>Server se budi, sačekaj do minut…";
        document.body.appendChild(el);
    }
    el?.classList.toggle("vidljivo", zahteviNaCekanju > 0);
}

class ApiGreska extends Error {
    constructor(poruka, status, kod = null) { super(poruka); this.status = status; this.kod = kod; }
}

function porukaGreske(podaci, status) {
    const d = podaci?.detail;
    if (typeof d === "string") return d;
    if (d?.poruka) return d.poruka;                            // {kod, poruka}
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

    // Besplatni Render server "spava" posle 15 min bez posetilaca i budi se do ~50 s.
    // Zato se čeka do 75 s (ranije 8 s: zahtev je pucao, a server ga je posle ipak obradio,
    // pa je npr. kod za registraciju stizao dva puta). Posle 4 s prikaže se poruka.
    let r;
    let prikazano = false;
    const budi = setTimeout(() => { prikazano = true; porukaServerSeBudi(true); }, 4000);
    try {
        r = await fetch(API_URL + putanja, {
            method: metod, headers,
            body: telo !== undefined ? JSON.stringify(telo) : undefined,
            signal: AbortSignal.timeout(75000),
        });
    } catch {
        throw new ApiGreska("Server nije dostupan. Proveri internet vezu i pokušaj ponovo za minut.", 0);
    } finally {
        clearTimeout(budi);
        if (prikazano) porukaServerSeBudi(false);
    }
    const podaci = await r.json().catch(() => null);
    if (!r.ok) {
        if (r.status === 401 && token) izlogujKorisnika();     // token više ne važi
        throw new ApiGreska(porukaGreske(podaci, r.status), r.status, podaci?.detail?.kod ?? null);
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
const telo = tekst => esc(tekst).replace(/\n/g, "<br>");   // korisnički tekst sa novim redovima

// Kontakt partnera → link koji ga otvara (Instagram, Telegram, poziv)
const KONTAKT_TIP = { telefon: "Telefon", instagram: "Instagram", telegram: "Telegram" };
function kontaktLink(k) {
    const ime = k.vrednost.replace(/^@/, "");
    return k.tip === "instagram" ? `https://instagram.com/${encodeURIComponent(ime)}`
         : k.tip === "telegram" ? `https://t.me/${encodeURIComponent(ime)}`
         : `tel:${k.vrednost.replace(/[^+0-9]/g, "")}`;
}
// Lepe adrese na serveru (/forum…, vidi .htaccess) → pravi .html fajl, da ?next= i linkovi rade svuda.
const STRANE = { "": "index.html", pocetna: "index.html", forum: "zajednica.html",
    prijava: "profil.html", nalog: "nalog.html", admin: "admin.html", pravila: "pravila.html" };
const trenutniFajl = () => {
    const deo = location.pathname.replace(/\/+$/, "").split("/").pop();
    return deo.endsWith(".html") ? deo : (STRANE[deo] || "index.html");
};
const ovaStrana = () => trenutniFajl() + location.search + location.hash;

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
              <div><strong>${esc(a.author.username)}</strong>${znackaUloge(a.author)}<small>${a.updated_at ? pre(a.updated_at) : "pregled"}</small></div>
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
// dugmad: [{ tekst, href?, klasa?, onClick(zatvori, prozorEl)? }]; sadrzaj: dodatni HTML (npr. polje za poruku)
// vraća funkciju za zatvaranje
function prozor({ eye = "", naslov, tekst, sadrzaj = "", dugmad = [] }) {
    const bg = document.createElement("div");
    bg.className = "modal-bg";
    bg.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-naslov">
          <button type="button" class="modal-x" aria-label="Zatvori">×</button>
          ${eye ? `<span class="eye">${esc(eye)}</span>` : ""}
          <h3 id="modal-naslov">${esc(naslov)}</h3>
          <p>${esc(tekst)}</p>
          ${sadrzaj}
          <div class="btns"></div>
        </div>`;
    const zatvori = () => { bg.remove(); document.removeEventListener("keydown", naEsc); };
    const naEsc = e => { if (e.key === "Escape") zatvori(); };
    for (const d of dugmad) {
        const el = document.createElement(d.href ? "a" : "button");
        el.className = "btn " + (d.klasa || "btn-red");
        el.textContent = d.tekst;
        if (d.href) el.href = d.href; else el.type = "button";
        el.addEventListener("click", () => (d.onClick ? d.onClick(zatvori, bg) : !d.href && zatvori()));
        bg.querySelector(".btns").appendChild(el);
    }
    bg.addEventListener("click", e => { if (e.target === bg || e.target.closest(".modal-x")) zatvori(); });
    document.addEventListener("keydown", naEsc);
    document.body.appendChild(bg);
    (bg.querySelector(".modal textarea, .modal input") || bg.querySelector(".btns > *"))?.focus();
    return zatvori;
}

// ---------- navigacija: profil krug, meni ----------
function osveziProfilKrug() {
    const krug = document.querySelector(".profil");
    if (!krug) return;
    const ime = jeUlogovan() && localStorage.getItem("ulogovanKorisnik");
    krug.textContent = ime ? napraviInicijale(ime) : "?";
    krug.classList.toggle("ulogovan", !!ime);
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
           <a href="zajednica.html?odeljak=zahtevi">Moji zahtevi <b class="meni-br" id="meni-br"></b></a>
           <a href="admin.html" id="meni-admin" class="meni-admin"${jeModerator() ? "" : " hidden"}>Administracija</a>
           <button type="button" class="meni-odjava">Odjavi se</button>`
        : `<a href="profil.html">Prijava</a>
           <a href="profil.html#registracija">Registracija</a>`;
    wrap.appendChild(meni);
    meni.querySelector(".meni-odjava")?.addEventListener("click", odjaviSe);

    krug.addEventListener("click", e => {
        e.preventDefault();
        document.querySelector(".navbar")?.classList.remove("mob-otvoren");
        meni.classList.toggle("otvoren");
    });
    document.addEventListener("click", e => { if (!wrap.contains(e.target)) meni.classList.remove("otvoren"); });
}

// Telefon: hamburger dugme i padajući panel sa linkovima iz navigacije (pravi se iz postojećeg menija).
function napraviMobilniMeni() {
    const nav = document.querySelector(".navbar");
    const linkovi = nav?.querySelector(".nav-links");
    if (!linkovi) return;

    const dugme = document.createElement("button");
    dugme.type = "button";
    dugme.className = "burger";
    dugme.setAttribute("aria-label", "Meni");
    dugme.setAttribute("aria-expanded", "false");
    dugme.innerHTML = "<span></span><span></span><span></span>";
    linkovi.appendChild(dugme);

    const panel = document.createElement("div");
    panel.className = "mob-meni";
    panel.innerHTML = `<div class="w">${[...linkovi.querySelectorAll(":scope > a:not(.profil)")].map(a =>
        `<a href="${a.getAttribute("href")}" class="${a.classList.contains("btn") ? "btn btn-red mob-cta" : "mob-link"}${a.classList.contains("active") ? " active" : ""}">${esc(a.textContent.trim())}${a.classList.contains("btn") ? " →" : ""}</a>`
    ).join("")}</div>`;
    nav.appendChild(panel);

    const postavi = otvoren => {
        nav.classList.toggle("mob-otvoren", otvoren);
        dugme.setAttribute("aria-expanded", String(otvoren));
    };
    dugme.addEventListener("click", e => {
        e.stopPropagation();
        document.querySelector(".user-meni")?.classList.remove("otvoren");
        postavi(!nav.classList.contains("mob-otvoren"));
    });
    panel.addEventListener("click", e => { if (e.target.closest("a")) postavi(false); });
    document.addEventListener("click", e => { if (!nav.contains(e.target)) postavi(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") postavi(false); });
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

// Crveni brojač novih zahteva na krugu profila (i u meniju)
async function osveziBrojacZahteva() {
    if (!jeUlogovan()) return;
    let n = 0;
    try { n = (await api("/zahtevi/broj")).primljeni; } catch { return; }
    const wrap = document.querySelector(".user-wrap");
    wrap?.querySelector(".nav-br")?.remove();
    if (n > 0 && wrap) {
        wrap.insertAdjacentHTML("beforeend", `<a href="zajednica.html?odeljak=zahtevi" class="nav-br" title="Novi zahtevi za trening">${n}</a>`);
    }
    const mb = document.getElementById("meni-br");
    if (mb) mb.textContent = n > 0 ? n : "";
}

// ---------- kolačići (cookies) ----------
// Sajt koristi samo neophodne kolačiće i localStorage — nema reklama ni praćenja.
// Izbor korisnika čuva se u kolačiću "kolacici" godinu dana.
function postaviKolacic(ime, vrednost, dana = 365) {
    const bezbedno = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ime}=${encodeURIComponent(vrednost)}; max-age=${dana * 86400}; path=/; SameSite=Lax${bezbedno}`;
}

function procitajKolacic(ime) {
    const par = document.cookie.split("; ").find(c => c.startsWith(ime + "="));
    return par ? decodeURIComponent(par.slice(ime.length + 1)) : null;
}

function banerKolacica(otvoriDetalje = false) {
    document.getElementById("kolacici")?.remove();
    const el = document.createElement("div");
    el.id = "kolacici";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Obaveštenje o kolačićima");
    el.innerHTML = `
        <div class="kol-tekst">
            <strong>🍪 KOLAČIĆI</strong>
            <p>Koristimo samo neophodne kolačiće i lokalno skladište browsera — da ostaneš prijavljen i da zapamtimo tvoj izbor. Nema reklama ni praćenja.</p>
            <ul class="kol-detalji" ${otvoriDetalje ? "" : "hidden"}>
                <li><b>kolacici</b> (kolačić, 1 godina) — pamti da si video ovo obaveštenje</li>
                <li><b>token</b> (localStorage) — tvoja prijava na nalog, briše se kad se odjaviš</li>
                <li><b>podaci naloga</b> (localStorage) — ime i email za prikaz u meniju</li>
            </ul>
        </div>
        <div class="kol-dugmad">
            <button type="button" class="btn btn-rout" data-k="detalji">${otvoriDetalje ? "SAKRIJ" : "DETALJI"}</button>
            <button type="button" class="btn btn-red" data-k="ok">PRIHVATAM</button>
        </div>`;
    el.addEventListener("click", e => {
        const k = e.target.dataset?.k;
        if (k === "detalji") {
            const lista = el.querySelector(".kol-detalji");
            lista.hidden = !lista.hidden;
            e.target.textContent = lista.hidden ? "DETALJI" : "SAKRIJ";
        } else if (k === "ok") {
            postaviKolacic("kolacici", "prihvaceno");
            el.classList.remove("vidljivo");
            setTimeout(() => el.remove(), 300);
        }
    });
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("vidljivo"));
}

// Link "Kolačići" u podnožju svake stranice — ponovo otvara obaveštenje.
function linkKolacicaUFuteru() {
    const futer = document.querySelector("footer");
    if (!futer || futer.querySelector(".kol-link")) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "kol-link";
    b.textContent = "KOLAČIĆI";
    b.addEventListener("click", () => banerKolacica(true));
    const mesto = futer.querySelector(".ft-bot > span:last-child") || futer;
    mesto.insertAdjacentHTML("beforeend", `<a href="pravila.html" class="kol-link">PRAVILA FORUMA</a>`);
    mesto.appendChild(b);
}

// ---------- moderacija: značke, prijava sadržaja, ban ----------
const ULOGA_ZNACKA = { admin: "ADMIN", moderator: "MOD" };
const znackaUloge = u => ULOGA_ZNACKA[u?.uloga] ? `<span class="pill pill-uloga">${ULOGA_ZNACKA[u.uloga]}</span>` : "";

// Uloga se osveži sa servera pri svakom otvaranju stranice (admin je možda nekoga postavio za moderatora).
async function osveziUlogu() {
    if (!jeUlogovan()) return;
    try {
        const ja = await api("/auth/ja");
        localStorage.setItem("uloga", ja.uloga || "korisnik");
        document.getElementById("meni-admin")?.toggleAttribute("hidden", !jeModerator());
    } catch { /* bez veze sa serverom — ostaje stara vrednost */ }
}

const RAZLOZI_PRIJAVE = ["Uvredljiv ili pretnja", "Spam ili reklama", "Lažni podaci", "Neprikladan sadržaj", "Drugo"];
const TIP_PRIJAVE = { tema: "temu", komentar: "komentar", anketa: "anketu" };

// Korisnik prijavljuje tuđu temu / komentar / anketu adminima.
function prijaviSadrzaj(tip, id) {
    if (!jeUlogovan()) return idiNaPrijavu(ovaStrana());
    prozor({
        eye: "— PRIJAVA ADMINIMA",
        naslov: `PRIJAVI ${TIP_PRIJAVE[tip].toUpperCase()}`,
        tekst: "Admini će pogledati prijavu i ukloniti sadržaj ako krši pravila foruma. Autor ne vidi ko ga je prijavio.",
        sadrzaj: `
          <select id="pr-razlog" class="modal-polje">${RAZLOZI_PRIJAVE.map(r => `<option>${r}</option>`).join("")}</select>
          <textarea id="pr-opis" class="modal-polje" rows="3" maxlength="400" placeholder="Dodatno objašnjenje (nije obavezno)"></textarea>
          <p class="pravila-napomena">Pogledaj <a href="pravila.html" target="_blank">pravila foruma ↗</a></p>
          <p class="form-greska hide" id="pr-greska"></p>`,
        dugmad: [
            { tekst: "POŠALJI PRIJAVU", onClick: async (zatvori, el) => {
                const opis = el.querySelector("#pr-opis").value.trim();
                const razlog = el.querySelector("#pr-razlog").value + (opis ? ": " + opis : "");
                try {
                    await api("/prijave", { metod: "POST", telo: { tip, objekat_id: id, razlog } });
                    zatvori();
                    prozor({ eye: "— HVALA", naslov: "PRIJAVA JE POSLATA", tekst: "Admini će je pogledati što pre.", dugmad: [{ tekst: "ZATVORI", klasa: "btn-lout" }] });
                } catch (err) {
                    const g = el.querySelector("#pr-greska"); g.textContent = err.message; g.classList.remove("hide");
                }
            } },
            { tekst: "ODUSTANI", klasa: "btn-lout" },
        ],
    });
}

// Moderator: zabrana korisnika. posle() se zove kad ban uspe (npr. da se osveži stranica).
function banujKorisnika(korisnik, posle = () => location.reload()) {
    prozor({
        eye: "— MODERACIJA",
        naslov: `BANUJ: ${korisnik.username.toUpperCase()}`,
        tekst: "Korisnik se odmah odjavljuje i ne može da se prijavi dok zabrana traje. Njegova anketa se ne prikazuje.",
        sadrzaj: `
          <select id="ban-dana" class="modal-polje">
            <option value="1">1 dan</option><option value="7" selected>7 dana</option>
            <option value="30">30 dana</option><option value="">Trajno</option>
          </select>
          <textarea id="ban-razlog" class="modal-polje" rows="3" maxlength="300" placeholder="Razlog (vidi ga korisnik kad pokuša da se prijavi)"></textarea>
          <p class="form-greska hide" id="ban-greska"></p>`,
        dugmad: [
            { tekst: "BANUJ", onClick: async (zatvori, el) => {
                const dana = el.querySelector("#ban-dana").value;
                const razlog = el.querySelector("#ban-razlog").value.trim();
                const g = el.querySelector("#ban-greska");
                if (razlog.length < 3) { g.textContent = "Upiši razlog zabrane."; return g.classList.remove("hide"); }
                try {
                    await api(`/admin/korisnici/${korisnik.id}/ban`, { metod: "POST", telo: { dana: dana ? Number(dana) : null, razlog } });
                    zatvori(); posle();
                } catch (err) { g.textContent = err.message; g.classList.remove("hide"); }
            } },
            { tekst: "ODUSTANI", klasa: "btn-lout" },
        ],
    });
}

// Probudi server čim se otvori bilo koja stranica, da bude spreman dok korisnik popunjava formu.
fetch(API_URL + "/boards", { signal: AbortSignal.timeout(75000) }).catch(() => {});

document.addEventListener("DOMContentLoaded", () => {
    napraviUserMeni();
    napraviMobilniMeni();
    osveziProfilKrug();
    localStorage.removeItem("tema"); // stara opcija svetle teme je uklonjena
    // prijava na trku je sada na zvaničnom sajtu — obriši stare lokalne zapise
    Object.keys(localStorage).filter(k => k.startsWith("prijavaTrka_")).forEach(k => localStorage.removeItem(k));
    osveziBrojacZahteva();
    osveziUlogu();
    linkKolacicaUFuteru();
    if (procitajKolacic("kolacici") !== "prihvaceno") banerKolacica();
});
