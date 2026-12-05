// Forum. Prikazi (po parametru u adresi):
//   zajednica.html                   – spisak odeljaka
//   zajednica.html?opstina=Zemun     – ankete jedne opštine, "Javi se"
//   zajednica.html?odeljak=opsta     – opšta diskusija: teme + nova tema
//   zajednica.html?tema=12           – jedna tema sa komentarima
//   zajednica.html?odeljak=zahtevi   – moji zahtevi (primljeni / poslati / partneri)

const $ = id => document.getElementById(id);
const param = new URLSearchParams(location.search);

let odeljci = [];      // /boards
let ankete = [];       // /ankete (sve aktivne)
let mojaAnketa;        // undefined = nije učitana, null = nema je
let zahtevi = null;    // /zahtevi kad je korisnik ulogovan

const partneriOdeljak = () => odeljci.find(b => b.kind === "partners");
const opstaOdeljak = () => odeljci.find(b => b.kind === "general");
const opstine = () => partneriOdeljak()?.children ?? [];

function zaglavlje({ mrvice, naslov, lead, stat = "", tab = mrvice[mrvice.length - 1][0], mali = false }) {
    $("mrvice").innerHTML = mrvice.map(([tekst, href]) =>
        href ? `<a href="${href}">${esc(tekst)}</a>` : `<span>${esc(tekst)}</span>`).join("<i>/</i>");
    $("z-naslov").innerHTML = `${esc(naslov)}<span class="red">.</span>`;
    $("z-naslov").classList.toggle("naslov-mali", mali);
    $("z-lead").textContent = lead;
    $("z-stat").innerHTML = stat;
    document.title = `${tab} — Forum trkača Beograda`;
}

const dugmeAnkete = () => jeUlogovan() && mojaAnketa
    ? `<a href="nalog.html#anketa" class="btn btn-lout">MOJA ANKETA</a>`
    : `<a href="nalog.html${param.get("opstina") ? "?opstina=" + encodeURIComponent(param.get("opstina")) : ""}#anketa" data-nalog="registracija" class="btn btn-red">NAPRAVI ANKETU →</a>`;

// Moderator sme da banuje običnog korisnika; moderatora samo admin; admina niko (admini su na serveru).
const mozeBan = u => jeModerator() && u.id !== mojId() && u.uloga !== "admin"
    && (u.uloga !== "moderator" || mojaUloga() === "admin");
const dugmeBan = u => mozeBan(u) ? `<button type="button" class="link-dugme crveno" data-banuj="${u.id}" data-ime="${esc(u.username)}">BANUJ</button>` : "";
const dugmePrijavi = (tip, id, autor) => jeUlogovan() && autor.id !== mojId()
    ? `<button type="button" class="link-dugme sivo" data-prijavi="${tip}" data-id="${id}" title="Prijavi adminima">⚑ PRIJAVI</button>` : "";

const avatar = username => `<span class="av">${esc(inicijaliKorisnika(username))}</span>`;
const skrati = (tekst, n) => tekst.length > n ? tekst.slice(0, n).trimEnd() + "…" : tekst;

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
    const novi = zahtevi?.primljeni.length ?? 0;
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

      <section class="forum-sec">
        <div class="forum-head"><span>03</span><h3>PRAVILA FORUMA</h3><small>važe za sve</small></div>
        <a class="forum-row" href="pravila.html">
          <div class="forum-ime"><strong>Kako se ponašamo na forumu</strong><p>Poštovanje, bez spama i reklama, istinite ankete, privatnost i bezbedan prvi trening. Prekršaji se brišu ili kažnjavaju banom.</p></div>
        </a>
      </section>

      <section class="forum-sec privatno">
        <div class="forum-head"><span>04</span><h3>MOJI ZAHTEVI</h3><small>🔒 VIDIŠ SAMO TI</small></div>
        ${jeUlogovan() && zahtevi ? `
        <a class="forum-row" href="zajednica.html?odeljak=zahtevi">
          <div class="forum-ime"><strong>Zahtevi za trening</strong><p>Trkači koji žele da treniraju sa tobom i oni kojima si se ti javio. Kad prihvatiš zahtev, oboje dobijate kontakte.</p></div>
          <div class="forum-broj${novi ? "" : " nula"}"><b>${novi}</b><small>${novi === 1 ? "NOV" : "NOVIH"}</small></div>
          <div class="forum-posl"><strong>${zahtevi.partneri.length} ${zahtevi.partneri.length === 1 ? "partner" : "partnera"}</strong><small>${zahtevi.poslati.length} poslatih na čekanju</small></div>
        </a>` : `
        <a class="forum-row" href="zajednica.html?odeljak=zahtevi" data-nalog>
          <div class="forum-ime"><strong>Zahtevi za trening</strong><p>Prijavi se da vidiš ko želi da trenira sa tobom.</p></div>
        </a>`}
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

