// Forum: spisak odeljaka (?), pododeljak opštine (?opstina=Zemun) i opšta diskusija (?odeljak=opsta).

const $ = id => document.getElementById(id);
const param = new URLSearchParams(location.search);

let odeljci = [];      // /boards
let ankete = [];       // /ankete (sve aktivne)
let mojaAnketa;        // undefined = još nije učitana, null = nema je

const partneriOdeljak = () => odeljci.find(b => b.kind === "partners");
const opstaOdeljak = () => odeljci.find(b => b.kind === "general");
const opstine = () => partneriOdeljak()?.children ?? [];

function zaglavlje({ mrvice, naslov, lead, stat = "", tab = mrvice[mrvice.length - 1][0] }) {
    $("mrvice").innerHTML = mrvice.map(([tekst, href]) =>
        href ? `<a href="${href}">${esc(tekst)}</a>` : `<span>${esc(tekst)}</span>`).join("<i>/</i>");
    $("z-naslov").innerHTML = `${esc(naslov)}<span class="red">.</span>`;
    $("z-lead").textContent = lead;
    $("z-stat").innerHTML = stat;
    document.title = `${tab} — Forum trkača Beograda`;
}

const dugmeAnkete = () => jeUlogovan() && mojaAnketa
    ? `<a href="nalog.html#anketa" class="btn btn-lout">MOJA ANKETA</a>`
    : `<a href="nalog.html${param.get("opstina") ? "?opstina=" + encodeURIComponent(param.get("opstina")) : ""}#anketa" data-nalog="registracija" class="btn btn-red">NAPRAVI ANKETU →</a>`;

// ---------- 1) spisak odeljaka ----------
async function prikaziIndeks() {
    const opsta = opstaOdeljak();
    const teme = opsta ? await api(`/boards/${opsta.id}/posts`) : [];
    const poOpstini = {};
    for (const a of ankete) (poOpstini[a.opstina] ??= []).push(a);   // ankete su već sortirane: najnovije prve

    zaglavlje({
        mrvice: [["Početna", "index.html"], ["Forum"]],
        naslov: "FORUM",
        lead: "Pitaj, posavetuj, nađi ekipu. Sve što beogradski trkači dogovaraju — na jednom mestu.",
        stat: `<span><i class="live-dot"></i><strong>${ankete.length}</strong> ${mnozina(ankete.length, ANKETA)}</span>
               <span><strong>${teme.length}</strong> ${mnozina(teme.length, TEMA)}</span>
               <span><strong>${Object.keys(poOpstini).length}</strong> / 17 OPŠTINA</span>`,
    });

    const poslednja = teme[0];
    $("z-sadrzaj").innerHTML = `
      <section class="forum-sec">
        <div class="forum-head"><span>01</span><h3>OPŠTA DISKUSIJA</h3><small>${teme.length} ${mnozina(teme.length, TEMA).toLowerCase()}</small></div>
        <a class="forum-row" href="zajednica.html?odeljak=opsta">
          <div class="forum-ime"><strong>Razgovori o trčanju</strong><p>Treninzi, oprema, ishrana, povrede, staza maratona.</p></div>
          <div class="forum-broj"><b>${teme.length}</b><small>${mnozina(teme.length, TEMA)}</small></div>
          <div class="forum-posl">${poslednja
              ? `<strong>${esc(poslednja.title)}</strong><small>${esc(poslednja.author.username)} • ${pre(poslednja.created_at)}</small>`
              : `<small>Još nema tema</small>`}</div>
        </a>
      </section>

      <section class="forum-sec">
        <div class="forum-head"><span>02</span><h3>TRAŽENJE PARTNERA</h3><small>${ankete.length} ${mnozina(ankete.length, ANKETA).toLowerCase()} • 17 opština</small>${dugmeAnkete()}</div>
        ${opstine().map(o => {
            const lista = poOpstini[o.name] || [];
            const a = lista[0];
            return `
            <a class="forum-row" href="${linkOpstine(o.name)}">
              <div class="forum-ime"><strong>${esc(o.name)}</strong></div>
              <div class="forum-broj${lista.length ? "" : " nula"}"><b>${lista.length}</b><small>${mnozina(lista.length, ANKETA)}</small></div>
              <div class="forum-posl">${a
                  ? `<strong>${esc(a.author.username)} • ${tempo(a.pace_sec_per_km)}/km</strong><small>${pre(a.updated_at)}</small>`
                  : `<small>Budi prvi u ovoj opštini</small>`}</div>
            </a>`;
        }).join("")}
      </section>

      <section class="forum-sec zakljucano">
        <div class="forum-head"><span>03</span><h3>MOJI ZAHTEVI</h3><small>🔒 VIDIŠ SAMO TI</small></div>
        <div class="forum-row">
          <div class="forum-ime"><strong>Zahtevi za trening</strong><p>Ovde stižu zahtevi trkača koji žele da treniraju sa tobom. Kad prihvatiš, oboje dobijate kontakte. Stiže uskoro.</p></div>
        </div>
      </section>`;
}

