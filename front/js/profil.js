// Prijava u dva koraka, oba na serveru:
//   1) email + lozinka (ili registracija) → server šalje 6-cifreni kod na email
//   2) kod → server ga proverava i tek tada vraća token
const posle = bezbedanNext() || "nalog.html";   // kuda posle prijave (samo lokalne stranice)
if (jeUlogovan()) location.href = posle;
let cekaEmail = "";

function sw(n) {
  f0.classList.toggle("hide", n === 1);
  f1.classList.toggle("hide", n === 0);
  document.querySelectorAll(".tab").forEach((b, i) => b.classList.toggle("active", i === n));
}

if (location.hash === "#registracija") sw(1);
addEventListener("hashchange", () => sw(location.hash === "#registracija" ? 1 : 0));
if (posle !== "nalog.html") {
  document.querySelectorAll(".auth-form .eye").forEach(el => el.textContent = "— POTREBAN JE NALOG DA NASTAVIŠ");
}

const val = id => document.getElementById(id).value.trim();

// JS validacija (js/validacija.js) — poruke se ispisuju ispod polja
const proveriPrijavu = validacija(f0, [
  ["#l-mail", [Pravila.email]],
  ["#l-pass", [Pravila.lozinkaPrijava]],
]);
const proveriRegistraciju = validacija(f1, [
  ["#r-ime",  [Pravila.ime("Ime")]],
  ["#r-prez", [Pravila.ime("Prezime")]],
  ["#r-user", [Pravila.korisnickoIme]],
  ["#r-mail", [Pravila.email]],
  ["#r-pass", [Pravila.lozinka]],
]);
const proveriKod = validacija(f2, [["#v-kod", [Pravila.kod]]]);

function prikaziUnosKoda(email, registracija = false) {
  cekaEmail = email;
  tabs.classList.add("hide");
  f0.classList.add("hide");
  f1.classList.add("hide");
  f2.classList.remove("hide");
  document.getElementById("v-info").innerHTML =
    `6-cifreni kod je poslat na <b>${esc(email)}</b>. Važi 10 minuta — proveri Inbox ili Spam.` +
    // server ne odaje da email već ima nalog (tada kod ne ide), pa napomena stoji uvek posle registracije
    (registracija ? `<br><br>Ako kod ne stigne, a već imaš nalog sa ovim emailom, <a href="profil.html">prijavi se</a>.` : "");
  document.getElementById("v-kod").focus();
}

async function saljiKod(e, reg) {
  e.preventDefault();
  if (!(reg ? proveriRegistraciju() : proveriPrijavu())) return;
  const btn = document.getElementById(reg ? "btn1" : "btn0");
  const tekst = btn.textContent;
  btn.disabled = true;
  btn.textContent = "SLANJE KODA...";
  try {
    const r = reg
      ? await api("/auth/registracija", { metod: "POST", telo: {
          username: val("r-user"), ime: `${val("r-ime")} ${val("r-prez")}`,
          email: val("r-mail"), password: document.getElementById("r-pass").value } })
      : await api("/auth/prijava", { metod: "POST", telo: {
          email: val("l-mail"), password: document.getElementById("l-pass").value } });
    prikaziUnosKoda(r.email, reg === 1);
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = tekst;
  }
}

async function potvrdiKod(e) {
  e.preventDefault();
  if (!proveriKod()) return;
  const btn = f2.querySelector(".btn-red");
  btn.disabled = true;
  try {
    const r = await api("/auth/potvrdi", { metod: "POST", telo: { email: cekaEmail, kod: val("v-kod") } });
    ulogujKorisnika(r.korisnik, r.token);
    location.href = posle;
  } catch (err) {
    alert(err.message);
    document.getElementById("v-kod").select();
    btn.disabled = false;
  }
}

async function posaljiPonovo() {
  const btn = document.getElementById("btn-ponovo");
  btn.disabled = true;
  try {
    await api("/auth/kod-ponovo", { metod: "POST", telo: { email: cekaEmail } });
    alert("Novi kod je poslat. Stari više ne važi.");
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
  }
}

// Rukovaoci događaja ovde, ne u HTML-u (onclick=…), jer Content-Security-Policy zabranjuje inline JS.
document.querySelectorAll(".tab").forEach((b, i) => b.addEventListener("click", () => sw(i)));
f0.addEventListener("submit", e => saljiKod(e, 0));
f1.addEventListener("submit", e => saljiKod(e, 1));
f2.addEventListener("submit", potvrdiKod);
document.getElementById("btn-ponovo").addEventListener("click", posaljiPonovo);
document.getElementById("btn-nazad").addEventListener("click", () => location.reload());