// Odnos sa autorom ankete, iz mojih zahteva: partner / poslat / primljen / null
function odnos(userId) {
    if (!zahtevi) return null;
    if (zahtevi.partneri.some(z => z.drugi.id === userId)) return "partner";
    if (zahtevi.primljeni.some(z => z.drugi.id === userId)) return "primljen";
    if (zahtevi.poslati.some(z => z.drugi.id === userId)) return "poslat";
    return null;
}

function akcijaNaKartici(a) {
    const dodatno = dugmePrijavi("anketa", a.id, a.author)
        + (jeModerator() && a.author.id !== mojId() ? `<button type="button" class="link-dugme crveno" data-ukloni-anketu="${a.id}">UKLONI</button>` : "")
        + dugmeBan(a.author);
    return `<span class="ft-akcije">${dodatno}${glavnaAkcija(a)}</span>`;
}

function glavnaAkcija(a) {
    if (a.author.id === mojId()) return `<a href="nalog.html#anketa">TVOJA ANKETA ↗</a>`;
    switch (odnos(a.author.id)) {
        case "partner":  return `<a href="zajednica.html?odeljak=zahtevi#partneri" class="zeleno">PARTNERI ✓</a>`;
        case "primljen": return `<a href="zajednica.html?odeljak=zahtevi#primljeni">ODGOVORI NA ZAHTEV ↗</a>`;
        case "poslat":   return `<span class="poslato">ZAHTEV POSLAT ✓</span>`;
        default:         return `<button type="button" class="link-dugme" data-javi="${a.id}">JAVI SE ↗</button>`;
    }
}

let crtajOpstinu = () => {};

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

    crtajOpstinu = () => {
        const f = { tempo: $("f-tempo").value, pol: $("f-pol").value, godine: $("f-godine").value, cilj: $("f-cilj").value };
        const vidljive = lista.filter(a => uOpsegu(f.tempo, a.pace_sec_per_km) && uOpsegu(f.godine, a.age)
            && (!f.pol || a.gender === f.pol) && (!f.cilj || a.cilj === f.cilj));
        $("f-rez").textContent = lista.length ? `Prikazano ${vidljive.length} od ${lista.length}` : "";
        $("f-lista").innerHTML = vidljive.length
            ? vidljive.map(a => kartaAnkete(a, akcijaNaKartici(a))).join("")
            : `<div class="card empty-box">${lista.length
                ? `<h3>NIKO NE ODGOVARA FILTERIMA</h3><p>Probaj širi raspon tempa ili godina.</p>`
                : `<h3>BUDI PRVI U OPŠTINI ${esc(opstina.name.toUpperCase())}</h3><p>Napravi anketu i neka te komšije pronađu.</p>${dugmeAnkete()}`}</div>`;
    };
    ["f-tempo", "f-pol", "f-godine", "f-cilj"].forEach(id => $(id).addEventListener("change", crtajOpstinu));
    $("f-opstina").addEventListener("change", e => location.href = linkOpstine(e.target.value));
    crtajOpstinu();

    // došao preko linka na konkretnu anketu (#anketa-12) → skroluj i istakni
    const cilj = location.hash.startsWith("#anketa-") && document.querySelector(location.hash);
    if (cilj) {
        cilj.scrollIntoView({ block: "center" });
        cilj.classList.add("istaknuta");
    }
}

