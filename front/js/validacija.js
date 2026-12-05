// Validacija formi JavaScript-om (ugrađena HTML provera je isključena sa novalidate).
// Svako polje dobija spisak pravila; prvo pravilo koje ne prođe ispisuje poruku ispod polja.
//
// Upotreba:
//   const proveri = validacija(forma, [
//       ["#r-mail", [Pravila.email]],
//       ["#r-pass", [Pravila.lozinka]],
//   ]);
//   forma.addEventListener("submit", e => { e.preventDefault(); if (!proveri()) return; ... });

// ---------- pravila: vraćaju poruku greške ili "" ako je vrednost ispravna ----------
const Pravila = {
    email: v => {
        const s = String(v).trim();
        if (!s) return "Upiši email adresu.";
        if (/\s/.test(s)) return "Email ne sme da sadrži razmake.";
        if (!s.includes("@")) return "Email mora da sadrži znak @.";
        const delovi = s.split("@");
        if (delovi.length !== 2) return "Email sme da ima samo jedan znak @.";
        const [ime, domen] = delovi;
        if (!ime) return "Pre znaka @ mora da stoji ime naloga (npr. marko@...).";
        if (!domen) return "Posle znaka @ mora da stoji domen (npr. gmail.com).";
        if (!/^[^.]+(\.[^.]+)*\.[a-z]{2,}$/i.test(domen)) return "Domen nije ispravan — treba da izgleda kao gmail.com ili primer.rs.";
        if (s.length > 100) return "Email je predugačak (najviše 100 znakova).";
        return "";
    },

    lozinkaPrijava: v => v ? "" : "Upiši lozinku.",

    lozinka: v => {
        if (!v) return "Upiši lozinku.";
        if (v.length < 8) return `Lozinka mora imati najmanje 8 znakova (sada ima ${v.length}).`;
        if (!/[a-zčćšđž]/i.test(v)) return "Lozinka mora da sadrži bar jedno slovo.";
        if (!/\d/.test(v)) return "Lozinka mora da sadrži bar jedan broj.";
        if (v.length > 200) return "Lozinka je predugačka.";
        return "";
    },

    ime: naziv => v => {
        const s = String(v).trim();
        if (!s) return `${naziv} je obavezno polje.`;
        if (s.length < 2) return `${naziv} mora imati bar 2 slova.`;
        if (s.length > 50) return `${naziv} je predugačko.`;
        if (!/^[\p{L}][\p{L}\s'-]*$/u.test(s)) return `${naziv} sme da sadrži samo slova, razmak i crticu.`;
        return "";
    },

    korisnickoIme: v => {
        const s = String(v).trim();
        if (!s) return "Izaberi korisničko ime.";
        if (s.length < 3) return "Korisničko ime mora imati bar 3 znaka.";
        if (s.length > 30) return "Korisničko ime sme imati najviše 30 znakova.";
        if (!/^[A-Za-z0-9._-]+$/.test(s)) return "Dozvoljena su samo slova bez kvačica, brojevi, tačka, _ i -.";
        return "";
    },

    kod: v => /^\d{6}$/.test(String(v).trim()) ? "" : "Kod ima tačno 6 cifara.",
};

// ---------- predlog kad je domen emaila verovatno pogrešno ukucan ----------
// npr. gmial.com → gmail.com, tutamai.com → tutamail.com. Samo predlaže, ne blokira slanje.
const POZNATI_DOMENI = [
    "gmail.com", "googlemail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "msn.com",
    "icloud.com", "me.com", "tutamail.com", "tuta.com", "tuta.io", "tutanota.com", "keemail.me",
    "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.de", "gmx.net", "yandex.com", "mail.ru", "aol.com",
    "eunet.rs", "open.telekom.rs", "sbb.rs", "ptt.rs", "mts.rs", "beotel.rs", "orion.rs",
];

function rastojanje(a, b) {           // Levenštajn: koliko slova treba promeniti da a postane b
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
        for (let j = 1; j <= b.length; j++)
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
}

function predlogEmaila(v) {
    const s = String(v).trim().toLowerCase();
    const at = s.lastIndexOf("@");
    if (at < 1 || at === s.length - 1) return "";
    const ime = s.slice(0, at), domen = s.slice(at + 1);
    if (POZNATI_DOMENI.includes(domen)) return "";
    let najbolji = "", min = Infinity;
    for (const d of POZNATI_DOMENI) {
        const r = rastojanje(domen, d);
        if (r < min) { min = r; najbolji = d; }
    }
    const dozvoljeno = najbolji.length >= 8 ? 2 : 1;   // kratki domeni (pm.me, tuta.io) samo jedno slovo razlike
    return min > 0 && min <= dozvoljeno ? `${ime}@${najbolji}` : "";
}

function prikaziPredlogEmaila(el) {
    const kutija = el.parentElement;
    let p = kutija.querySelector(".polje-predlog");
    const predlog = predlogEmaila(el.value);
    if (!predlog) { if (p) p.hidden = true; return; }
    if (!p) {
        p = document.createElement("small");
        p.className = "polje-predlog";
        p.setAttribute("role", "status");
        kutija.appendChild(p);
    }
    p.innerHTML = "Da li si mislio <button type=\"button\"></button>?";
    const dugme = p.querySelector("button");
    dugme.textContent = predlog;
    dugme.addEventListener("click", () => {
        el.value = predlog;
        p.hidden = true;
        if (el.classList.contains("neispravno")) el.dispatchEvent(new Event("input"));
        el.focus();
    });
    p.hidden = false;
}

// ---------- prikaz greške ispod polja ----------
function prikaziGreskuPolja(el, poruka) {
    // za checkbox poruka ide ispod cele oznake (label), za ostala polja odmah ispod polja
    const sidro = el.type === "checkbox" ? (el.closest("label") || el) : el;
    let g = sidro.nextElementSibling?.classList.contains("polje-greska") ? sidro.nextElementSibling : null;
    if (!g) {
        g = document.createElement("small");
        g.className = "polje-greska";
        g.setAttribute("role", "alert");
        sidro.insertAdjacentElement("afterend", g);
    }
    g.textContent = poruka;
    g.hidden = !poruka;
    el.classList.toggle("neispravno", !!poruka);
    el.setAttribute("aria-invalid", poruka ? "true" : "false");
}

function proveriPolje(el, pravila) {
    const vrednost = el.type === "checkbox" ? el.checked : el.value;
    for (const pravilo of pravila) {
        const poruka = pravilo(vrednost, el);
        if (poruka) { prikaziGreskuPolja(el, poruka); return false; }
    }
    prikaziGreskuPolja(el, "");
    return true;
}

// Povezuje pravila sa poljima forme i vraća funkciju koja proveri celu formu.
function validacija(forma, polja) {
    forma.noValidate = true;
    const lista = polja.map(([sel, pravila]) => [typeof sel === "string" ? forma.querySelector(sel) : sel, pravila])
                       .filter(([el]) => el);

    for (const [el, pravila] of lista) {
        // provera kad korisnik napusti polje, a posle prve greške i dok kuca
        el.addEventListener("blur", () => { if (el.value || el.classList.contains("neispravno")) proveriPolje(el, pravila); });
        el.addEventListener(el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input", () => {
            if (el.classList.contains("neispravno")) proveriPolje(el, pravila);
        });
        if (pravila.includes(Pravila.email)) {
            el.addEventListener("blur", () => prikaziPredlogEmaila(el));
            el.addEventListener("input", () => { if (!predlogEmaila(el.value)) prikaziPredlogEmaila(el); });
        }
    }

    return () => {
        let prvoLose = null;
        for (const [el, pravila] of lista) {
            if (!proveriPolje(el, pravila) && !prvoLose) prvoLose = el;
            if (pravila.includes(Pravila.email) && predlogEmaila(el.value)) {
                prikaziPredlogEmaila(el);
                // prvi put zaustavi slanje da korisnik vidi predlog; ako ostavi kako jeste, drugi put prolazi
                if (el.dataset.predlogVidjen !== el.value && !prvoLose) prvoLose = el;
                el.dataset.predlogVidjen = el.value;
            }
        }
        prvoLose?.focus();
        return !prvoLose;
    };
}
