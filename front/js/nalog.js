// Moj nalog: podaci naloga, prijava na trku (lokalno) i "Moja anketa".

if (!jeUlogovan()) idiNaPrijavu(ovaStrana());

const $ = id => document.getElementById(id);
let anketa = null;          // moja anketa sa servera (ili null)
let opstine = [];           // [{id, name}] pododeljci "Traženje partnera"

// ---------- podaci naloga ----------
function prikaziNalog(k) {
    $("n-ime").textContent = k.ime.toUpperCase();
    $("n-mail").textContent = $("d-mail").textContent = k.email;
    $("d-ime").textContent = k.ime;
    $("d-user").textContent = k.username;
}

function prikaziTrku(mail) {
    const prijava = JSON.parse(localStorage.getItem("prijavaTrka_" + mail) || "null");
    if (!prijava) return;
    $("nema-prijave").classList.add("hide");
    $("ima-prijava").classList.remove("hide");
    $("st-badge").classList.remove("hide");
    $("t-start").textContent = prijava.start;
    $("t-naziv").textContent = prijava.naziv;
    $("t-broj").textContent = prijava.broj;
    $("t-zona").textContent = prijava.zona;
    $("t-majica").textContent = prijava.majica;
}

async function obrisiNalog() {
    if (!confirm("Da li si siguran da želiš trajno da obrišeš nalog? Brišu se i tvoja anketa i objave na forumu.")) return;
    try {
        await api("/auth/ja", { metod: "DELETE" });
    } catch (e) {
        return alert(e.message);
    }
    localStorage.removeItem("prijavaTrka_" + localStorage.getItem("aktivanEmail"));
    izlogujKorisnika();
    location.href = "profil.html";
}

// ---------- moja anketa: stanja ----------
function stanje(koje) {   // "poruka" | "prikaz" | "forma"
    $("a-poruka").classList.toggle("hide", koje !== "poruka");
    $("a-prikaz").classList.toggle("hide", koje !== "prikaz");
    $("a-forma-wrap").classList.toggle("hide", koje !== "forma");
}

function prikaziPoruku(html) {
    $("a-poruka").innerHTML = html;
    $("a-status").innerHTML = "";
    stanje("poruka");
}

function prikaziAnketu() {
    if (!anketa) {
        prikaziPoruku(`
            <div class="prazna-anketa">
              <div><h3>JOŠ NEMAŠ ANKETU</h3>
              <p class="sub-dark m0">Napravi je za dva minuta: opština, tempo i kada trčiš. Bez ankete ne možeš da šalješ zahteve drugim trkačima.</p></div>
              <button type="button" class="btn btn-red" onclick="otvoriFormu()">NAPRAVI ANKETU →</button>
            </div>`);
        return;
    }
    $("a-karta").innerHTML = kartaAnkete(anketa, `<span class="pill">${anketa.aktivna ? "VIDLJIVA" : "SAKRIVENA"}</span>`);
    const tip = { telefon: "Telefon", instagram: "Instagram", telegram: "Telegram" }[anketa.kontakt_tip];
    $("a-kontakt").textContent = `${tip} · ${anketa.kontakt}`;
    $("a-izmena-vreme").textContent = pre(anketa.updated_at);
    $("a-sakrij").textContent = anketa.aktivna ? "SAKRIJ ANKETU" : "PONOVO PRIKAŽI";
    $("a-forum").href = `${linkOpstine(anketa.opstina)}#anketa-${anketa.id}`;
    $("a-forum").classList.toggle("hide", !anketa.aktivna);
    $("a-status").innerHTML = anketa.aktivna
        ? `<span class="pill pill-zelena">● AKTIVNA</span>`
        : `<span class="pill">SAKRIVENA — NE VIDI SE NA FORUMU</span>`;
    stanje("prikaz");
}

// ---------- forma ----------
const izabran = sel => [...document.querySelectorAll(sel)].filter(i => i.checked).map(i => i.value);

