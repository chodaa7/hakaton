// Početna strana: odbrojavanje + živi podaci foruma.
// Podaci se uvek traže od backend-a (FastAPI) — nikad se ne prikazuju izmišljeni brojevi.
// Dok server ne odgovori stoji "—"; ako ne odgovori, pokušava se ponovo.
// Pomoćne funkcije (api, esc, tempo, pre, mnozina, kartaAnkete…) su u api.js.

const OPSTINE = ["Barajevo", "Čukarica", "Grocka", "Lazarevac", "Mladenovac",
    "Novi Beograd", "Obrenovac", "Palilula", "Rakovica", "Savski venac",
    "Sopot", "Stari grad", "Surčin", "Voždovac", "Vračar", "Zemun", "Zvezdara"];

const $ = id => document.getElementById(id);

// ---------- učitavanje podataka ----------
async function ucitajSaServera() {
    const odeljci = await api("/boards");
    const opsta = odeljci.find(b => b.kind === "general");
    const [teme, ankete] = await Promise.all([
        opsta ? api(`/boards/${opsta.id}/posts`) : [],
        api("/ankete"),
    ]);

    const poOpstini = {};
    for (const a of ankete) poOpstini[a.opstina] = (poOpstini[a.opstina] || 0) + 1;

    return {
        brojTema: teme.length,
        teme: teme.slice(0, 3).map(t => ({ id: t.id, title: t.title, author: t.author.username, created_at: t.created_at })),
        ankete: ankete.slice(0, 3),
        poOpstini,
    };
}

// ---------- prikaz ----------
function prikazi(p) {
    const ukupno = Object.values(p.poOpstini).reduce((a, b) => a + b, 0);
    const aktivne = OPSTINE.filter(o => p.poOpstini[o] > 0).length;
    const poredak = [...OPSTINE].sort((a, b) => (p.poOpstini[b] || 0) - (p.poOpstini[a] || 0));

    // hero brojke
    $("st-ankete").textContent = ukupno;
    $("st-opstine").textContent = aktivne;
    $("st-teme").textContent = p.brojTema;

    // izbor opštine u hero kartici
    $("opstina").innerHTML = `<option value="">Izaberi opštinu</option>` + OPSTINE.map(o =>
        `<option value="${esc(o)}">${esc(o)}${p.poOpstini[o] ? ` (${p.poOpstini[o]})` : ""}</option>`).join("");

    // crvena traka — živa aktivnost
    const delovi = [
        ...p.ankete.map(a => `${a.author.username} • ${a.opstina} • traži partnera ${tempo(a.pace_sec_per_km)}/km`),
        ...p.teme.map(t => `nova tema: „${t.title}“`),
    ];
    if (!delovi.length) delovi.push("budi prvi koji će napraviti anketu", "17 opština", "jedan cilj: Trg Republike");
    const segment = `<span>${delovi.map(d => esc(d.toUpperCase())).join(" &nbsp;•&nbsp; ")} &nbsp;•&nbsp; </span>`;
    $("traka").innerHTML = segment.repeat(4);

    // kartica: opšta diskusija
    $("br-tema").textContent = p.brojTema;
    $("br-tema-lbl").textContent = mnozina(p.brojTema, TEMA);
    $("lista-tema").innerHTML = p.teme.length
        ? p.teme.map(t => `<a class="t-row" href="${t.id ? `zajednica.html?tema=${t.id}` : "zajednica.html?odeljak=opsta"}"><strong>${esc(t.title)}</strong><small>${esc(t.author)} • ${pre(t.created_at)}</small></a>`).join("")
        : `<div class="t-row"><strong>Još nema tema.</strong><small>Započni prvi razgovor na forumu.</small></div>`;
    $("akt-tema").textContent = p.teme[0] ? `Poslednja tema ${pre(p.teme[0].created_at)}` : "";

    // kartica: traženje partnera
    $("br-anketa").textContent = ukupno;
    $("br-anketa-lbl").textContent = mnozina(ukupno, ANKETA);
    const top = poredak.filter(o => p.poOpstini[o] > 0).slice(0, 3);
    $("lista-top").innerHTML = top.length
        ? top.map(o => `<a class="t-row" href="${linkOpstine(o)}"><strong>${esc(o)}</strong><small>${p.poOpstini[o]} ${mnozina(p.poOpstini[o], ANKETA).toLowerCase()}</small></a>`).join("")
        : `<div class="t-row"><strong>Još nema anketa.</strong><small>Budi prvi u svom kraju.</small></div>`;
    $("akt-anketa").textContent = p.ankete[0] ? `Poslednja anketa ${pre(p.ankete[0].updated_at)}` : "";

    // opštine — aktivne (sa anketama) prvo, ostale abecedno
    $("opstine").innerHTML =
        `<div class="d-sum"><span>AKTIVNE OPŠTINE</span><strong>${aktivne} / ${OPSTINE.length}</strong>
            <i class="d-bar"><b style="width:${Math.round(aktivne / OPSTINE.length * 100)}%"></b></i></div>` +
        poredak.map(o => {
            const n = p.poOpstini[o] || 0;
            return `<a class="d-row${n ? " aktivna" : ""}" href="${linkOpstine(o)}">
                <i class="d-dot"></i><strong>${esc(o.toUpperCase())}</strong>
                ${n ? `<small class="d-br">${n} ${mnozina(n, ANKETA).toLowerCase()}</small>` : `<small>budi prvi</small>`}
                <span class="d-str">→</span></a>`;
        }).join("");
    if (top.length) {
        $("top-ime").textContent = top[0].toUpperCase();
        $("top-br").textContent = `NAJAKTIVNIJA • ${p.poOpstini[top[0]]} ${mnozina(p.poOpstini[top[0]], ANKETA)}`;
    } else {
        $("top-ime").textContent = `${OPSTINE.length} OPŠTINA`;
        $("top-br").textContent = "ČEKAJU PRVE TRKAČE";
    }

    // najnovije ankete — "Javi se" vodi na anketu u forumu, gde se šalje zahtev
    $("lista-anketa").innerHTML = p.ankete.length
        ? p.ankete.map(a => kartaAnkete(a, `<a href="${linkOpstine(a.opstina)}#anketa-${a.id}">JAVI SE ↗</a>`)).join("")
        : `<div class="card empty-box"><h3>JOŠ NEMA ANKETA</h3><p>Napravi prvu anketu i pokreni zajednicu u svom kraju.</p><a href="nalog.html#anketa" data-nalog="registracija" class="btn btn-red">NAPRAVI ANKETU →</a></div>`;
}

