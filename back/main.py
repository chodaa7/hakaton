import hashlib, hmac, os, secrets
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from fastapi import FastAPI, Depends, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import and_, func, or_, text
from sqlalchemy.orm import Session
from sqlalchemy.exc import DataError
from fastapi.responses import JSONResponse
from database import Base, engine, get_db, SessionLocal
import models, schemas, posta, zastita

DISTRICTS = ["Barajevo", "Čukarica", "Grocka", "Lazarevac", "Mladenovac",
    "Novi Beograd", "Obrenovac", "Palilula", "Rakovica", "Savski venac",
    "Sopot", "Stari grad", "Surčin", "Voždovac", "Vračar", "Zemun", "Zvezdara"]

Base.metadata.create_all(engine)
# Baze napravljene pre verifikacije emaila nemaju kolonu "verifikovan" — dodaj je
# (postojeći nalozi se smatraju potvrđenim). create_all ne menja postojeće tabele.
with engine.begin() as conn:
    conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS verifikovan BOOLEAN NOT NULL DEFAULT TRUE"))
    # moderacija: uloga i zabrana (ban) — postojeći nalozi postaju obični korisnici
    conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS uloga VARCHAR(20) NOT NULL DEFAULT 'korisnik'"))
    conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS banovan_do TIMESTAMP"))
    conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS ban_razlog VARCHAR(300)"))
    # istekli verifikacioni kodovi su bezvredni — počisti ih (ranije su ostajali zauvek)
    conn.execute(text("DELETE FROM kodovi WHERE istice <= now()"))
    # sesije starije od 30 dana (SESIJA_TRAJE) ne važe — počisti ih
    conn.execute(text("DELETE FROM sesije WHERE created_at < :g"),
                 {"g": datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=30)})

def seed():
    with SessionLocal() as db:
        if db.query(models.Board).first():
            # Na Loopii (latin1) su č/ć/đ postali „?“ (npr. „?ukarica“); ime se vraća iz spiska opština.
            for b in db.query(models.Board).filter(models.Board.name.contains("?")):
                b.name = next((d for d in DISTRICTS if len(d) == len(b.name)
                               and all(x in ("?", y) for x, y in zip(b.name, d))), b.name)
            db.commit()
            return
        db.add(models.Board(name="Opšta diskusija", kind="general"))
        partners = models.Board(name="Traženje partnera za trening", kind="partners")
        partners.children = [models.Board(name=d, kind="partners") for d in DISTRICTS]
        db.add(partners)
        db.commit()

seed()

# ---------- admini ----------
# Admini se određuju SAMO listom emailova na serveru (ADMIN_EMAILS u .env / na Renderu),
# nikad sa sajta. Ko se skloni sa liste, pri sledećem pokretanju opet je običan korisnik.
ADMIN_EMAILS = {e.strip().lower() for e in os.getenv("ADMIN_EMAILS", "").split(",") if e.strip()}

def postavi_admine():
    with SessionLocal() as db:
        U = models.User
        db.query(U).filter(U.uloga == "admin", ~func.lower(U.email).in_(list(ADMIN_EMAILS) or [""])) \
          .update({U.uloga: "korisnik"}, synchronize_session=False)
        if ADMIN_EMAILS:
            db.query(U).filter(func.lower(U.email).in_(list(ADMIN_EMAILS))) \
              .update({U.uloga: "admin"}, synchronize_session=False)
        db.commit()

postavi_admine()

# /docs i /openapi.json samo lokalno (DEV=1), ne na sajtu
app = FastAPI(max_body_size=zastita.MAX_VELICINA_ZAHTEVA,   # broji stvarne bajtove, i bez Content-Length
              **({} if os.getenv("DEV") == "1" else {"docs_url": None, "redoc_url": None, "openapi_url": None}))

# CORS: API sme da zove samo naš sajt (+ localhost za razvoj). Lista domena iz .env.
CORS_ORIGINS = [o.strip() for o in os.getenv(
    "CORS_ORIGINS", "https://bgmaratonforum.online,https://www.bgmaratonforum.online").split(",") if o.strip()]
# Vrednost koju baza ne prima (npr. ID veći od najvećeg celog broja) je greška u zahtevu, ne na serveru.
@app.exception_handler(DataError)
def neispravan_podatak(request: Request, e: DataError):
    return JSONResponse({"detail": "Neispravan podatak u zahtevu"}, status_code=400)

app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS,
                   allow_origin_regex=r"^http://(localhost|127\.0\.0\.1)(:\d+)?$",
                   allow_methods=["GET", "POST", "PUT", "DELETE"],
                   allow_headers=["Authorization", "Content-Type"])

