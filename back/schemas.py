from datetime import datetime, timezone
from typing import Annotated, Literal
import re
from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator, model_validator

# Vremena iz baze su u UTC-u bez oznake zone; u JSON idu sa +00:00, pa ih browser tačno prevede.
Vreme = Annotated[datetime, PlainSerializer(
    lambda d: (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).isoformat(), return_type=str)]

class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)

# ---------- korisnici i prijava ----------
class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9._-]+$")
    ime: str = Field(min_length=2, max_length=50)
    email: str = Field(max_length=100, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=8, max_length=200)

    # ista pravila kao u browseru (validacija.js); ime ide u mejl, pa sme samo slova, razmak, ' i -
    @field_validator("ime")
    @classmethod
    def samo_slova(cls, v: str) -> str:
        if not re.fullmatch(r"[^\W\d_](?:[^\W\d_]|[ '-])*", v.strip()):
            raise ValueError("Ime sme da sadrži samo slova, razmak i crticu")
        return v

    @field_validator("password")
    @classmethod
    def slovo_i_broj(cls, v: str) -> str:
        if not (re.search(r"[^\W\d_]", v) and re.search(r"\d", v)):
            raise ValueError("Lozinka mora da sadrži bar jedno slovo i jedan broj")
        return v

    @field_validator("email")
    @classmethod
    def mala_slova(cls, v: str) -> str:
        return v.strip().lower()

class Login(BaseModel):
    email: str = Field(max_length=100)
    password: str = Field(max_length=200)

class EmailIn(BaseModel):
    email: str = Field(max_length=100)

class Potvrda(BaseModel):
    email: str = Field(max_length=100)
    kod: str = Field(pattern=r"^\s*\d{6}\s*$")

class KodPoslat(BaseModel):
    """Odgovor na prijavu/registraciju: kod je poslat, token stiže tek posle /auth/potvrdi."""
    email: str

class UserOut(Out):
    """Javni podaci: vide ih svi na forumu (uloga: korisnik | moderator | admin)."""
    id: int
    username: str
    uloga: str = "korisnik"

class Ja(UserOut):
    """Podaci za vlasnika naloga."""
    ime: str
    email: str

class TokenOut(BaseModel):
    token: str
    korisnik: Ja

# ---------- odeljci, teme, komentari ----------
class BoardOut(Out):
    id: int
    name: str
    kind: str
    children: list["BoardOut"] = []

MAX_TEMA, MAX_KOMENTAR = 10_000, 2_000

class PostCreate(BaseModel):
    title: str = Field(min_length=3, max_length=150)
    body: str = Field(min_length=1, max_length=MAX_TEMA)
    board_id: int

class PostUpdate(BaseModel):
    title: str = Field(min_length=3, max_length=150)
    body: str = Field(min_length=1, max_length=MAX_TEMA)

class CommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=MAX_KOMENTAR)

class CommentOut(Out):
    id: int
    body: str
    created_at: Vreme
    author: UserOut

class PostOut(Out):
    id: int
    title: str
    body: str
    created_at: Vreme
    board_id: int
    author: UserOut
    broj_komentara: int = 0

class PostDetail(PostOut):
    comments: list[CommentOut]

# ---------- ankete ----------
Pol = Literal["muški", "ženski", "ne navodim"]
Cilj = Literal["10K", "polumaraton", "maraton", "rekreativno"]
Termin = Literal["jutro", "popodne", "veče", "vikend"]
KontaktTip = Literal["telefon", "instagram", "telegram"]

class AnketaIn(BaseModel):
    board_id: int
    age: int = Field(ge=14, le=90)
    gender: Pol
    pace_sec_per_km: int = Field(ge=150, le=720)
    cilj: Cilj
    termini: list[Termin] = Field(default=[], max_length=4)
    about: str = Field(default="", max_length=1000)
    kontakt_tip: KontaktTip
    kontakt: str = Field(min_length=3, max_length=100)
    aktivna: bool = True

    @field_validator("termini")
    @classmethod
    def bez_duplikata(cls, v: list[str]) -> list[str]:
        return list(dict.fromkeys(v))

    @model_validator(mode="after")
    def proveri_kontakt(self):
        k = self.kontakt.strip()
        if self.kontakt_tip == "telefon":
            if not re.fullmatch(r"\+?[0-9 ()/-]{6,20}", k):
                raise ValueError("Neispravan broj telefona")
        else:
            k = "@" + k.lstrip("@")
            dozvoljeno = r"@[A-Za-z0-9._]{1,30}" if self.kontakt_tip == "instagram" else r"@[A-Za-z0-9_]{5,32}"
            if not re.fullmatch(dozvoljeno, k):
                raise ValueError(f"Neispravno {self.kontakt_tip} korisničko ime")
        self.kontakt = k
        return self

class AnketaOut(Out):
    """Javni prikaz ankete — BEZ kontakta."""
    id: int
    board_id: int
    opstina: str
    age: int
    gender: str
    pace_sec_per_km: int
    cilj: str
    termini: list[str]
    about: str
    created_at: Vreme
    updated_at: Vreme
    author: UserOut

class AnketaMoja(AnketaOut):
    """Vlasnik vidi i svoj kontakt i da li je anketa aktivna."""
    kontakt_tip: str
    kontakt: str
    aktivna: bool

# ---------- zahtevi za trening ----------
class ZahtevIn(BaseModel):
    anketa_id: int
    poruka: str = Field(min_length=1, max_length=500)

class Kontakt(BaseModel):
    tip: str
    vrednost: str

class ZahtevOut(BaseModel):
    id: int
    smer: Literal["primljen", "poslat"]
    status: Literal["ceka", "prihvacen", "odbijen", "bez_odgovora"]  # pošiljalac odbijen vidi kao "bez_odgovora"
    poruka: str
    created_at: Vreme
    odgovoreno_at: Vreme | None
    drugi: UserOut                    # druga osoba u zahtevu
    anketa: AnketaOut | None          # njena anketa (javni podaci)
    kontakt: Kontakt | None = None    # samo kad je zahtev prihvaćen

class ZahteviOut(BaseModel):
    primljeni: list[ZahtevOut]
    poslati: list[ZahtevOut]
    partneri: list[ZahtevOut]


# ---------- moderacija ----------
TipPrijave = Literal["tema", "komentar", "anketa"]

class PrijavaIn(BaseModel):
    tip: TipPrijave
    objekat_id: int
    razlog: str = Field(min_length=3, max_length=500)

class PrijavaOut(Out):
    id: int
    tip: str
    objekat_id: int
    tema_id: int | None
    pregled: str
    razlog: str
    status: str
    created_at: Vreme
    reseno_at: Vreme | None
    prijavio: UserOut | None
    autor: UserOut | None

class KorisnikAdmin(Out):
    """Korisnik kako ga vidi moderator: sa emailom i stanjem zabrane."""
    id: int
    username: str
    ime: str
    email: str
    uloga: str
    created_at: Vreme
    banovan_do: Vreme | None
    ban_razlog: str | None
    banovan: bool = False
    broj_tema: int = 0
    broj_komentara: int = 0

class BanIn(BaseModel):
    dana: int | None = Field(default=None, ge=1, le=3650)   # None = trajno
    razlog: str = Field(min_length=3, max_length=300)

class UlogaIn(BaseModel):
    uloga: Literal["korisnik", "moderator"]

class ModAkcijaOut(Out):
    id: int
    moderator: str
    akcija: str
    korisnik: str | None
    opis: str
    created_at: Vreme