// ---------- 2) pododeljak opštine ----------
const FILTERI = {
    tempo: { "": "Bilo koji tempo", "0-299": "Brže od 5:00", "300-359": "5:00 – 5:59", "360-419": "6:00 – 6:59", "420-9999": "7:00 i sporije" },
    pol: { "": "Svi", "muški": "Muški", "ženski": "Ženski" },
    godine: { "": "Sve godine", "0-25": "Do 25", "26-35": "26 – 35", "36-45": "36 – 45", "46-200": "46+" },
    cilj: { "": "Svi ciljevi", ...CILJ },
};
const opcije = obj => Object.entries(obj).map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");
const uOpsegu = (opseg, x) => { if (!opseg) return true; const [od, ka] = opseg.split("-").map(Number); return x >= od && x <= ka; };

function prikaziOpstinu(ime) {
    const opstina = opstine().find(o => o.name.toLowerCase() === ime.toLowerCase());
    if (!opstina) return prikaziGresku(`Opština „${ime}“ ne postoji.`);
    const lista = ankete.filter(a => a.board_id === opstina.id);

    zaglavlje({
        mrvice: [["Forum", "zajednica.html"], ["Traženje partnera", "zajednica.html"], [opstina.name]],
        naslov: opstina.name.toUpperCase(),
        lead: lista.length
            ? `Trkači iz opštine ${opstina.name} koji traže partnera. Javi se nekome ko trči tvojim tempom.`
            : `U opštini ${opstina.name} još niko ne traži partnera. Napravi prvu anketu — neko sigurno čeka isto što i ti.`,
        stat: `<span><i class="live-dot"></i><strong>${lista.length}</strong> ${mnozina(lista.length, ANKETA)}</span>`,
    });

    $("z-sadrzaj").innerHTML = `
      <div class="filteri">
        <label>OPŠTINA<select id="f-opstina">${opstine().map(o => `<option${o.id === opstina.id ? " selected" : ""}>${esc(o.name)}</option>`).join("")}</select></label>
        <label>TEMPO<select id="f-tempo">${opcije(FILTERI.tempo)}</select></label>
        <label>POL<select id="f-pol">${opcije(FILTERI.pol)}</select></label>
        <label>GODINE<select id="f-godine">${opcije(FILTERI.godine)}</select></label>
        <label>CILJ<select id="f-cilj">${opcije(FILTERI.cilj)}</select></label>
        <div class="filteri-akcija">${dugmeAnkete()}</div>
      </div>
      <p class="filteri-rez" id="f-rez"></p>
      <div class="grid-3 gap" id="f-lista"></div>`;

    const crtaj = () => {
        const f = { tempo: $("f-tempo").value, pol: $("f-pol").value, godine: $("f-godine").value, cilj: $("f-cilj").value };
        const vidljive = lista.filter(a => uOpsegu(f.tempo, a.pace_sec_per_km) && uOpsegu(f.godine, a.age)
            && (!f.pol || a.gender === f.pol) && (!f.cilj || a.cilj === f.cilj));
        $("f-rez").textContent = lista.length ? `Prikazano ${vidljive.length} od ${lista.length}` : "";
        $("f-lista").innerHTML = vidljive.length
            ? vidljive.map(a => kartaAnkete(a, a.author.id === mojId()
                ? `<a href="nalog.html#anketa">TVOJA ANKETA ↗</a>`
                : `<button type="button" class="link-dugme" data-javi="${a.id}">JAVI SE ↗</button>`)).join("")
            : `<div class="card empty-box">${lista.length
                ? `<h3>NIKO NE ODGOVARA FILTERIMA</h3><p>Probaj širi raspon tempa ili godina.</p>`
                : `<h3>BUDI PRVI U OPŠTINI ${esc(opstina.name.toUpperCase())}</h3><p>Napravi anketu i neka te komšije pronađu.</p>${dugmeAnkete()}`}</div>`;
    };
    ["f-tempo", "f-pol", "f-godine", "f-cilj"].forEach(id => $(id).addEventListener("change", crtaj));
    $("f-opstina").addEventListener("change", e => location.href = linkOpstine(e.target.value));
    crtaj();

    // došao preko linka na konkretnu anketu (#anketa-12) → skroluj i istakni
    const cilj = location.hash.startsWith("#anketa-") && document.querySelector(location.hash);
    if (cilj) {
        cilj.scrollIntoView({ block: "center" });
        cilj.classList.add("istaknuta");
    }
}

