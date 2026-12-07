<div align="center">

# 🏃 Zajednica trkača: 40. Beogradski maraton

**Ne trči sam.** Forum na kome se beogradski trkači upoznaju, nalaze partnera za trening u svom kraju i zajedno se spremaju za jubilarni 40. Beogradski maraton (17–18. april 2027).

[![Sajt](https://img.shields.io/badge/sajt-www.bgmaratonforum.online-d62828?style=for-the-badge)](https://www.bgmaratonforum.online)
[![API](https://img.shields.io/badge/API-api.bgmaratonforum.online-1d3557?style=for-the-badge)](https://api.bgmaratonforum.online/boards)

![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy_2-D71F00?logo=sqlalchemy&logoColor=white)
![JavaScript](https://img.shields.io/badge/Vanilla_JS-F7DF1E?logo=javascript&logoColor=black)
![Render](https://img.shields.io/badge/Render-46E3B7?logo=render&logoColor=black)

</div>

---

## Sadržaj

- [O projektu](#o-projektu)
- [Funkcionalnosti](#funkcionalnosti)
- [Arhitektura](#arhitektura)
- [Tehnologije](#tehnologije)
- [Struktura projekta](#struktura-projekta)
- [Pokretanje lokalno](#pokretanje-lokalno)
- [Promenljive okruženja](#promenljive-okruženja)
- [API](#api)
- [Model podataka](#model-podataka)
- [Bezbednost](#bezbednost)
  - [Bezbednosni izveštaj](#bezbednosni-izveštaj)
- [Objava i automatsko ažuriranje](#objava-i-automatsko-ažuriranje)

---

## O projektu

Priprema za maraton traje mesecima, a trčati sam je teško: motivacija pada, tempo luta, a duge nedeljne ture su dosadne. Svi trkači zato imaju isti problem: **kako naći nekoga ko trči sličnim tempom, u istom delu grada, u isto vreme?**

Zajednica trkača rešava baš to:

1. Trkač popuni **anketu** sa opštinom, tempom, ciljem i terminima kada trči.
2. Pregleda ankete drugih trkača iz **svoje opštine** (svih 17 beogradskih opština ima svoj odeljak).
3. Pošalje **zahtev za zajednički trening**.
4. Kad druga strana prihvati, **oboje vide kontakt**. Pre toga kontakt nije javan nikome.

Uz to postoji i **opšta diskusija**: teme i komentari o opremi, ishrani, rutama i samoj trci.

---

## Funkcionalnosti

| | Funkcionalnost | Opis |
|---|---|---|
| 🔐 | **Registracija i prijava sa kodom na email** | Lozinka i 6-cifreni kod koji server šalje na email (dvostepena prijava). |
| 📋 | **Anketa za partnera** | Godine, pol, tempo (min/km), cilj, termini, kratak opis i privatan kontakt. Jedna anketa po korisniku. |
| 🗺️ | **Odeljci po opštinama** | 17 beogradskih opština, od Barajeva do Zvezdare, svaka sa svojim spiskom trkača. |
| 🤝 | **Zahtevi za trening** | Pošalji, prihvati, odbij ili povuci zahtev. Kontakt se otkriva tek posle prihvatanja. |
| 💬 | **Forum** | Teme i komentari u opštoj diskusiji. Svako može da menja i briše samo svoje objave. |
| 🛡️ | **Moderacija** | Uloge (korisnik, moderator, admin), prijava tuđeg sadržaja, brisanje, ban na 1/7/30 dana ili trajno, dnevnik moderacije i stranica **Administracija**. |
| ⏱️ | **Odbrojavanje do starta** | Početna strana broji dane, sate, minute i sekunde do maratona i prikazuje žive podatke iz foruma. |
| 👤 | **Moj nalog** | Pregled naloga, upravljanje anketom, brisanje naloga zajedno sa svim podacima. |

---

## Arhitektura

```mermaid
flowchart LR
    U([👤 Korisnik]) -->|HTTPS| F

    subgraph Loopia
        F["<b>Frontend</b><br/>www.bgmaratonforum.online<br/>HTML · CSS · JS"]
    end

    subgraph Render
        B["<b>Backend</b><br/>api.bgmaratonforum.online<br/>FastAPI + Uvicorn"]
        D[("<b>PostgreSQL</b><br/>bgmaraton-db")]
    end

    E["<b>EmailJS</b><br/>slanje koda"]

    F -->|fetch + Bearer token| B
    B -->|SQLAlchemy| D
    B -->|REST API| E
    E -->|email sa kodom| U
```

- **Frontend** je statički sajt bez build koraka i bez frameworka. Na Loopii ga služi Apache.
- **Backend** je FastAPI aplikacija koja pri pokretanju **sama pravi tabele** i ubacuje početne odeljke (opšta diskusija i 17 opština).
- **Verifikacioni kod** pravi i šalje **server** preko EmailJS REST API-ja. Tajni ključevi nikad ne stižu do browsera.
- `front/js/api.js` sam bira backend: na `localhost`-u koristi `http://localhost:8000`, a na domenu `https://api.bgmaratonforum.online`.

---

## Tehnologije

| Sloj | Tehnologija |
|---|---|
| Frontend | HTML5, CSS3, čist JavaScript (bez frameworka), Google Fonts (Barlow Condensed) |
| Backend | Python 3.13, FastAPI, Uvicorn, Pydantic 2 |
| Baza | PostgreSQL, SQLAlchemy 2 (ORM), psycopg 3 |
| Email | EmailJS (REST API sa servera) |
| Hosting | Loopia (frontend), Render (backend i baza) |
| CI/CD | GitHub Actions (FTP objava frontenda), Render Blueprint (backend) |

---

## Struktura projekta

```
hakaton/
├── front/                      # statički sajt
│   ├── index.html              # početna: hero, odbrojavanje, živi podaci
│   ├── zajednica.html          # forum: odeljci, ankete po opštinama, teme
│   ├── profil.html             # prijava i registracija (sa kodom na email)
│   ├── nalog.html              # moj nalog i moja anketa
│   ├── admin.html              # administracija (samo moderatori i admini)
│   ├── pravila.html            # pravila foruma (/pravila)
│   ├── css/style.css
│   └── js/
│       ├── api.js              # veza sa backendom, sesija, zajedničke funkcije
│       ├── pocetna.js          # odbrojavanje i podaci za početnu
│       ├── zajednica.js        # forum, ankete, zahtevi
│       ├── nalog.js            # stranica naloga
│       ├── admin.js            # prijave, korisnici i ban, dnevnik moderacije
│       └── validacija.js       # provera formi
│
├── back/                       # FastAPI backend
│   ├── main.py                 # aplikacija i sve rute
│   ├── models.py               # SQLAlchemy modeli (tabele)
│   ├── schemas.py              # Pydantic šeme (ulaz i izlaz API-ja)
│   ├── database.py             # konekcija na bazu
│   ├── posta.py                # slanje koda preko EmailJS-a
│   ├── zastita.py              # rate limit i ograničenje veličine zahteva
│   ├── requirements.txt
│   └── .env.example            # primer podešavanja
│
├── .github/workflows/
│   ├── deploy-front.yml        # automatska objava frontenda na Loopiu
│   └── budi-server.yml         # ping backenda na 5 min da Render ne zaspi
└── render.yaml                 # Render Blueprint: baza + backend
```

---

## Pokretanje lokalno

### Šta ti treba

- Python 3.12 ili noviji
- PostgreSQL (lokalno ili besplatna baza na internetu)
- Git

### 1. Kloniraj repozitorijum

```bash
git clone https://github.com/artemErmolin28/hzs9-domaci-principi.git
cd hzs9-domaci-principi
```

### 2. Napravi bazu

```bash
createdb hakaton
```

### 3. Pokreni backend

```bash
cd back
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
```

U `.env` upiši adresu baze. Za lokalni rad bez EmailJS-a stavi `DEV=1`: kod za prijavu će se tada ispisati u konzolu umesto da se pošalje mejlom.

```bash
uvicorn main:app --reload
```

Backend radi na **http://localhost:8000**, a uz `DEV=1` interaktivna dokumentacija API-ja je na **http://localhost:8000/docs**.

### 4. Pokreni frontend

U drugom terminalu:

```bash
cd front
python3 -m http.server 3000
```

Otvori **http://localhost:3000**. Može i preko VS Code ekstenzije *Live Server*: backend prihvata zahteve sa `localhost`-a na bilo kom portu.

---

## Promenljive okruženja

Sve se podešavaju u `back/.env` lokalno, odnosno u **Environment** na Renderu.

| Promenljiva | Obavezna | Opis |
|---|:---:|---|
| `DATABASE_URL` | ✅ | Adresa PostgreSQL baze, `postgresql://korisnik:lozinka@host:port/baza` |
| `CORS_ORIGINS` | | Sajtovi koji smeju da zovu API, odvojeni zarezom. Podrazumevano `https://bgmaratonforum.online,https://www.bgmaratonforum.online` |
| `EMAILJS_SERVICE_ID` | ✅* | ID EmailJS servisa |
| `EMAILJS_TEMPLATE_ID` | ✅* | ID šablona (parametri: `email`, `to_name`, `passcode`) |
| `EMAILJS_PUBLIC_KEY` | ✅* | Javni ključ EmailJS naloga |
| `EMAILJS_PRIVATE_KEY` | ✅* | Privatni ključ, **tajna**, nikad u kodu ni na GitHubu |
| `ADMIN_EMAILS` | | Emailovi naloga koji su **admini** foruma, odvojeni zarezom. Admin se postavlja samo ovde, nikad sa sajta |
| `BROJ_PROKSIJA` | | Koliko proxy-ja stoji ispred backend-a (Render: `1`, lokalno `0`). IP za limite se uzima kao N-ta adresa **s desna** iz `X-Forwarded-For` |
| `MAX_MEJLOVA_DNEVNO` | | Najviše emailova sa kodom dnevno za ceo sajt (čuva EmailJS kvotu). Podrazumevano `300` |
| `DEV` | | `1` = kod se ispisuje u konzolu umesto slanja. **Samo lokalno.** |

\* Obavezno na produkciji. Lokalno može da se zameni sa `DEV=1`.

---

## API

Kompletna interaktivna dokumentacija (Swagger) dostupna je lokalno na **http://localhost:8000/docs** (uz `DEV=1`). Na produkciji je isključena, da ne bi otkrivala spisak ruta.

Rute označene sa 🔒 traže zaglavlje `Authorization: Bearer <token>`.

<details>
<summary><b>Prijava i nalog</b></summary>

| Metoda | Ruta | Opis |
|---|---|---|
| `POST` | `/auth/registracija` | Pravi nepotvrđen nalog i šalje kod na email |
| `POST` | `/auth/prijava` | Proverava lozinku i šalje kod na email |
| `POST` | `/auth/potvrdi` | Proverava kod i vraća token sesije |
| `POST` | `/auth/kod-ponovo` | Šalje novi kod, samo dok prethodni još važi |
| `POST` | `/auth/odjava` | Poništava trenutnu sesiju |
| `GET` | `/auth/ja` 🔒 | Podaci prijavljenog korisnika |
| `DELETE` | `/auth/ja` 🔒 | Briše nalog i sve njegove podatke |

</details>

<details>
<summary><b>Forum</b></summary>

| Metoda | Ruta | Opis |
|---|---|---|
| `GET` | `/boards` | Svi odeljci (opšta diskusija i opštine) |
| `GET` | `/boards/{id}/posts` | Teme u odeljku |
| `POST` | `/posts` 🔒 | Nova tema |
| `GET` | `/posts/{id}` | Tema sa komentarima |
| `PUT` | `/posts/{id}` 🔒 | Izmena svoje teme |
| `DELETE` | `/posts/{id}` 🔒 | Brisanje svoje teme |
| `POST` | `/posts/{id}/comments` 🔒 | Novi komentar |
| `DELETE` | `/comments/{id}` 🔒 | Brisanje svog komentara |

</details>

<details>
<summary><b>Ankete i zahtevi za trening</b></summary>

| Metoda | Ruta | Opis |
|---|---|---|
| `GET` | `/ankete` | Javne ankete (bez kontakta) |
| `GET` | `/ankete/moja` 🔒 | Moja anketa |
| `PUT` | `/ankete/moja` 🔒 | Pravljenje ili izmena moje ankete |
| `DELETE` | `/ankete/moja` 🔒 | Brisanje moje ankete |
| `POST` | `/zahtevi` 🔒 | Slanje zahteva za trening |
| `GET` | `/zahtevi` 🔒 | Primljeni i poslati zahtevi |
| `GET` | `/zahtevi/broj` 🔒 | Broj zahteva na čekanju |
| `POST` | `/zahtevi/{id}/prihvati` 🔒 | Prihvatanje, posle čega oboje vide kontakt |
| `POST` | `/zahtevi/{id}/odbij` 🔒 | Odbijanje zahteva |
| `DELETE` | `/zahtevi/{id}` 🔒 | Povlačenje poslatog zahteva |
| `POST` | `/prijave` 🔒 | Prijava tuđe teme, komentara ili ankete adminima |
| `GET` | `/admin/prijave` 🛡️ | Prijave (`?status=otvorena\|obrisano\|odbacena\|sve`) |
| `POST` | `/admin/prijave/{id}/obrisi` 🛡️ | Briše prijavljeni sadržaj i zatvara sve prijave za njega |
| `POST` | `/admin/prijave/{id}/odbaci` 🛡️ | Odbacuje prijavu |
| `DELETE` | `/admin/ankete/{id}` 🛡️ | Uklanja tuđu anketu |
| `GET` | `/admin/korisnici` 🛡️ | Pretraga korisnika (`?q=`, `?samo_banovani=true`) |
| `POST` | `/admin/korisnici/{id}/ban` 🛡️ | Ban na `dana` dana ili trajno (`dana: null`), uz razlog |
| `DELETE` | `/admin/korisnici/{id}/ban` 🛡️ | Skidanje bana |
| `PUT` | `/admin/korisnici/{id}/uloga` 👑 | Postavljanje ili uklanjanje moderatora (samo admin) |
| `GET` | `/admin/dnevnik` 🛡️ | Dnevnik moderacije |

🔒 = prijavljen korisnik • 🛡️ = moderator ili admin • 👑 = samo admin. `DELETE /posts/{id}` i `DELETE /comments/{id}` moderator sme i za tuđe objave.

</details>

### Tok prijave

```mermaid
sequenceDiagram
    actor K as Korisnik
    participant F as Frontend
    participant B as Backend
    participant E as EmailJS

    K->>F: email + lozinka
    F->>B: POST /auth/prijava
    B->>B: provera lozinke (PBKDF2)
    B->>E: 6-cifreni kod
    E-->>K: email sa kodom
    K->>F: unosi kod
    F->>B: POST /auth/potvrdi
    B-->>F: token sesije
    F->>B: dalji zahtevi sa Authorization: Bearer token
```

---

## Model podataka

```mermaid
erDiagram
    USERS ||--o{ SESIJE : ima
    USERS ||--o| KODOVI : "čeka potvrdu"
    USERS ||--o| ANKETE : popunjava
    USERS ||--o{ POSTS : piše
    USERS ||--o{ COMMENTS : komentariše
    USERS ||--o{ ZAHTEVI : "šalje / prima"
    BOARDS ||--o{ BOARDS : "pododeljci (opštine)"
    BOARDS ||--o{ POSTS : sadrži
    BOARDS ||--o{ ANKETE : "opština"
    POSTS ||--o{ COMMENTS : ima
    ANKETE ||--o{ ZAHTEVI : povod
    USERS ||--o{ PRIJAVE : "prijavljuje / prijavljen"
```

| Tabela | Šta čuva |
|---|---|
| `users` | Nalozi: korisničko ime, ime, email, heš lozinke, da li je email potvrđen |
| `sesije` | Heševi tokena aktivnih sesija |
| `kodovi` | Heš trenutnog verifikacionog koda, rok važenja, broj pokušaja |
| `boards` | Odeljci: opšta diskusija i "Traženje partnera" sa 17 opština kao pododeljcima |
| `posts`, `comments` | Teme i komentari na forumu |
| `ankete` | Anketa za partnera (kontakt je privatan i nikad se ne vraća u javnom spisku) |
| `zahtevi` | Zahtevi za trening sa statusom `ceka`, `prihvacen` ili `odbijen` |
| `prijave` | Prijave sadržaja: tip, kratak pregled, razlog, status `otvorena`, `obrisano` ili `odbacena` |
| `mod_dnevnik` | Dnevnik moderacije: ko je šta obrisao, banovao ili kome promenio ulogu |

Uz to `users` ima `uloga` (`korisnik`, `moderator`, `admin`), `banovan_do` i `ban_razlog`.

Brisanje naloga kaskadno briše njegove sesije, anketu, teme i komentare (`ON DELETE CASCADE`).

---

## Bezbednost

| Mera | Kako |
|---|---|
| **Lozinke** | PBKDF2-SHA256, 600 000 iteracija (preporuka OWASP-a), nasumična so po korisniku. Stari heševi se automatski prepisuju pri prijavi |
| **Dvostepena prijava** | 6-cifreni kod na email, važi 10 minuta, najviše 5 pokušaja po unosu lozinke („pošalji ponovo“ ne vraća pokušaje), novi kod najranije posle 60 s. Istekli kodovi se brišu |
| **Tokeni** | 256-bitni nasumični tokeni. U bazi se čuva samo njihov SHA-256 heš. Prijava ističe posle 30 dana |
| **Poređenje** | `hmac.compare_digest` za lozinke i kodove (otporno na timing napade) |
| **Rate limit** | Ograničen broj registracija, prijava i potvrda po IP adresi i po nalogu. IP se čita s desna iz `X-Forwarded-For`, pa se ne može lažirati |
| **Slanje emailova** | Najviše 5 kodova na istu adresu za sat vremena i dnevni limit za ceo sajt — zaštita od zatrpavanja tuđeg sandučeta i trošenja EmailJS kvote |
| **Veličina zahteva** | Telo zahteva veće od 64 KB se odbija (413), i kada zahtev nema `Content-Length` |
| **Provera unosa** | Pravila za ime i lozinku važe i na serveru, ne samo u pregledaču |
| **Bez odavanja naloga** | Registracija i prijava odgovaraju isto bez obzira na to da li email već ima nalog, i traju jednako dugo |
| **Zaglavlja** | Content-Security-Policy (bez inline JS-a), zabrana uokviravanja (`X-Frame-Options`), `nosniff`, HSTS |
| **CORS** | API prihvata zahteve samo sa domena sajta i sa `localhost`-a |
| **Privatnost kontakta** | Kontakt iz ankete vidi samo trkač čiji je zahtev prihvaćen |
| **Vlasništvo** | Korisnik se uvek uzima iz tokena, nikad iz tela zahteva. Menjati se mogu samo svoje objave |
| **Tajne** | `.env` je u `.gitignore`. EmailJS privatni ključ postoji samo na serveru |
| **Uloge** | Admini se određuju samo listom `ADMIN_EMAILS` na serveru. Moderatore postavlja admin. Uloga se proverava na serveru na svakoj ruti moderacije |
| **Ban** | Banovan korisnik se odmah odjavljuje sa svih uređaja, ne može da se prijavi, a njegova anketa se ne prikazuje. Moderator ne može da banuje admina ni drugog moderatora |

### Bezbednosni izveštaj

Kod je prošao bezbednosnu proveru (statička analiza, commit `f25dd98`). Ceo izveštaj: **[SECURITY_REPORT.md](SECURITY_REPORT.md)**. Nije nađen nijedan kritičan ni visok problem, a **svi nalazi su rešeni**:

| ID | Ozbiljnost | Nalaz | Kako je rešeno |
|---|---|---|---|
| F-1 | Srednja | Jedan klijent može da potroši dnevni limit mejlova za ceo sajt | Registracija ima svoj, manji limit mejlova i najviše 5 pokušaja na sat po IP adresi, pa prijava postojećih korisnika uvek radi |
| F-2 | Srednja | Veza sa MariaDB bazom bez TLS-a | MariaDB se više ne koristi. Baza je na Render PostgreSQL-u, a backend joj pristupa preko interne mreže Rendera |
| F-3 | Srednja | Prijava nikad ne ističe | Prijava ističe posle 30 dana. Istekle sesije se brišu |
| F-4 | Niska | Tuđi nalog može da se zaključa pogrešnim pokušajima | Limit se broji po kombinaciji email + IP adresa, uz visoku gornju granicu po nalogu |
| F-5 | Niska | Nema limita za teme i komentare | Najviše 5 tema i 30 komentara na sat po korisniku. Lista tema je ograničena |
| F-6 | Niska | Limit veličine se preskače bez `Content-Length` | Limit sada sprovodi sam FastAPI (`max_body_size`), za svaki zahtev |
| F-7 | Niska | Registracija i prijava odaju koji emailovi imaju nalog | Isti odgovor u oba slučaja. Prijava proverava lažni heš kada nalog ne postoji, pa traje jednako dugo |
| F-8 | Niska | Pravila za ime i lozinku samo u pregledaču | Ista pravila proverava i server (Pydantic validatori) |
| F-9 | Niska | U repozitorijumu su podaci produkcione baze | Skripta za prebacivanje baze pita adresu, bazu i korisnika pri pokretanju. Ništa nije upisano u kod |
| F-10 | Informativna | Malo iteracija za heširanje lozinki | 600 000 iteracija. Postojeće lozinke se prepisuju pri sledećoj prijavi |
| F-11 | Informativna | Nema CSP-a ni zaštite od uokviravanja; API dokumentacija je javna | CSP i zaštitna zaglavlja u `.htaccess`, sav JS premešten u fajlove. `/docs` radi samo lokalno |

---

## Objava i automatsko ažuriranje

Svaki `git push` na granu **`main`** sam objavljuje novu verziju, bez ikakvog ručnog koraka.

```mermaid
flowchart LR
    G[git push na main] --> A{Šta je promenjeno?}
    A -->|front/| GA[GitHub Actions] -->|FTPS| L[Loopia<br/>www.bgmaratonforum.online]
    A -->|back/ ili render.yaml| R[Render] -->|build + restart| API[api.bgmaratonforum.online]
```

### Frontend → Loopia

Workflow [`.github/workflows/deploy-front.yml`](.github/workflows/deploy-front.yml) šalje folder `front/` na Loopia hosting preko šifrovanog FTP-a (`lftp`).

Potrebne tajne u **GitHub → Settings → Secrets and variables → Actions**:

| Tajna | Vrednost |
|---|---|
| `FTP_SERVER` | adresa Loopia FTP servera |
| `FTP_USERNAME` | FTP korisničko ime |
| `FTP_PASSWORD` | FTP lozinka |

Objava može i ručno: **Actions → Objava frontenda na Loopiu → Run workflow**.

### Backend i baza → Render

[`render.yaml`](render.yaml) je Render Blueprint koji opisuje PostgreSQL bazu i web servis i povezuje ih (`DATABASE_URL`). Za prebacivanje podataka između Render baze i MariaDB-a (npr. Loopia) postoji skripta [`back/prebaci_bazu.py`](back/prebaci_bazu.py). Prvo podešavanje: **Render → New → Blueprint → izaberi repozitorijum → Apply**. Posle toga Render sam objavljuje svaki push na `main`.

> **Napomena o besplatnom planu:** backend se uspavljuje posle 15 minuta bez posetilaca, pa prvi zahtev posle toga traje do ~50 s. Besplatna baza na Renderu traje 30 dana.

---

<div align="center">

Napravljeno za trkače, sa ❤️ i mnogo kilometara.

**[www.bgmaratonforum.online](https://www.bgmaratonforum.online)**

</div>