# ---------- lozinke i tokeni ----------
# Format: pbkdf2_sha256$<iteracija>$<salt>$<heš>. Stari format „salt:heš“ je 200 000 iteracija
# i prepisuje se novim pri sledećoj uspešnoj prijavi (zastarela_lozinka).
ITERACIJE = 600_000   # OWASP preporuka za PBKDF2-HMAC-SHA256

def hash_password(p: str) -> str:
    salt = os.urandom(16)
    h = hashlib.pbkdf2_hmac("sha256", p.encode(), salt, ITERACIJE)
    return f"pbkdf2_sha256${ITERACIJE}${salt.hex()}${h.hex()}"

def check_password(p: str, stored: str) -> bool:
    if stored.startswith("pbkdf2_sha256$"):
        _, n, salt, h = stored.split("$")
    else:
        (salt, h), n = stored.split(":"), 200_000
    novo = hashlib.pbkdf2_hmac("sha256", p.encode(), bytes.fromhex(salt), int(n))
    return hmac.compare_digest(novo.hex(), h)

def zastarela_lozinka(stored: str) -> bool:
    return not stored.startswith(f"pbkdf2_sha256${ITERACIJE}$")

# Kad nalog ne postoji, lozinka se ipak proverava (protiv ovog heša), da vreme odgovora ne oda ko ima nalog.
LAZNI_HES = hash_password(secrets.token_hex(16))

def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()

def new_session(db: Session, user: models.User) -> schemas.TokenOut:
    token = secrets.token_urlsafe(32)
    db.add(models.Sesija(token_hash=token_hash(token), user_id=user.id))
    db.commit()
    return schemas.TokenOut(token=token, korisnik=schemas.Ja.model_validate(user))

bearer = HTTPBearer(auto_error=False)

# ---------- zabrana (ban) ----------
TRAJNO = datetime(9999, 12, 31)
BG = ZoneInfo("Europe/Belgrade")
sad = lambda: datetime.now(timezone.utc).replace(tzinfo=None)   # UTC, kao u bazi
SESIJA_TRAJE = timedelta(days=30)   # posle toga se mora ponovo prijaviti (lozinka + kod)

def je_banovan(user: models.User) -> bool:
    return user.banovan_do is not None and user.banovan_do > sad()

def greska_ban(user: models.User) -> HTTPException:
    do = "trajno" if user.banovan_do >= TRAJNO else \
        "do " + user.banovan_do.replace(tzinfo=timezone.utc).astimezone(BG).strftime("%d.%m.%Y. u %H:%M")
    return HTTPException(403, {"kod": "banovan",
                               "poruka": f"Nalog je blokiran {do}. Razlog: {user.ban_razlog or 'kršenje pravila foruma'}. Pravila: www.bgmaratonforum.online/pravila"})

def current_user(cred: HTTPAuthorizationCredentials | None = Depends(bearer),
                 db: Session = Depends(get_db)) -> models.User:
    """Zavisnost za sve rute koje traže prijavu: korisnik se uzima iz tokena, ne iz tela zahteva."""
    if cred is None:
        raise HTTPException(401, "Potrebna je prijava")
    sesija = db.get(models.Sesija, token_hash(cred.credentials))
    if sesija is not None and sesija.created_at < sad() - SESIJA_TRAJE:
        db.delete(sesija); db.commit(); sesija = None
    if sesija is None:
        raise HTTPException(401, "Sesija je istekla, prijavi se ponovo")
    if je_banovan(sesija.user):
        raise greska_ban(sesija.user)
    return sesija.user

def je_mod(user: models.User) -> bool:
    return user.uloga in ("moderator", "admin")

def moderator(user: models.User = Depends(current_user)) -> models.User:
    """Zavisnost za rute moderacije: samo moderator ili admin."""
    if not je_mod(user):
        raise HTTPException(403, "Samo za moderatore i admine")
    return user

def admin(user: models.User = Depends(current_user)) -> models.User:
    if user.uloga != "admin":
        raise HTTPException(403, "Samo za admine")
    return user

# ---------- pomoćne ----------
def get_or_404(db, model, id):
    obj = db.get(model, id)
    if not obj:
        raise HTTPException(404, f"{model.__name__} ne postoji")
    return obj

def check_board(db, board_id, kind):
    board = get_or_404(db, models.Board, board_id)
    if board.kind != kind:
        raise HTTPException(400, f"Ovaj odeljak nije tipa '{kind}'")
    return board

def check_owner(obj, user: models.User):
    if obj.user_id != user.id:
        raise HTTPException(403, "Možeš da menjaš samo svoje objave")

def check_owner_ili_mod(obj, user: models.User):
    """Brisanje: svoje sme svako, tuđe samo moderator ili admin."""
    if obj.user_id != user.id and not je_mod(user):
        raise HTTPException(403, "Možeš da brišeš samo svoje objave")