// "Javi se": nije ulogovan → prijava; nema anketu → prozor sa linkom na anketu; ima → zahtev (sledeći korak)
async function javiSe(id) {
    const ovde = location.pathname.split("/").pop() + location.search + `#anketa-${id}`;
    if (!jeUlogovan()) return idiNaPrijavu(ovde);

    if (mojaAnketa === undefined) {
        try { mojaAnketa = await api("/ankete/moja"); }
        catch (err) { return err.status === 401 ? idiNaPrijavu(ovde) : alert(err.message); }
    }
    const a = ankete.find(x => x.id === id);

    if (!mojaAnketa) {
        const opstina = param.get("opstina") || a?.opstina || "";
        prozor({
            eye: "— PARTNERI ZA TRENING",
            naslov: "PRVO NAPRAVI SVOJU ANKETU",
            tekst: "Da bi počeo da tražiš partnere, potrebna ti je anketa — tako drugi vide tvoj tempo i kraj grada. Kontakte razmenjujete tek kad oboje pristanete.",
            dugmad: [
                { tekst: "NAPRAVI ANKETU →", href: `nalog.html?opstina=${encodeURIComponent(opstina)}&next=${encodeURIComponent(ovde)}#anketa` },
                { tekst: "ZATVORI", klasa: "btn-lout" },
            ],
        });
        return;
    }

    prozor({
        eye: "— ZAHTEV ZA TRENING",
        naslov: `JAVI SE: ${a ? a.author.username.toUpperCase() : "TRKAČU"}`,
        tekst: "Slanje zahteva stiže u sledećem koraku: ovde ćeš napisati kratku poruku, a kad je prihvati, oboje dobijate kontakte.",
        dugmad: [{ tekst: "U REDU", klasa: "btn-lout" }],
    });
}

document.addEventListener("click", e => {
    const b = e.target.closest("[data-javi]");
    if (b) javiSe(Number(b.dataset.javi));
});

// ---------- 3) opšta diskusija (zasad samo čitanje) ----------
async function prikaziOpstu() {
    const opsta = opstaOdeljak();
    const teme = opsta ? await api(`/boards/${opsta.id}/posts`) : [];
    zaglavlje({
        mrvice: [["Forum", "zajednica.html"], ["Opšta diskusija"]],
        naslov: "OPŠTA DISKUSIJA",
        lead: "Treninzi, oprema, ishrana, povrede, staza maratona. Pitaj zajednicu.",
        stat: `<span><strong>${teme.length}</strong> ${mnozina(teme.length, TEMA)}</span>`,
    });
    $("z-sadrzaj").innerHTML = `
      <section class="forum-sec">
        <div class="forum-head"><span>01</span><h3>TEME</h3><small>Pisanje novih tema stiže uskoro</small></div>
        ${teme.length ? teme.map(t => `
          <div class="forum-row">
            <div class="forum-ime"><strong>${esc(t.title)}</strong><p>${esc(t.body.slice(0, 160))}${t.body.length > 160 ? "…" : ""}</p></div>
            <div class="forum-posl"><strong>${esc(t.author.username)}</strong><small>${pre(t.created_at)}</small></div>
          </div>`).join("")
          : `<div class="forum-row"><div class="forum-ime"><strong>Još nema tema.</strong><p>Prva tema može biti tvoja — čim otvorimo pisanje.</p></div></div>`}
      </section>`;
}

function prikaziGresku(poruka) {
    zaglavlje({ mrvice: [["Forum", "zajednica.html"]], naslov: "UPS", lead: poruka });
    $("z-sadrzaj").innerHTML = `<div class="card empty-box"><h3>${esc(poruka)}</h3><a href="zajednica.html" class="btn btn-lout">NAZAD NA FORUM</a></div>`;
}

// ---------- pokretanje ----------
document.addEventListener("DOMContentLoaded", async () => {
    try {
        [odeljci, ankete, mojaAnketa] = await Promise.all([
            api("/boards"),
            api("/ankete"),
            jeUlogovan() ? api("/ankete/moja").catch(() => undefined) : Promise.resolve(undefined),
        ]);
        if (param.get("opstina")) prikaziOpstinu(param.get("opstina"));
        else if (param.get("odeljak") === "opsta") await prikaziOpstu();
        else await prikaziIndeks();
    } catch (err) {
        prikaziGresku(err.message);
    }
});
