// Administracija foruma (samo moderatori i admini). Tri kartice:
//   #prijave   – prijavljeni sadržaji: obriši ili odbaci
//   #korisnici – pretraga, ban / skidanje bana, moderatori (samo admin)
//   #dnevnik   – ko je šta uradio
// Sve provere prava su na serveru; ova stranica samo prikazuje ono što server dozvoli.

if (!jeUlogovan()) idiNaPrijavu("admin.html");

const $ = id => document.getElementById(id);
const KARTICE = [["prijave", "PRIJAVE"], ["korisnici", "KORISNICI"], ["dnevnik", "DNEVNIK"]];
const STATUS_PRIJAVE = { otvorena: "Otvorene", obrisano: "Obrisan sadržaj", odbacena: "Odbačene", sve: "Sve" };
const AKCIJA = { brisanje: "Brisanje", ban: "Ban", skinut_ban: "Skinut ban", uloga: "Uloga", odbacena_prijava: "Odbačena prijava" };
const TIP = { tema: "TEMA", komentar: "KOMENTAR", anketa: "ANKETA" };

const kartica = () => KARTICE.some(([k]) => "#" + k === location.hash) ? location.hash.slice(1) : "prijave";
const datum = d => new Date(d).toLocaleString("sr-RS", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
const doKad = k => new Date(k.banovan_do).getFullYear() >= 9999 ? "trajno" : "do " + datum(k.banovan_do);

let statusPrijava = "otvorena";
let pretraga = "", samoBanovani = false;

async function crtaj() {
    const tab = kartica();
    $("a-sadrzaj").innerHTML = `
      <div class="tabovi" role="tablist">
        ${KARTICE.map(([k, t]) => `<a href="#${k}" role="tab" class="${k === tab ? "active" : ""}">${t}${k === "prijave" ? ` <b id="br-prijava"></b>` : ""}</a>`).join("")}
      </div>
      <div id="a-tab"><p class="sub-dark">Učitavanje…</p></div>`;
    osveziBrojPrijava();
    try {
        if (tab === "prijave") await crtajPrijave();
        else if (tab === "korisnici") await crtajKorisnike();
        else await crtajDnevnik();
    } catch (err) {
        $("a-tab").innerHTML = `<div class="card empty-box"><h3>${esc(err.message)}</h3></div>`;
    }
}

async function osveziBrojPrijava() {
    try {
        const n = (await api("/admin/prijave")).length;
        if ($("br-prijava")) $("br-prijava").textContent = n;
        $("a-stat").innerHTML = `<span><i class="live-dot"></i><strong>${n}</strong> ${n === 1 ? "OTVORENA PRIJAVA" : "OTVORENIH PRIJAVA"}</span>
            <span><strong>${mojaUloga() === "admin" ? "ADMIN" : "MODERATOR"}</strong> ${esc(localStorage.getItem("korisnickoIme") || "")}</span>`;
    } catch { /* prikazuje se u kartici */ }
}

// ---------- prijave ----------
function linkSadrzaja(p) {
    if (p.status === "obrisano") return "";
    if (p.tip === "tema") return `<a href="zajednica.html?tema=${p.tema_id}" target="_blank">OTVORI TEMU ↗</a>`;
    if (p.tip === "komentar") return `<a href="zajednica.html?tema=${p.tema_id}#k-${p.objekat_id}" target="_blank">OTVORI KOMENTAR ↗</a>`;
    return "";
}

async function crtajPrijave() {
    const lista = await api(`/admin/prijave?status=${statusPrijava}`);
    $("a-tab").innerHTML = `
      <div class="adm-alati">
        <label>PRIKAŽI<select id="p-status">${Object.entries(STATUS_PRIJAVE).map(([k, t]) => `<option value="${k}"${k === statusPrijava ? " selected" : ""}>${t}</option>`).join("")}</select></label>
      </div>
      <div class="adm-lista">
        ${lista.length ? lista.map(p => `
          <article class="adm-card" id="pr-${p.id}">
            <div class="adm-red">
              <span class="pill pill-red">${TIP[p.tip]}</span>
              <span class="adm-meta">Autor: <strong>${p.autor ? esc(p.autor.username) : "obrisan nalog"}</strong>${znackaUloge(p.autor)}</span>
              <span class="adm-meta">Prijavio: ${p.prijavio ? esc(p.prijavio.username) : "obrisan nalog"} • ${pre(p.created_at)}</span>
              ${p.status !== "otvorena" ? `<span class="pill">${esc(STATUS_PRIJAVE[p.status] || p.status).toUpperCase()}</span>` : ""}
            </div>
            <blockquote class="z-poruka"><small>RAZLOG: ${esc(p.razlog)}</small>${telo(p.pregled)}</blockquote>
            <div class="adm-akcije">
              ${linkSadrzaja(p)}
              ${p.status === "otvorena" ? `
                <button type="button" class="btn btn-red" data-obrisi-prijavu="${p.id}">OBRIŠI SADRŽAJ</button>
                <button type="button" class="btn btn-lout" data-odbaci="${p.id}">ODBACI PRIJAVU</button>` : ""}
              ${p.autor && p.autor.uloga !== "admin" ? `<button type="button" class="link-dugme crveno" data-banuj="${p.autor.id}" data-ime="${esc(p.autor.username)}">BANUJ AUTORA</button>` : ""}
            </div>
          </article>`).join("")
        : `<div class="card empty-box"><h3>${statusPrijava === "otvorena" ? "NEMA OTVORENIH PRIJAVA" : "NEMA PRIJAVA"}</h3><p>Kad neko prijavi temu, komentar ili anketu, pojaviće se ovde.</p></div>`}
      </div>`;
    $("p-status").addEventListener("change", e => { statusPrijava = e.target.value; crtajPrijave(); });
}

// ---------- korisnici ----------
async function crtajKorisnike() {
    $("a-tab").innerHTML = `
      <form class="adm-alati" id="k-forma">
        <label class="adm-pretraga">PRETRAGA<input id="k-q" placeholder="Korisničko ime ili email" value="${esc(pretraga)}"></label>
        <label class="chk"><input type="checkbox" id="k-ban"${samoBanovani ? " checked" : ""}> Samo banovani</label>
        <button class="btn btn-red">TRAŽI</button>
      </form>
      <div class="adm-lista" id="k-lista"><p class="sub-dark">Učitavanje…</p></div>`;
    $("k-forma").addEventListener("submit", e => { e.preventDefault(); pretraga = $("k-q").value.trim(); samoBanovani = $("k-ban").checked; ucitajKorisnike(); });
    $("k-ban").addEventListener("change", () => { samoBanovani = $("k-ban").checked; ucitajKorisnike(); });
    await ucitajKorisnike();
}

function akcijeKorisnika(k) {
    if (k.id === mojId()) return `<small class="sub-dark">To si ti</small>`;
    if (k.uloga === "admin") return `<small class="sub-dark">Admin — postavlja se na serveru</small>`;
    const ja = mojaUloga();
    const sme = ja === "admin" || k.uloga === "korisnik";
    let html = "";
    if (sme) html += k.banovan
        ? `<button type="button" class="btn btn-lout" data-skini-ban="${k.id}">SKINI BAN</button>`
        : `<button type="button" class="btn btn-red" data-banuj="${k.id}" data-ime="${esc(k.username)}">BANUJ</button>`;
    if (ja === "admin") html += k.uloga === "moderator"
        ? `<button type="button" class="link-dugme crveno" data-uloga="${k.id}" data-nova="korisnik">UKLONI MODERATORA</button>`
        : `<button type="button" class="link-dugme" data-uloga="${k.id}" data-nova="moderator">POSTAVI ZA MODERATORA</button>`;
    return html || `<small class="sub-dark">Moderatora može da menja samo admin</small>`;
}

async function ucitajKorisnike() {
    const lista = await api(`/admin/korisnici?q=${encodeURIComponent(pretraga)}&samo_banovani=${samoBanovani}`);
    $("k-lista").innerHTML = lista.length ? lista.map(k => `
      <article class="adm-card${k.banovan ? " adm-banovan" : ""}" id="kor-${k.id}">
        <div class="adm-red">
          <span class="av">${esc(inicijaliKorisnika(k.username))}</span>
          <div class="adm-ko"><strong>${esc(k.username)}</strong>${znackaUloge(k)}<small>${esc(k.ime)} • ${esc(k.email)}</small></div>
          <span class="adm-meta">Član od ${new Date(k.created_at).toLocaleDateString("sr-RS")} • ${k.broj_tema} ${mnozina(k.broj_tema, TEMA).toLowerCase()} • ${k.broj_komentara} kom.</span>
        </div>
        ${k.banovan ? `<p class="adm-ban">⛔ BANOVAN ${esc(doKad(k)).toUpperCase()} — ${esc(k.ban_razlog || "")}</p>` : ""}
        <div class="adm-akcije">${akcijeKorisnika(k)}</div>
      </article>`).join("")
      : `<div class="card empty-box"><h3>NEMA KORISNIKA</h3><p>Probaj drugu pretragu.</p></div>`;
}

// ---------- dnevnik ----------
async function crtajDnevnik() {
    const lista = await api("/admin/dnevnik");
    $("a-tab").innerHTML = `
      <div class="adm-lista">
        ${lista.length ? lista.map(d => `
          <div class="adm-log">
            <small>${datum(d.created_at)}</small>
            <span class="pill${d.akcija === "ban" || d.akcija === "brisanje" ? " pill-red" : ""}">${esc(AKCIJA[d.akcija] || d.akcija).toUpperCase()}</span>
            <p><strong>${esc(d.moderator)}</strong>${d.korisnik ? ` → <strong>${esc(d.korisnik)}</strong>` : ""}${d.opis ? ` — ${esc(d.opis)}` : ""}</p>
          </div>`).join("")
        : `<div class="card empty-box"><h3>DNEVNIK JE PRAZAN</h3><p>Ovde se beleži svako brisanje, ban i promena uloge.</p></div>`}
      </div>`;
}

// ---------- akcije ----------
document.addEventListener("click", async e => {
    const b = e.target.closest("[data-obrisi-prijavu], [data-odbaci], [data-skini-ban], [data-uloga], [data-banuj]");
    if (!b) return;
    if (b.dataset.banuj) return banujKorisnika({ id: Number(b.dataset.banuj), username: b.dataset.ime }, crtaj);
    b.disabled = true;
    try {
        if (b.dataset.obrisiPrijavu) await api(`/admin/prijave/${b.dataset.obrisiPrijavu}/obrisi`, { metod: "POST" });
        else if (b.dataset.odbaci) await api(`/admin/prijave/${b.dataset.odbaci}/odbaci`, { metod: "POST" });
        else if (b.dataset.skiniBan) await api(`/admin/korisnici/${b.dataset.skiniBan}/ban`, { metod: "DELETE" });
        else await api(`/admin/korisnici/${b.dataset.uloga}/uloga`, { metod: "PUT", telo: { uloga: b.dataset.nova } });
        await crtaj();
    } catch (err) {
        b.disabled = false;
        alert(err.message);
    }
});

addEventListener("hashchange", crtaj);

document.addEventListener("DOMContentLoaded", async () => {
    if (!jeUlogovan()) return;
    try {
        const ja = await api("/auth/ja");
        localStorage.setItem("uloga", ja.uloga || "korisnik");
    } catch (err) {
        if (err.status === 401) return idiNaPrijavu("admin.html");
    }
    if (!jeModerator()) {
        $("a-sadrzaj").innerHTML = `<div class="card empty-box"><h3>NEMAŠ PRISTUP</h3><p>Ova stranica je samo za moderatore i admine foruma.</p><a href="zajednica.html" class="btn btn-lout">NA FORUM</a></div>`;
        return;
    }
    crtaj();
});