# ---------- verifikacioni kod (šalje ga server, proverava ga server) ----------
KOD_VAZI_MIN = 10          # kod važi 10 minuta
KOD_MAX_POKUSAJA = 5       # posle 5 pogrešnih unosa kod se poništava
KOD_PAUZA_S = 60           # novi kod najranije posle 60 s
# Ograničenje slanja emailova — brani tuđe sanduče od zatrpavanja i EmailJS kvotu od trošenja
# (kad kvota nestane, niko ne može da se prijavi, jer prijava traži kod sa emaila).
MEJL_PO_ADRESI = 5                                              # kodova na istu adresu za sat vremena
MEJL_DNEVNO = int(os.getenv("MAX_MEJLOVA_DNEVNO") or 300)       # ukupno za ceo sajt za 24 h
# Registracije imaju svoj, manji budžet: lažne registracije ne smeju da potroše mejlove za prijavu.
MEJL_REG_DNEVNO = max(1, MEJL_DNEVNO // 3)

def kod_hash(user_id: int, kod: str) -> str:
    return hashlib.sha256(f"{user_id}:{kod}".encode()).hexdigest()

def posalji_novi_kod(db: Session, user: models.User, *, posle_lozinke: bool,
                     registracija: bool = False) -> schemas.KodPoslat:
    """Šalje novi kod na email korisnika.

    Brojač pogrešnih unosa vraća se na 0 SAMO posle tačne lozinke (prijava, registracija).
    „Pošalji ponovo“ ga ne dira: inače bi neko ko zna samo email pogađao 4 koda, tražio novi
    i ponavljao to u nedogled — prijava bez lozinke.
    """
    K = models.Kod
    if db.query(K).filter(K.user_id == user.id,
                          K.created_at > sad() - timedelta(seconds=KOD_PAUZA_S)).first():
        raise HTTPException(429, "Kod je upravo poslat. Novi možeš da tražiš za minut.")
    # Po adresi, ne po nalogu: ponovna registracija sa istim emailom pravi nov nalog (nov user_id),
    # pa pauza iznad tada ne važi.
    zastita.ogranici(f"mejl:{user.email.lower()}", MEJL_PO_ADRESI, 3600,
                     "Na ovu adresu je poslato previše kodova. Pokušaj ponovo kasnije")
    zastita.ogranici("mejl:reg" if registracija else "mejl:svi",
                     MEJL_REG_DNEVNO if registracija else MEJL_DNEVNO, 86400,
                     "Server je danas poslao previše emailova. Pokušaj ponovo sutra")
    kod = f"{secrets.randbelow(1_000_000):06d}"
    rec = db.get(K, user.id)
    if rec is None:
        rec = K(user_id=user.id, pokusaji=0)
    elif posle_lozinke:
        rec.pokusaji = 0
    rec.kod_hash = kod_hash(user.id, kod)
    rec.created_at, rec.istice = sad(), sad() + timedelta(minutes=KOD_VAZI_MIN)
    db.add(rec)
    db.flush()
    posta.posalji_kod(user.email, user.ime, kod)   # ako slanje padne, ništa se ne čuva
    db.commit()
    return schemas.KodPoslat(email=user.email)

def po_emailu(db: Session, email: str) -> models.User | None:
    return db.query(models.User).filter(models.User.email == email.strip().lower()).first()

# ---------- prijava ----------
@app.post("/auth/registracija", response_model=schemas.KodPoslat)
def register(data: schemas.UserCreate, request: Request, db: Session = Depends(get_db)):
    """Pravi nepotvrđen nalog i šalje kod. Token se dobija tek na /auth/potvrdi."""
    zastita.ogranici(f"reg:{zastita.ip(request)}", 5, 3600, "Previše registracija sa ove adrese")
    U = models.User
    # Nepotvrđen nalog ne zauzima email (neko je možda upisao tuđi), a korisničko ime samo 30 min.
    db.query(U).filter(U.verifikovan.is_(False), or_(
        U.email == data.email,
        and_(func.lower(U.username) == data.username.lower(), U.created_at < sad() - timedelta(minutes=30)),
    )).delete(synchronize_session=False)
    hes = hash_password(data.password)   # pre provera, da vreme odgovora bude isto
    if db.query(U).filter(func.lower(U.username) == data.username.lower()).first():
        raise HTTPException(409, "Korisničko ime je zauzeto")   # korisnička imena su ionako javna
    if db.query(U).filter(U.email == data.email).first():
        # Ne odaje se da email ima nalog: isti odgovor kao kad je kod poslat, ali mejl ne ide.
        # shortcut: vlasnik ne dobija obaveštenje; za to treba poseban EmailJS šablon.
        db.commit()
        return schemas.KodPoslat(email=data.email)
    user = U(username=data.username, ime=data.ime.strip(), email=data.email,
             password_hash=hes, verifikovan=False)
    db.add(user); db.flush()
    return posalji_novi_kod(db, user, posle_lozinke=True, registracija=True)

@app.post("/auth/prijava", response_model=schemas.KodPoslat)
def login(data: schemas.Login, request: Request, db: Session = Depends(get_db)):
    """Proverava lozinku i šalje kod na email. Token se dobija tek na /auth/potvrdi."""
    email = data.email.strip().lower()
    zastita.ogranici(f"prijava-ip:{zastita.ip(request)}", 60, 600)
    # Strogi limit je po nalogu I adresi, da tuđi pokušaji ne zaključaju vlasnika; po nalogu samo visok plafon.
    zastita.ogranici(f"prijava:{email}:{zastita.ip(request)}", 8, 600, "Previše pokušaja prijave za ovaj nalog")
    zastita.ogranici(f"prijava:{email}", 50, 600, "Previše pokušaja prijave za ovaj nalog")
    user = po_emailu(db, email)
    if not check_password(data.password, user.password_hash if user else LAZNI_HES) or not user:
        raise HTTPException(401, "Pogrešan email ili lozinka")
    if je_banovan(user):
        raise greska_ban(user)
    if zastarela_lozinka(user.password_hash):
        user.password_hash = hash_password(data.password)
    return posalji_novi_kod(db, user, posle_lozinke=True)

@app.post("/auth/potvrdi", response_model=schemas.TokenOut)
def confirm(data: schemas.Potvrda, request: Request, db: Session = Depends(get_db)):
    email = data.email.strip().lower()
    zastita.ogranici(f"potvrdi-ip:{zastita.ip(request)}", 60, 600)
    zastita.ogranici(f"potvrdi:{email}:{zastita.ip(request)}", 10, 600, "Previše pokušaja za ovaj nalog")
    zastita.ogranici(f"potvrdi:{email}", 50, 600, "Previše pokušaja za ovaj nalog")
    user = po_emailu(db, email)
    K = models.Kod
    if user:   # istekao kod se briše — ne sme da ostane u bazi kao „dokaz“ da je lozinka bila tačna
        if db.query(K).filter(K.user_id == user.id, K.istice <= func.now()).delete(synchronize_session=False):
            db.commit()
    rec = user and db.query(K).filter(K.user_id == user.id, K.istice > func.now()).first()
    if not rec:
        raise HTTPException(400, "Kod je istekao ili ne postoji. Prijavi se ponovo da dobiješ novi kod.")
    if not hmac.compare_digest(rec.kod_hash, kod_hash(user.id, data.kod.strip())):
        rec.pokusaji += 1
        ostalo = KOD_MAX_POKUSAJA - rec.pokusaji
        if ostalo <= 0:
            db.delete(rec)
        db.commit()
        raise HTTPException(400, f"Pogrešan kod. Preostalo pokušaja: {ostalo}" if ostalo > 0
                                 else "Previše pogrešnih pokušaja. Prijavi se ponovo da dobiješ novi kod.")
    if je_banovan(user):
        raise greska_ban(user)
    db.delete(rec)
    user.verifikovan = True
    if user.email.lower() in ADMIN_EMAILS:
        user.uloga = "admin"
    db.commit()
    return new_session(db, user)

@app.post("/auth/kod-ponovo", response_model=schemas.KodPoslat)
def resend_code(data: schemas.EmailIn, request: Request, db: Session = Depends(get_db)):
    """Novi kod — samo dok prethodni još važi, tj. lozinka je bila tačna pre najviše 10 minuta.
    Istekao kod se ne računa: posle njega treba ponovo uneti lozinku."""
    zastita.ogranici(f"ponovo-ip:{zastita.ip(request)}", 30, 3600)
    user = po_emailu(db, data.email)
    K = models.Kod
    if not user or not db.query(K).filter(K.user_id == user.id, K.istice > func.now()).first():
        raise HTTPException(400, "Kod je istekao. Prijavi se ponovo da dobiješ novi kod.")
    return posalji_novi_kod(db, user, posle_lozinke=False)

@app.post("/auth/odjava")
def logout(cred: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)):
    if cred:
        db.query(models.Sesija).filter(models.Sesija.token_hash == token_hash(cred.credentials)).delete()
        db.commit()
    return {"ok": True}