// ---------- odbrojavanje ----------
function odbrojavanje() {
    // Početak manifestacije, isto kao tajmer na zvaničnom sajtu: subota 17. april 2027. u 09:00
    // po beogradskom vremenu (letnje vreme, UTC+2) — tačno za posetioce iz bilo koje vremenske zone.
    const start = new Date("2027-04-17T09:00:00+02:00");
    const tik = () => {
        const x = Math.max(0, start - new Date());
        $("d").textContent = Math.floor(x / 864e5);
        $("h").textContent = String(Math.floor(x / 36e5 % 24)).padStart(2, "0");
        $("m").textContent = String(Math.floor(x / 6e4 % 60)).padStart(2, "0");
        $("s").textContent = String(Math.floor(x / 1e3 % 60)).padStart(2, "0");
    };
    tik();
    setInterval(tik, 1000);
}

document.addEventListener("DOMContentLoaded", async () => {
    odbrojavanje();

    $("pick").addEventListener("submit", e => {
        e.preventDefault();
        const o = $("opstina").value;
        if (o) location.href = linkOpstine(o);
    });

    // Spisak opština radi i bez servera (bez brojeva), da izbor u hero kartici odmah radi.
    $("opstina").insertAdjacentHTML("beforeend", OPSTINE.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join(""));
    cekanje("UČITAVANJE PODATAKA SA FORUMA…");

    for (let pokusaj = 1; pokusaj <= 4; pokusaj++) {
        try {
            return prikazi(await ucitajSaServera());
        } catch {
            cekanje(pokusaj < 4 ? "SERVER SE BUDI — PODACI STIŽU ZA KOJI TRENUTAK…" : "PODACI TRENUTNO NISU DOSTUPNI — OSVEŽI STRANICU ZA MINUT");
            if (pokusaj < 4) await new Promise(r => setTimeout(r, 5000));
        }
    }
});

// Dok podaci ne stignu: crtice umesto brojeva i poruka u listama (bez lažnih podataka).
function cekanje(poruka) {
    const red = `<div class="t-row"><strong>${esc(poruka.charAt(0) + poruka.slice(1).toLowerCase())}</strong></div>`;
    $("traka").innerHTML = `<span>${esc(poruka)} &nbsp;•&nbsp; 17 OPŠTINA &nbsp;•&nbsp; JEDAN CILJ: TRG REPUBLIKE &nbsp;•&nbsp; </span>`.repeat(4);
    $("lista-tema").innerHTML = $("lista-top").innerHTML = red;
}