function izForme() {
    const min = parseInt($("af-min").value, 10);
    return {
        board_id: Number($("af-opstina").value) || null,
        age: parseInt($("af-godine").value, 10) || null,
        gender: izabran("#af-pol input")[0] || null,
        pace_sec_per_km: Number.isFinite(min) ? min * 60 + Number($("af-sek").value) : null,
        cilj: $("af-cilj").value,
        termini: izabran("#af-termini input"),
        about: $("af-opis").value.trim(),
        kontakt_tip: $("af-ktip").value,
        kontakt: $("af-kontakt").value.trim(),
        aktivna: anketa ? anketa.aktivna : true,
    };
}

function osveziPregled() {
    const p = izForme();
    const opstina = opstine.find(o => o.id === p.board_id)?.name || "Opština";
    $("af-pregled").innerHTML = kartaAnkete({
        ...p, id: "pregled", opstina,
        age: p.age ?? "—", gender: p.gender ?? "—", pace_sec_per_km: p.pace_sec_per_km ?? 0,
        author: { username: localStorage.getItem("korisnickoIme") || "ti" }, updated_at: null,
    }, `<span>JAVI SE ↗</span>`);
    $("af-brojac").textContent = $("af-opis").value.length;
}

const KONTAKT = {
    instagram: { label: "INSTAGRAM *", ph: "@tvoj.profil" },
    telegram:  { label: "TELEGRAM *",  ph: "@tvoj_nalog" },
    telefon:   { label: "BROJ TELEFONA *", ph: "+381 60 123 4567" },
};
function osveziKontaktPolje() {
    const k = KONTAKT[$("af-ktip").value];
    $("af-klabel").textContent = k.label;
    $("af-kontakt").placeholder = k.ph;
    $("af-kontakt").type = $("af-ktip").value === "telefon" ? "tel" : "text";
}

function otvoriFormu() {
    const a = anketa;
    const predlog = new URLSearchParams(location.search).get("opstina");
    $("af-naslov").textContent = a ? "IZMENI ANKETU" : "NOVA ANKETA";
    $("af-opstina").value = a ? a.board_id : (opstine.find(o => o.name === predlog)?.id ?? "");
    $("af-min").value = a ? Math.floor(a.pace_sec_per_km / 60) : "";
    $("af-sek").value = a ? a.pace_sec_per_km % 60 - (a.pace_sec_per_km % 60) % 5 : 0;
    $("af-cilj").value = a ? a.cilj : "polumaraton";
    document.querySelectorAll("#af-termini input").forEach(i => i.checked = !!a?.termini.includes(i.value));
    $("af-godine").value = a ? a.age : "";
    document.querySelectorAll("#af-pol input").forEach(i => i.checked = a?.gender === i.value);
    $("af-opis").value = a ? a.about : "";
    $("af-ktip").value = a ? a.kontakt_tip : "instagram";
    $("af-kontakt").value = a ? a.kontakt : "";
    $("af-greska").classList.add("hide");
    $("af-otkazi").classList.toggle("hide", !a && !bezbedanNext());
    osveziKontaktPolje();
    osveziPregled();
    stanje("forma");
    $("anketa").scrollIntoView({ behavior: "smooth" });
}

function greska(tekst) {
    $("af-greska").textContent = tekst;
    $("af-greska").classList.remove("hide");
}

async function sacuvaj(e) {
    e.preventDefault();
    const p = izForme();
    if (!p.board_id) return greska("Izaberi opštinu.");
    if (!p.pace_sec_per_km || p.pace_sec_per_km < 150 || p.pace_sec_per_km > 720) return greska("Tempo mora biti između 2:30 i 12:00 min/km.");
    if (!p.age || p.age < 14 || p.age > 90) return greska("Godine moraju biti između 14 i 90.");
    if (!p.gender) return greska("Izaberi pol (ili „Ne navodim“).");
    if (p.kontakt.length < 3) return greska("Upiši kontakt — dobiće ga samo partneri koje prihvatiš.");

    const btn = $("af-sacuvaj");
    btn.disabled = true;
    try {
        anketa = await api("/ankete/moja", { metod: "PUT", telo: p });
    } catch (err) {
        greska(err.message);
        return;
    } finally {
        btn.disabled = false;
    }
    const next = bezbedanNext();
    if (next) return void (location.href = next);   // npr. nazad na anketu kojoj je hteo da se javi
    prikaziAnketu();
    $("anketa").scrollIntoView({ behavior: "smooth" });
}