function prozorNemaAnketu(ovde, opstina) {
    prozor({
        eye: "— PARTNERI ZA TRENING",
        naslov: "PRVO NAPRAVI SVOJU ANKETU",
        tekst: "Da bi počeo da tražiš partnere, potrebna ti je anketa — tako drugi vide tvoj tempo i kraj grada. Kontakte razmenjujete tek kad oboje pristanete.",
        dugmad: [
            { tekst: "NAPRAVI ANKETU →", href: `nalog.html?opstina=${encodeURIComponent(opstina)}&next=${encodeURIComponent(ovde)}#anketa` },
            { tekst: "ZATVORI", klasa: "btn-lout" },
        ],
    });
}

// "Javi se": nije ulogovan → prijava; nema anketu → prozor sa linkom na anketu; ima → poruka i zahtev
async function javiSe(id) {
    const ovde = trenutniFajl() + location.search + `#anketa-${id}`;
    if (!jeUlogovan()) return idiNaPrijavu(ovde);

    if (mojaAnketa === undefined) {
        try { mojaAnketa = await api("/ankete/moja"); }
        catch (err) { return err.status === 401 ? idiNaPrijavu(ovde) : alert(err.message); }
    }
    const a = ankete.find(x => x.id === id);
    const opstina = param.get("opstina") || a?.opstina || "";
    if (!mojaAnketa) return prozorNemaAnketu(ovde, opstina);

    prozor({
        eye: "— ZAHTEV ZA TRENING",
        naslov: `JAVI SE: ${a.author.username.toUpperCase()}`,
        tekst: `Napiši kratko kada i gde bi trčali. Kad ${a.author.username} prihvati, oboje dobijate kontakte.`,
        sadrzaj: `
          <textarea id="z-poruka" class="modal-polje" rows="4" maxlength="500"
            placeholder="Ćao! Trčim sličnim tempom (${tempo(mojaAnketa.pace_sec_per_km)}/km) — može subota ujutru?"></textarea>
          <p class="form-greska hide" id="z-greska"></p>`,
        dugmad: [
            { tekst: "POŠALJI ZAHTEV →", onClick: async (zatvori, el) => {
                const poruka = el.querySelector("#z-poruka").value.trim();
                const greska = t => { const g = el.querySelector("#z-greska"); g.textContent = t; g.classList.remove("hide"); };
                if (!poruka) return greska("Napiši bar jednu rečenicu — ljudi radije prihvate zahtev sa porukom.");
                const btn = el.querySelector(".btns .btn-red");
                btn.disabled = true;
                try {
                    const z = await api("/zahtevi", { metod: "POST", telo: { anketa_id: id, poruka } });
                    zahtevi?.poslati.unshift(z);
                } catch (err) {
                    btn.disabled = false;
                    if (err.kod === "nema_anketu") { zatvori(); return prozorNemaAnketu(ovde, opstina); }
                    return greska(err.message);
                }
                zatvori();
                crtajOpstinu();
                prozor({
                    eye: "— ZAHTEV JE POSLAT", naslov: "SAD ČEKAMO ODGOVOR",
                    tekst: `Kad ${a.author.username} prihvati zahtev, kontakt ćeš naći u „Moji zahtevi“ na dnu foruma.`,
                    dugmad: [
                        { tekst: "MOJI ZAHTEVI →", href: "zajednica.html?odeljak=zahtevi#poslati" },
                        { tekst: "NASTAVI DA TRAŽIŠ", klasa: "btn-lout" },
                    ],
                });
            } },
            { tekst: "ODUSTANI", klasa: "btn-lout" },
        ],
    });
}

document.addEventListener("click", e => {
    const b = e.target.closest("[data-javi]");
    if (b) javiSe(Number(b.dataset.javi));
});