@app.get("/auth/ja", response_model=schemas.Ja)
def me(user: models.User = Depends(current_user)):
    return user

@app.delete("/auth/ja")
def delete_me(user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    # sesije, anketa, teme i komentari se brišu kaskadno (ON DELETE CASCADE)
    db.query(models.User).filter(models.User.id == user.id).delete()
    db.commit()
    return {"ok": True}

# ---------- odeljci ----------
@app.get("/boards", response_model=list[schemas.BoardOut])
def list_boards(db: Session = Depends(get_db)):
    return db.query(models.Board).filter(models.Board.parent_id.is_(None)).order_by(models.Board.id).all()

# ---------- teme (opšta diskusija) ----------
@app.get("/boards/{board_id}/posts", response_model=list[schemas.PostOut])
def list_posts(board_id: int, db: Session = Depends(get_db)):
    return (db.query(models.Post).filter(models.Post.board_id == board_id)
            .order_by(models.Post.created_at.desc()).limit(200).all())   # shortcut: bez stranica; dodati ih ako tema bude preko 200

@app.post("/posts", response_model=schemas.PostOut)
def create_post(data: schemas.PostCreate, user: models.User = Depends(current_user),
                db: Session = Depends(get_db)):
    check_board(db, data.board_id, "general")
    zastita.ogranici(f"tema:{user.id}", 5, 3600, "Možeš da otvoriš najviše 5 tema na sat")
    post = models.Post(**data.model_dump(), user_id=user.id)
    db.add(post); db.commit(); db.refresh(post)
    return post

@app.get("/posts/{id}", response_model=schemas.PostDetail)
def get_post(id: int, db: Session = Depends(get_db)):
    return get_or_404(db, models.Post, id)

@app.put("/posts/{id}", response_model=schemas.PostOut)
def update_post(id: int, data: schemas.PostUpdate, user: models.User = Depends(current_user),
                db: Session = Depends(get_db)):
    post = get_or_404(db, models.Post, id)
    check_owner(post, user)
    post.title, post.body = data.title, data.body
    db.commit(); db.refresh(post)
    return post

@app.delete("/posts/{id}")
def delete_post(id: int, user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    post = get_or_404(db, models.Post, id)
    check_owner_ili_mod(post, user)
    obrisi_sadrzaj(db, user, "tema", post)
    db.commit()
    return {"ok": True}

@app.post("/posts/{id}/comments", response_model=schemas.CommentOut)
def add_comment(id: int, data: schemas.CommentCreate, user: models.User = Depends(current_user),
                db: Session = Depends(get_db)):
    get_or_404(db, models.Post, id)
    zastita.ogranici(f"komentar:{user.id}", 30, 3600, "Možeš da napišeš najviše 30 komentara na sat")
    comment = models.Comment(post_id=id, body=data.body, user_id=user.id)
    db.add(comment); db.commit(); db.refresh(comment)
    return comment

@app.delete("/comments/{id}")
def delete_comment(id: int, user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    comment = get_or_404(db, models.Comment, id)
    check_owner_ili_mod(comment, user)
    obrisi_sadrzaj(db, user, "komentar", comment)
    db.commit()
    return {"ok": True}

# ---------- ankete (partneri za trening) ----------
@app.get("/ankete", response_model=list[schemas.AnketaOut])
def list_ankete(board_id: int | None = None, gender: str | None = None,
                age_min: int | None = None, age_max: int | None = None,
                pace_min: int | None = None, pace_max: int | None = None,
                db: Session = Depends(get_db)):
    """Javni spisak aktivnih anketa. Kontakt se ovde nikad ne vraća."""
    A, U = models.Anketa, models.User
    # ankete banovanih korisnika se ne prikazuju dok traje zabrana
    q = db.query(A).join(A.author).filter(A.aktivna.is_(True),
                                          or_(U.banovan_do.is_(None), U.banovan_do <= sad()))
    if board_id is not None: q = q.filter(A.board_id == board_id)
    if gender is not None:   q = q.filter(A.gender == gender)
    if age_min is not None:  q = q.filter(A.age >= age_min)
    if age_max is not None:  q = q.filter(A.age <= age_max)
    if pace_min is not None: q = q.filter(A.pace_sec_per_km >= pace_min)
    if pace_max is not None: q = q.filter(A.pace_sec_per_km <= pace_max)
    return q.order_by(A.updated_at.desc()).all()

def moja_anketa(db: Session, user: models.User) -> models.Anketa | None:
    return db.query(models.Anketa).filter(models.Anketa.user_id == user.id).first()

@app.get("/ankete/moja", response_model=schemas.AnketaMoja | None)
def get_moja(user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    return moja_anketa(db, user)

@app.put("/ankete/moja", response_model=schemas.AnketaMoja)
def save_moja(data: schemas.AnketaIn, user: models.User = Depends(current_user),
              db: Session = Depends(get_db)):
    """Pravi anketu ako je nema, inače je menja. Jedan korisnik = jedna anketa."""
    board = check_board(db, data.board_id, "partners")
    if board.parent_id is None:
        raise HTTPException(400, "Izaberi opštinu")
    anketa = moja_anketa(db, user)
    if anketa is None:
        anketa = models.Anketa(user_id=user.id)
        db.add(anketa)
    for k, v in data.model_dump().items():
        setattr(anketa, k, v)
    db.commit(); db.refresh(anketa)
    return anketa

@app.delete("/ankete/moja")
def delete_moja(user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    anketa = moja_anketa(db, user)
    if anketa:
        db.delete(anketa); db.commit()
    return {"ok": True}

# ---------- zahtevi za trening ----------
MAX_ZAHTEVA_DNEVNO = 10

def zahtev_out(db: Session, z: models.Zahtev, ja: models.User) -> schemas.ZahtevOut:
    primljen = z.primalac_id == ja.id
    drugi = z.posiljalac if primljen else z.primalac
    anketa = moja_anketa(db, drugi)
    kontakt = None
    if z.status == "prihvacen" and anketa:
        kontakt = schemas.Kontakt(tip=anketa.kontakt_tip, vrednost=anketa.kontakt)
    status = "bez_odgovora" if (z.status == "odbijen" and not primljen) else z.status
    return schemas.ZahtevOut(
        id=z.id, smer="primljen" if primljen else "poslat", status=status, poruka=z.poruka,
        created_at=z.created_at, odgovoreno_at=z.odgovoreno_at,
        drugi=schemas.UserOut.model_validate(drugi),
        anketa=schemas.AnketaOut.model_validate(anketa) if anketa else None,
        kontakt=kontakt)

def moj_zahtev(db: Session, id: int, user: models.User, uloga: str) -> models.Zahtev:
    z = get_or_404(db, models.Zahtev, id)
    if getattr(z, f"{uloga}_id") != user.id:
        raise HTTPException(404, "Zahtev ne postoji")
    if z.status != "ceka":
        raise HTTPException(409, "Na ovaj zahtev je već odgovoreno")
    return z

@app.post("/zahtevi", response_model=schemas.ZahtevOut)
def send_request(data: schemas.ZahtevIn, user: models.User = Depends(current_user),
                 db: Session = Depends(get_db)):
    if moja_anketa(db, user) is None:
        raise HTTPException(403, {"kod": "nema_anketu",
                                  "poruka": "Da bi slao zahteve, prvo napravi svoju anketu."})
    cilj = db.get(models.Anketa, data.anketa_id)
    if cilj is None or not cilj.aktivna:
        raise HTTPException(404, "Ova anketa više nije aktivna")
    if cilj.user_id == user.id:
        raise HTTPException(400, "To je tvoja anketa")

    Z = models.Zahtev
    izmedju = db.query(Z).filter(or_(and_(Z.posiljalac_id == user.id, Z.primalac_id == cilj.user_id),
                                     and_(Z.posiljalac_id == cilj.user_id, Z.primalac_id == user.id))).all()
    for z in izmedju:
        if z.status == "prihvacen":
            raise HTTPException(409, "Već ste partneri — kontakt je u „Moji zahtevi“")
        if z.status == "ceka" and z.posiljalac_id == cilj.user_id:
            raise HTTPException(409, "Ovaj trkač ti je već poslao zahtev — odgovori mu u „Moji zahtevi“")
        if z.posiljalac_id == user.id:  # na čekanju ili bez odgovora
            raise HTTPException(409, "Već si poslao zahtev ovom trkaču")

    danas = db.query(Z).filter(Z.posiljalac_id == user.id,
                               Z.created_at > sad() - timedelta(days=1)).count()
    if danas >= MAX_ZAHTEVA_DNEVNO:
        raise HTTPException(429, "Poslao si previše zahteva danas. Pokušaj ponovo sutra.")

    z = Z(posiljalac_id=user.id, primalac_id=cilj.user_id, anketa_id=cilj.id, poruka=data.poruka.strip())
    db.add(z); db.commit(); db.refresh(z)
    return zahtev_out(db, z, user)

@app.get("/zahtevi", response_model=schemas.ZahteviOut)
def list_requests(user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    Z = models.Zahtev
    moji = (db.query(Z).filter(or_(Z.posiljalac_id == user.id, Z.primalac_id == user.id))
            .order_by(Z.created_at.desc()).all())
    out = [zahtev_out(db, z, user) for z in moji]
    return schemas.ZahteviOut(
        primljeni=[z for z in out if z.smer == "primljen" and z.status == "ceka"],
        poslati=[z for z in out if z.smer == "poslat" and z.status in ("ceka", "bez_odgovora")],
        partneri=sorted([z for z in out if z.status == "prihvacen"],
                        key=lambda z: z.odgovoreno_at, reverse=True))

@app.get("/zahtevi/broj")
def count_requests(user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    """Broj novih (primljenih, neodgovorenih) zahteva — za crveni brojač u navigaciji."""
    n = db.query(models.Zahtev).filter(models.Zahtev.primalac_id == user.id,
                                       models.Zahtev.status == "ceka").count()
    return {"primljeni": n}

@app.post("/zahtevi/{id}/prihvati", response_model=schemas.ZahtevOut)
def accept_request(id: int, user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    z = moj_zahtev(db, id, user, "primalac")
    if moja_anketa(db, user) is None:
        raise HTTPException(400, "Napravi anketu sa kontaktom da bi prihvatio zahtev")
    z.status, z.odgovoreno_at = "prihvacen", func.now()
    db.commit(); db.refresh(z)
    return zahtev_out(db, z, user)

@app.post("/zahtevi/{id}/odbij")
def decline_request(id: int, user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    z = moj_zahtev(db, id, user, "primalac")
    z.status, z.odgovoreno_at = "odbijen", func.now()
    db.commit()
    return {"ok": True}

@app.delete("/zahtevi/{id}")
def withdraw_request(id: int, user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    """Pošiljalac povlači zahtev dok još čeka odgovor."""
    z = moj_zahtev(db, id, user, "posiljalac")
    db.delete(z); db.commit()
    return {"ok": True}


# ---------- moderacija ----------
MAX_PRIJAVA_DNEVNO = 20
TIP_MODEL = {"tema": models.Post, "komentar": models.Comment, "anketa": models.Anketa}
TIP_NAZIV = {"tema": "temu", "komentar": "komentar", "anketa": "anketu"}

def zapisi(db: Session, mod: models.User, akcija: str, korisnik: str | None, opis: str = ""):
    db.add(models.ModAkcija(moderator=mod.username, akcija=akcija, korisnik=korisnik, opis=opis[:500]))

def pregled(tip: str, obj) -> str:
    tekst = f"{obj.title}: {obj.body}" if tip == "tema" else (obj.body if tip == "komentar" else obj.about or "(anketa bez opisa)")
    return tekst[:300]

def obrisi_sadrzaj(db: Session, ko: models.User, tip: str, obj):
    """Briše temu/komentar/anketu. Ako briše moderator tuđe, upisuje se u dnevnik,
    a otvorene prijave za taj sadržaj se zatvaraju."""
    if obj.user_id != ko.id:
        zapisi(db, ko, "brisanje", obj.author.username, f"Obrisao {TIP_NAZIV[tip]}: {pregled(tip, obj)}")
    P = models.Prijava
    db.query(P).filter(P.tip == tip, P.objekat_id == obj.id, P.status == "otvorena") \
      .update({P.status: "obrisano", P.reseno_at: sad()}, synchronize_session=False)
    db.delete(obj)

@app.post("/prijave")
def prijavi(data: schemas.PrijavaIn, user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    """Svaki korisnik može da prijavi tuđu temu, komentar ili anketu adminima."""
    obj = db.get(TIP_MODEL[data.tip], data.objekat_id)
    if obj is None:
        raise HTTPException(404, "Ovaj sadržaj više ne postoji")
    if obj.user_id == user.id:
        raise HTTPException(400, "Ne možeš da prijaviš svoj sadržaj")
    P = models.Prijava
    if db.query(P).filter(P.prijavio_id == user.id, P.tip == data.tip, P.objekat_id == obj.id,
                          P.status == "otvorena").first():
        raise HTTPException(409, "Već si prijavio ovo — admini će pogledati.")
    if db.query(P).filter(P.prijavio_id == user.id, P.created_at > sad() - timedelta(days=1)).count() >= MAX_PRIJAVA_DNEVNO:
        raise HTTPException(429, "Poslao si previše prijava danas.")
    db.add(P(prijavio_id=user.id, autor_id=obj.user_id, tip=data.tip, objekat_id=obj.id,
             tema_id=obj.post_id if data.tip == "komentar" else (obj.id if data.tip == "tema" else None),
             pregled=pregled(data.tip, obj), razlog=data.razlog.strip()))
    db.commit()
    return {"ok": True}

@app.get("/admin/prijave", response_model=list[schemas.PrijavaOut])
def lista_prijava(status: str = "otvorena", mod: models.User = Depends(moderator), db: Session = Depends(get_db)):
    P = models.Prijava
    q = db.query(P)
    if status != "sve":
        q = q.filter(P.status == status)
    return q.order_by(P.created_at.desc()).limit(200).all()

def otvorena_prijava(db: Session, id: int) -> models.Prijava:
    p = get_or_404(db, models.Prijava, id)
    if p.status != "otvorena":
        raise HTTPException(409, "Ova prijava je već rešena")
    return p

@app.post("/admin/prijave/{id}/obrisi")
def prijava_obrisi(id: int, mod: models.User = Depends(moderator), db: Session = Depends(get_db)):
    """Briše prijavljeni sadržaj (ako još postoji) i zatvara sve prijave za njega."""
    p = otvorena_prijava(db, id)
    obj = db.get(TIP_MODEL[p.tip], p.objekat_id)
    if obj is not None:
        obrisi_sadrzaj(db, mod, p.tip, obj)
    p.status, p.reseno_at = "obrisano", sad()
    db.commit()
    return {"ok": True}

@app.post("/admin/prijave/{id}/odbaci")
def prijava_odbaci(id: int, mod: models.User = Depends(moderator), db: Session = Depends(get_db)):
    p = otvorena_prijava(db, id)
    p.status, p.reseno_at = "odbacena", sad()
    zapisi(db, mod, "odbacena_prijava", p.autor.username if p.autor else None,
           f"Odbacio prijavu za {TIP_NAZIV[p.tip]} (razlog prijave: {p.razlog})")
    db.commit()
    return {"ok": True}

@app.delete("/admin/ankete/{id}")
def ukloni_anketu(id: int, mod: models.User = Depends(moderator), db: Session = Depends(get_db)):
    obrisi_sadrzaj(db, mod, "anketa", get_or_404(db, models.Anketa, id))
    db.commit()
    return {"ok": True}

def korisnik_admin(db: Session, u: models.User) -> schemas.KorisnikAdmin:
    k = schemas.KorisnikAdmin.model_validate(u)
    k.banovan = je_banovan(u)
    k.broj_tema = db.query(models.Post).filter(models.Post.user_id == u.id).count()
    k.broj_komentara = db.query(models.Comment).filter(models.Comment.user_id == u.id).count()
    return k

@app.get("/admin/korisnici", response_model=list[schemas.KorisnikAdmin])
def lista_korisnika(q: str = "", samo_banovani: bool = False,
                    mod: models.User = Depends(moderator), db: Session = Depends(get_db)):
    U = models.User
    upit = db.query(U).filter(U.verifikovan.is_(True))
    if q.strip():
        upit = upit.filter(or_(U.username.ilike(f"%{q.strip()}%"), U.email.ilike(f"%{q.strip()}%")))
    if samo_banovani:
        upit = upit.filter(U.banovan_do > sad())
    return [korisnik_admin(db, u) for u in upit.order_by(U.created_at.desc()).limit(50).all()]

def meta_moderacije(db: Session, mod: models.User, id: int) -> models.User:
    cilj = get_or_404(db, models.User, id)
    if cilj.id == mod.id:
        raise HTTPException(400, "Ne možeš to da uradiš sebi")
    if cilj.uloga == "admin" or (cilj.uloga == "moderator" and mod.uloga != "admin"):
        raise HTTPException(403, "Ne možeš da moderišeš ovog korisnika")
    return cilj

@app.post("/admin/korisnici/{id}/ban", response_model=schemas.KorisnikAdmin)
def banuj(id: int, data: schemas.BanIn, mod: models.User = Depends(moderator), db: Session = Depends(get_db)):
    """Zabrana na N dana (ili trajno). Korisnik se odmah odjavljuje sa svih uređaja."""
    cilj = meta_moderacije(db, mod, id)
    cilj.banovan_do = TRAJNO if data.dana is None else sad() + timedelta(days=data.dana)
    cilj.ban_razlog = data.razlog.strip()
    db.query(models.Sesija).filter(models.Sesija.user_id == cilj.id).delete()
    zapisi(db, mod, "ban", cilj.username,
           f"{'Trajno' if data.dana is None else f'{data.dana} dana'} — {cilj.ban_razlog}")
    db.commit()
    return korisnik_admin(db, cilj)

@app.delete("/admin/korisnici/{id}/ban", response_model=schemas.KorisnikAdmin)
def skini_ban(id: int, mod: models.User = Depends(moderator), db: Session = Depends(get_db)):
    cilj = meta_moderacije(db, mod, id)
    cilj.banovan_do = cilj.ban_razlog = None
    zapisi(db, mod, "skinut_ban", cilj.username)
    db.commit()
    return korisnik_admin(db, cilj)

@app.put("/admin/korisnici/{id}/uloga", response_model=schemas.KorisnikAdmin)
def promeni_ulogu(id: int, data: schemas.UlogaIn, adm: models.User = Depends(admin), db: Session = Depends(get_db)):
    """Samo admin postavlja moderatore. Admini se ne postavljaju ovde, već preko ADMIN_EMAILS."""
    cilj = meta_moderacije(db, adm, id)
    if cilj.uloga != data.uloga:
        zapisi(db, adm, "uloga", cilj.username, f"{cilj.uloga} → {data.uloga}")
        cilj.uloga = data.uloga
        db.commit()
    return korisnik_admin(db, cilj)

@app.get("/admin/dnevnik", response_model=list[schemas.ModAkcijaOut])
def dnevnik(mod: models.User = Depends(moderator), db: Session = Depends(get_db)):
    return db.query(models.ModAkcija).order_by(models.ModAkcija.created_at.desc()).limit(200).all()