async function promeniVidljivost() {
    const { board_id, age, gender, pace_sec_per_km, cilj, termini, about, kontakt_tip, kontakt } = anketa;
    try {
        anketa = await api("/ankete/moja", { metod: "PUT", telo:
            { board_id, age, gender, pace_sec_per_km, cilj, termini, about, kontakt_tip, kontakt, aktivna: !anketa.aktivna } });
        prikaziAnketu();
    } catch (err) { alert(err.message); }
}

function obrisiAnketu() {
    prozor({
        eye: "— MOJA ANKETA", naslov: "OBRISATI ANKETU?",
        tekst: "Anketa nestaje sa foruma. Ako želiš samo da pauziraš traženje, bolje je sakrij.",
        dugmad: [
            { tekst: "OBRIŠI", onClick: async zatvori => {
                try { await api("/ankete/moja", { metod: "DELETE" }); anketa = null; prikaziAnketu(); }
                catch (err) { alert(err.message); }
                zatvori();
            } },
            { tekst: "SAKRIJ UMESTO TOGA", klasa: "btn-lout", onClick: async zatvori => {
                zatvori(); if (anketa.aktivna) await promeniVidljivost();
            } },
        ],
    });
}

// ---------- pokretanje ----------
document.addEventListener("DOMContentLoaded", async () => {
    if (!jeUlogovan()) return;

    // ono što već znamo lokalno, dok server ne odgovori
    prikaziNalog({ ime: localStorage.getItem("ulogovanKorisnik") || "Trkač", email: localStorage.getItem("aktivanEmail") || "",
                   username: localStorage.getItem("korisnickoIme") || "" });
    prikaziTrku(localStorage.getItem("aktivanEmail"));

    // forma: sekunde 00–55, događaji
    $("af-sek").innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i * 5}">${String(i * 5).padStart(2, "0")}</option>`).join("");
    $("af").addEventListener("input", osveziPregled);
    $("af").addEventListener("change", osveziPregled);
    $("af-ktip").addEventListener("change", osveziKontaktPolje);
    $("af").addEventListener("submit", sacuvaj);
    $("af-otkazi").addEventListener("click", () => {
        const next = bezbedanNext();
        if (!anketa && next) location.href = next; else prikaziAnketu();
    });
    $("a-izmeni").addEventListener("click", otvoriFormu);
    $("a-sakrij").addEventListener("click", promeniVidljivost);
    $("a-obrisi").addEventListener("click", obrisiAnketu);

    try {
        const [ja, moja, odeljci] = await Promise.all([api("/auth/ja"), api("/ankete/moja"), api("/boards")]);
        prikaziNalog(ja);
        anketa = moja;
        opstine = odeljci.find(b => b.kind === "partners")?.children ?? [];
        $("af-opstina").insertAdjacentHTML("beforeend",
            opstine.map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join(""));
    } catch (err) {
        if (err.status === 401) return idiNaPrijavu(ovaStrana());
        prikaziPoruku(`<p class="sub-dark m0">${esc(err.message)}</p>`);
        return;
    }

    // došao sa "Napravi anketu" (ili iz "Javi se" bez ankete) → odmah forma
    const hoceFormu = location.hash === "#anketa" && (!anketa || bezbedanNext());
    if (hoceFormu) otvoriFormu(); else prikaziAnketu();
    if (location.hash === "#anketa") $("anketa").scrollIntoView();
});