// moderacija na forumu: prijava, ban, uklanjanje ankete
document.addEventListener("click", e => {
    const pr = e.target.closest("[data-prijavi]");
    if (pr) return prijaviSadrzaj(pr.dataset.prijavi, Number(pr.dataset.id));
    const ban = e.target.closest("[data-banuj]");
    if (ban) return banujKorisnika({ id: Number(ban.dataset.banuj), username: ban.dataset.ime });
    const uk = e.target.closest("[data-ukloni-anketu]");
    if (uk) prozor({
        eye: "— MODERACIJA", naslov: "UKLONITI ANKETU?",
        tekst: "Anketa se briše sa foruma i upisuje u dnevnik moderacije. Korisnik može da napravi novu.",
        dugmad: [
            { tekst: "UKLONI", onClick: async zatvori => {
                try { await api(`/admin/ankete/${uk.dataset.ukloniAnketu}`, { metod: "DELETE" }); zatvori(); location.reload(); }
                catch (err) { alert(err.message); }
            } },
            { tekst: "OTKAŽI", klasa: "btn-lout" },
        ],
    });
});

// ---------- 3) opšta diskusija ----------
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
      <form id="nova-tema" class="reg-form nova-tema hide" novalidate>
        <div class="form-top"><h2>NOVA TEMA</h2><small>PITAJ, POSAVETUJ, PODELI ISKUSTVO</small></div>
        <div><label for="nt-naslov">NASLOV *</label><input id="nt-naslov" maxlength="150" placeholder="npr. Kako da rasporedim duge treninge pred maraton?"></div>
        <div><label for="nt-tekst">TEKST *</label><textarea id="nt-tekst" rows="6" maxlength="10000" placeholder="Opiši pitanje ili temu…"></textarea></div>
        <p class="form-greska hide" id="nt-greska"></p>
        <p class="pravila-napomena">Objavom prihvataš <a href="pravila.html" target="_blank">pravila foruma</a>: bez uvreda, spama i reklama.</p>
        <div class="btns"><button class="btn btn-red" id="nt-objavi">OBJAVI TEMU →</button><button type="button" class="btn btn-lout" id="nt-otkazi">OTKAŽI</button></div>
      </form>

      <section class="forum-sec">
        <div class="forum-head"><span>01</span><h3>TEME</h3><small>${teme.length} ${mnozina(teme.length, TEMA).toLowerCase()}</small>
          <a href="zajednica.html?odeljak=opsta#nova" data-nalog class="btn btn-red" id="nt-dugme">NOVA TEMA +</a></div>
        ${teme.length ? teme.map(t => `
          <a class="forum-row" href="zajednica.html?tema=${t.id}">
            <div class="forum-ime"><strong>${esc(t.title)}</strong><p>${esc(skrati(t.body, 160))}</p></div>
            <div class="forum-broj${t.broj_komentara ? "" : " nula"}"><b>${t.broj_komentara}</b><small>${t.broj_komentara === 1 ? "ODGOVOR" : "ODGOVORA"}</small></div>
            <div class="forum-posl"><strong>${esc(t.author.username)}</strong><small>${pre(t.created_at)}</small></div>
          </a>`).join("")
          : `<div class="forum-row"><div class="forum-ime"><strong>Još nema tema.</strong><p>Prva tema može biti tvoja.</p></div></div>`}
      </section>`;

    const forma = $("nova-tema");
    const otvori = () => { forma.classList.remove("hide"); $("nt-naslov").focus(); forma.scrollIntoView({ block: "center" }); };
    $("nt-dugme").addEventListener("click", e => { if (jeUlogovan()) { e.preventDefault(); otvori(); } });
    $("nt-otkazi").addEventListener("click", () => forma.classList.add("hide"));
    if (location.hash === "#nova" && jeUlogovan()) otvori();

    forma.addEventListener("submit", async e => {
        e.preventDefault();
        const title = $("nt-naslov").value.trim(), body = $("nt-tekst").value.trim();
        const greska = t => { $("nt-greska").textContent = t; $("nt-greska").classList.remove("hide"); };
        if (title.length < 3) return greska("Naslov mora imati bar 3 znaka.");
        if (!body) return greska("Napiši tekst teme.");
        $("nt-objavi").disabled = true;
        try {
            const t = await api("/posts", { metod: "POST", telo: { title, body, board_id: opsta.id } });
            location.href = `zajednica.html?tema=${t.id}`;
        } catch (err) {
            $("nt-objavi").disabled = false;
            if (err.status === 401) return idiNaPrijavu("zajednica.html?odeljak=opsta#nova");
            greska(err.message);
        }
    });
}

// ---------- 4) jedna tema ----------
async function prikaziTemu(id) {
    let t;
    try { t = await api(`/posts/${id}`); }
    catch (err) { return prikaziGresku(err.status === 404 ? "Ova tema ne postoji ili je obrisana." : err.message); }
    const moja = t.author.id === mojId();
    const ovde = `zajednica.html?tema=${t.id}`;
    const brisanje = moja || jeModerator();

    zaglavlje({
        mrvice: [["Forum", "zajednica.html"], ["Opšta diskusija", "zajednica.html?odeljak=opsta"], [skrati(t.title, 40)]],
        naslov: t.title, mali: true, tab: t.title,
        lead: `${t.author.username} • ${pre(t.created_at)}`,
        stat: `<span><strong>${t.comments.length}</strong> ${t.comments.length === 1 ? "ODGOVOR" : "ODGOVORA"}</span>`,
    });

    $("z-sadrzaj").innerHTML = `
      <article class="post" id="post">
        <div class="post-head">${avatar(t.author.username)}<div><strong>${esc(t.author.username)}</strong>${znackaUloge(t.author)}<small>${pre(t.created_at)}</small></div>
          <div class="post-akcije">${moja ? `<button type="button" class="link-dugme" id="p-izmeni">IZMENI</button>` : ""}${brisanje ? `<button type="button" class="link-dugme crveno" id="p-obrisi">OBRIŠI</button>` : ""}${dugmeBan(t.author)}${dugmePrijavi("tema", t.id, t.author)}</div></div>
        <div class="post-telo" id="p-telo">${telo(t.body)}</div>
      </article>

      <h3 class="odgovori-naslov">ODGOVORI (${t.comments.length})</h3>
      <div class="komentari">
        ${t.comments.map(k => `
          <div class="komentar" id="k-${k.id}">
            ${avatar(k.author.username)}
            <div class="komentar-sadrzaj">
              <div class="komentar-head"><strong>${esc(k.author.username)}</strong>${znackaUloge(k.author)}${k.author.id === t.author.id ? `<span class="pill">AUTOR TEME</span>` : ""}<small>${pre(k.created_at)}</small>
                <span class="k-akcije">${k.author.id === mojId() || jeModerator() ? `<button type="button" class="link-dugme crveno" data-obrisi-k="${k.id}">OBRIŠI</button>` : ""}${dugmeBan(k.author)}${dugmePrijavi("komentar", k.id, k.author)}</span></div>
              <p>${telo(k.body)}</p>
            </div>
          </div>`).join("") || `<p class="sub-dark">Još nema odgovora. Budi prvi.</p>`}
      </div>

      ${jeUlogovan() ? `
      <form id="k-forma" class="reg-form k-forma" novalidate>
        <label for="k-tekst">TVOJ ODGOVOR</label>
        <textarea id="k-tekst" rows="4" maxlength="2000" placeholder="Napiši odgovor…"></textarea>
        <p class="form-greska hide" id="k-greska"></p>
        <p class="pravila-napomena">Budi fer — važe <a href="pravila.html" target="_blank">pravila foruma</a>.</p>
        <div class="btns"><button class="btn btn-red" id="k-posalji">ODGOVORI →</button></div>
      </form>` : `
      <div class="side-box k-prijava"><p class="sub-dark m0">Prijavi se da učestvuješ u razgovoru.</p><a href="${ovde}" data-nalog class="btn btn-red">PRIJAVI SE I ODGOVORI →</a></div>`}`;

    // novi komentar
    $("k-forma")?.addEventListener("submit", async e => {
        e.preventDefault();
        const body = $("k-tekst").value.trim();
        if (!body) return;
        $("k-posalji").disabled = true;
        try {
            const k = await api(`/posts/${t.id}/comments`, { metod: "POST", telo: { body } });
            location.hash = `k-${k.id}`;
            await prikaziTemu(t.id);
            document.getElementById(`k-${k.id}`)?.scrollIntoView({ block: "center" });
        } catch (err) {
            $("k-posalji").disabled = false;
            $("k-greska").textContent = err.message;
            $("k-greska").classList.remove("hide");
        }
    });

    // brisanje svog komentara
    document.querySelectorAll("[data-obrisi-k]").forEach(b => b.addEventListener("click", () => prozor({
        naslov: "OBRISATI ODGOVOR?",
        tekst: b.closest(".komentar").querySelector("strong").textContent === localStorage.getItem("korisnickoIme")
            ? "Odgovor se trajno briše." : "Brišeš tuđi odgovor kao moderator — akcija se upisuje u dnevnik moderacije.",
        dugmad: [
            { tekst: "OBRIŠI", onClick: async zatvori => {
                try { await api(`/comments/${b.dataset.obrisiK}`, { metod: "DELETE" }); zatvori(); prikaziTemu(t.id); }
                catch (err) { alert(err.message); }
            } },
            { tekst: "OTKAŽI", klasa: "btn-lout" },
        ],
    })));

    // brisanje teme: autor ili moderator
    $("p-obrisi")?.addEventListener("click", () => prozor({
        naslov: "OBRISATI TEMU?",
        tekst: moja ? "Tema i svi odgovori na nju se trajno brišu."
                    : "Brišeš tuđu temu kao moderator — tema i svi odgovori se brišu, a akcija se upisuje u dnevnik.",
        dugmad: [
            { tekst: "OBRIŠI TEMU", onClick: async () => {
                try { await api(`/posts/${t.id}`, { metod: "DELETE" }); location.href = "zajednica.html?odeljak=opsta"; }
                catch (err) { alert(err.message); }
            } },
            { tekst: "OTKAŽI", klasa: "btn-lout" },
        ],
    }));

    if (!moja) return;
    // izmena svoje teme
    $("p-izmeni").addEventListener("click", () => {
        $("p-telo").innerHTML = `
          <form id="p-forma" class="reg-form p-forma" novalidate>
            <div><label for="p-naslov">NASLOV</label><input id="p-naslov" maxlength="150"></div>
            <div><label for="p-tekst">TEKST</label><textarea id="p-tekst" rows="6" maxlength="10000"></textarea></div>
            <p class="form-greska hide" id="p-greska"></p>
            <div class="btns"><button class="btn btn-red">SAČUVAJ</button><button type="button" class="btn btn-lout" id="p-otkazi">OTKAŽI</button></div>
          </form>`;
        $("p-naslov").value = t.title;
        $("p-tekst").value = t.body;
        $("p-otkazi").addEventListener("click", () => prikaziTemu(t.id));
        $("p-forma").addEventListener("submit", async e => {
            e.preventDefault();
            try {
                await api(`/posts/${t.id}`, { metod: "PUT", telo: { title: $("p-naslov").value.trim(), body: $("p-tekst").value.trim() } });
                prikaziTemu(t.id);
            } catch (err) { $("p-greska").textContent = err.message; $("p-greska").classList.remove("hide"); }
        });
    });
}

// ---------- 5) moji zahtevi ----------
const TABOVI = [["primljeni", "PRIMLJENI"], ["poslati", "POSLATI"], ["partneri", "PARTNERI"]];

function kartaZahteva(z) {
    const a = z.anketa;
    const o = a ? `${tempo(a.pace_sec_per_km)}/km • ${a.opstina} • ${CILJ[a.cilj] || a.cilj} • ${a.age} god` : "Anketa više nije dostupna";
    let desno = "";
    if (z.status === "ceka" && z.smer === "primljen") {
        desno = `<button type="button" class="btn btn-red" data-prihvati="${z.id}">PRIHVATI ✓</button>
                 <button type="button" class="btn btn-lout" data-odbij="${z.id}">ODBIJ</button>`;
    } else if (z.status === "ceka") {
        desno = `<span class="pill">ČEKA ODGOVOR</span><button type="button" class="link-dugme crveno" data-povuci="${z.id}">POVUCI</button>`;
    } else if (z.status === "bez_odgovora") {
        desno = `<span class="pill">BEZ ODGOVORA</span>`;
    } else if (z.kontakt) {
        desno = `<div class="z-kontakt"><small>${esc(KONTAKT_TIP[z.kontakt.tip] || z.kontakt.tip).toUpperCase()}</small>
                   <a href="${esc(kontaktLink(z.kontakt))}" target="_blank" rel="noopener">${esc(z.kontakt.vrednost)} ↗</a></div>`;
    } else {
        desno = `<small class="sub-dark">Kontakt nije dostupan — partner je obrisao anketu.</small>`;
    }
    const kada = z.status === "prihvacen" ? `partneri ${pre(z.odgovoreno_at)}` : pre(z.created_at);
    return `
      <article class="z-card${z.status === "prihvacen" ? " z-partner" : ""}" id="z-${z.id}">
        <div class="z-ko">${avatar(z.drugi.username)}<div><strong>${esc(z.drugi.username)}</strong><small>${esc(o)}</small></div></div>
        <blockquote class="z-poruka"><small>${z.smer === "primljen" ? "PORUKA ZA TEBE" : "TVOJA PORUKA"} • ${kada}</small>${telo(z.poruka)}</blockquote>
        <div class="z-akcije">${desno}</div>
      </article>`;
}

const PRAZNO = {
    primljeni: ["NEMA NOVIH ZAHTEVA", "Kad ti neko pošalje zahtev za trening, pojaviće se ovde."],
    poslati: ["NISI POSLAO NIJEDAN ZAHTEV", "Pogledaj ankete u svojoj opštini i javi se nekome."],
    partneri: ["JOŠ NEMAŠ PARTNERA", "Kad ti neko prihvati zahtev (ili ti prihvatiš njegov), ovde ćete oboje videti kontakte."],
};

function prikaziZahteve() {
    if (!jeUlogovan()) return idiNaPrijavu("zajednica.html?odeljak=zahtevi");
    const tab = TABOVI.some(([k]) => "#" + k === location.hash) ? location.hash.slice(1)
              : zahtevi.primljeni.length ? "primljeni" : zahtevi.partneri.length ? "partneri" : "primljeni";

    zaglavlje({
        mrvice: [["Forum", "zajednica.html"], ["Moji zahtevi"]],
        naslov: "MOJI ZAHTEVI",
        lead: "Vidiš samo ti. Kad prihvatiš zahtev, oboje dobijate kontakte iz svojih anketa.",
        stat: `<span><i class="live-dot"></i><strong>${zahtevi.primljeni.length}</strong> NOVIH</span>
               <span><strong>${zahtevi.partneri.length}</strong> ${zahtevi.partneri.length === 1 ? "PARTNER" : "PARTNERA"}</span>`,
    });

    const lista = zahtevi[tab];
    $("z-sadrzaj").innerHTML = `
      ${mojaAnketa ? "" : `<div class="obavestenje"><div><strong>Nemaš anketu</strong><p>Bez ankete ne možeš da šalješ ni da prihvataš zahteve — a drugi te ne vide na forumu.</p></div><a href="nalog.html?next=${encodeURIComponent("zajednica.html?odeljak=zahtevi")}#anketa" class="btn btn-red">NAPRAVI ANKETU →</a></div>`}
      <div class="tabovi" role="tablist">
        ${TABOVI.map(([k, t]) => `<a href="#${k}" role="tab" class="${k === tab ? "active" : ""}">${t} <b>${zahtevi[k].length}</b></a>`).join("")}
      </div>
      ${tab === "partneri" && lista.length ? `<p class="z-napomena">🤝 Prvi zajednički trening zakažite na javnom, prometnom mestu — kej, Ada, park.</p>` : ""}
      <div class="z-lista">
        ${lista.length ? lista.map(kartaZahteva).join("")
          : `<div class="card empty-box"><h3>${PRAZNO[tab][0]}</h3><p>${PRAZNO[tab][1]}</p>${tab !== "partneri" ? `<a href="zajednica.html" class="btn btn-lout">NA FORUM</a>` : ""}</div>`}
      </div>`;
}

async function osveziZahteve(tab) {
    zahtevi = await api("/zahtevi");
    if (tab && location.hash !== "#" + tab) location.hash = tab;   // hashchange crta ponovo
    else prikaziZahteve();
    osveziBrojacZahteva();
}

document.addEventListener("click", async e => {
    const b = e.target.closest("[data-prihvati], [data-odbij], [data-povuci]");
    if (!b) return;
    b.disabled = true;
    try {
        if (b.dataset.prihvati) {
            const z = await api(`/zahtevi/${b.dataset.prihvati}/prihvati`, { metod: "POST" });
            await osveziZahteve("partneri");
            prozor({
                eye: "— NOVI PARTNER", naslov: `TI I ${z.drugi.username.toUpperCase()} STE PARTNERI!`,
                tekst: z.kontakt
                    ? `Kontakt: ${KONTAKT_TIP[z.kontakt.tip]} ${z.kontakt.vrednost}. I ${z.drugi.username} sad vidi tvoj kontakt. Dogovorite prvi trening!`
                    : "Partner trenutno nema anketu, pa ni kontakt.",
                dugmad: z.kontakt ? [{ tekst: "OTVORI KONTAKT ↗", href: kontaktLink(z.kontakt) }, { tekst: "ZATVORI", klasa: "btn-lout" }]
                                  : [{ tekst: "ZATVORI", klasa: "btn-lout" }],
            });
        } else if (b.dataset.odbij) {
            await api(`/zahtevi/${b.dataset.odbij}/odbij`, { metod: "POST" });
            await osveziZahteve();
        } else {
            await api(`/zahtevi/${b.dataset.povuci}`, { metod: "DELETE" });
            await osveziZahteve();
        }
    } catch (err) {
        b.disabled = false;
        alert(err.message);
    }
});

addEventListener("hashchange", () => { if (param.get("odeljak") === "zahtevi" && zahtevi) prikaziZahteve(); });

function prikaziGresku(poruka) {
    zaglavlje({ mrvice: [["Forum", "zajednica.html"]], naslov: "UPS", lead: poruka, tab: "Greška" });
    $("z-sadrzaj").innerHTML = `<div class="card empty-box"><h3>${esc(poruka)}</h3><a href="zajednica.html" class="btn btn-lout">NAZAD NA FORUM</a></div>`;
}

// ---------- pokretanje ----------
document.addEventListener("DOMContentLoaded", async () => {
    try {
        const ulogovan = jeUlogovan();
        [odeljci, ankete, mojaAnketa, zahtevi] = await Promise.all([
            api("/boards"),
            api("/ankete"),
            ulogovan ? api("/ankete/moja").catch(() => undefined) : undefined,
            ulogovan ? api("/zahtevi").catch(() => null) : null,
        ]);
        if (param.get("opstina")) prikaziOpstinu(param.get("opstina"));
        else if (param.get("tema")) await prikaziTemu(Number(param.get("tema")));
        else if (param.get("odeljak") === "opsta") await prikaziOpstu();
        else if (param.get("odeljak") === "zahtevi") {
            if (!jeUlogovan() || !zahtevi) return idiNaPrijavu("zajednica.html?odeljak=zahtevi");
            prikaziZahteve();
        }
        else await prikaziIndeks();
    } catch (err) {
        prikaziGresku(err.message);
    }
});
