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
    obavezno: naziv => v => String(v).trim() ? "" : `${naziv} je obavezno polje.`,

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

    telefon: v => {
        const s = String(v).trim();
        if (!s) return "Upiši broj telefona.";
        if (!/^\+?[\d\s()/-]+$/.test(s)) return "Telefon sme da sadrži samo brojeve, razmake i znak + na početku.";
        const cifre = s.replace(/\D/g, "").length;
        if (cifre < 8 || cifre > 15) return "Broj telefona treba da ima od 8 do 15 cifara.";
        return "";
    },

    // Godine na dan trke (17. april 2027): od 14 do 90.
    datumRodjenja: v => {
        if (!v) return "Izaberi datum rođenja.";
        const d = new Date(v);
        if (isNaN(d)) return "Datum nije ispravan.";
        if (d > new Date()) return "Datum rođenja ne može biti u budućnosti.";
        const trka = new Date("2027-04-17");
        let god = trka.getFullYear() - d.getFullYear();
        if (trka < new Date(trka.getFullYear(), d.getMonth(), d.getDate())) god--;
        if (god < 14) return "Na dan trke moraš imati najmanje 14 godina.";
        if (god > 90) return "Proveri datum rođenja.";
        return "";
    },

    kod: v => /^\d{6}$/.test(String(v).trim()) ? "" : "Kod ima tačno 6 cifara.",

    izbor: naziv => v => v ? "" : `Izaberi ${naziv}.`,

    stiklirano: poruka => v => v ? "" : poruka,
};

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
    }

    return () => {
        let prvoLose = null;
        for (const [el, pravila] of lista) {
            if (!proveriPolje(el, pravila) && !prvoLose) prvoLose = el;
        }
        prvoLose?.focus();
        return !prvoLose;
    };
}
