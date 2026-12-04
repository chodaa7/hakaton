const napraviInicijale = ime => {
    const d = ime.trim().split(/\s+/);
    return d.length >= 2 ? (d[0][0] + d[1][0]).toUpperCase() : d[0][0].toUpperCase();
};

function osveziProfilKrug() {
    const krug = document.querySelector(".profil");
    if (!krug) return;
    const ime = localStorage.getItem("ulogovanKorisnik");
    krug.textContent = ime ? napraviInicijale(ime) : "?";
    krug.classList.toggle("ulogovan", !!ime);
}

function ulogujKorisnika(ime, email) {
    localStorage.setItem("ulogovanKorisnik", ime);
    if (email) localStorage.setItem("aktivanEmail", email);
    osveziProfilKrug();
}

function izlogujKorisnika() {
    localStorage.removeItem("ulogovanKorisnik");
    localStorage.removeItem("aktivanEmail");
    osveziProfilKrug();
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
    const ulogovan = localStorage.getItem("ulogovanKorisnik");

    meni.innerHTML = `
        <a href="${ulogovan ? "nalog.html" : "profil.html"}">${ulogovan ? "Podešavanja" : "Prijava"}</a>
        <button type="button" id="temaTekstBtn" onclick="promeniTemu()"></button>
        ${ulogovan ? `<button type="button" onclick="izlogujKorisnika();location.href='profil.html'">Odjavi se</button>` : ""}
    `;
    wrap.appendChild(meni);

    krug.addEventListener("click", e => { e.preventDefault(); meni.classList.toggle("otvoren"); });
    document.addEventListener("click", e => { if (!wrap.contains(e.target)) meni.classList.remove("otvoren"); });
}

document.addEventListener("DOMContentLoaded", () => {
    napraviUserMeni();
    osveziProfilKrug();
    primeniTemu();
});