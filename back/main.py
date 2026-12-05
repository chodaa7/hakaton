import hashlib, hmac, os, secrets
from datetime import timedelta
from fastapi import FastAPI, Depends, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import and_, func, or_, text
from sqlalchemy.orm import Session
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

def seed():
    with SessionLocal() as db:
        if db.query(models.Board).first():
            return
        db.add(models.Board(name="Opšta diskusija", kind="general"))
        partners = models.Board(name="Traženje partnera za trening", kind="partners")
        partners.children = [models.Board(name=d, kind="partners") for d in DISTRICTS]
        db.add(partners)
        db.commit()

seed()

app = FastAPI()
app.middleware("http")(zastita.ogranici_velicinu)

# CORS: API sme da zove samo naš sajt (+ localhost za razvoj). Lista domena iz .env.
CORS_ORIGINS = [o.strip() for o in os.getenv(
    "CORS_ORIGINS", "https://bgmaratonforum.online,https://www.bgmaratonforum.online").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS,
                   allow_origin_regex=r"^http://(localhost|127\.0\.0\.1)(:\d+)?$",
                   allow_methods=["GET", "POST", "PUT", "DELETE"],
                   allow_headers=["Authorization", "Content-Type"])

# ---------- lozinke i tokeni ----------
def hash_password(p: str) -> str:
    salt = os.urandom(16)
    h = hashlib.pbkdf2_hmac("sha256", p.encode(), salt, 200_000)
    return salt.hex() + ":" + h.hex()

def check_password(p: str, stored: str) -> bool:
    salt, h = stored.split(":")
    novo = hashlib.pbkdf2_hmac("sha256", p.encode(), bytes.fromhex(salt), 200_000)
    return hmac.compare_digest(novo.hex(), h)

def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()

def new_session(db: Session, user: models.User) -> schemas.TokenOut:
    token = secrets.token_urlsafe(32)
    db.add(models.Sesija(token_hash=token_hash(token), user_id=user.id))
    db.commit()
    return schemas.TokenOut(token=token, korisnik=schemas.Ja.model_validate(user))

bearer = HTTPBearer(auto_error=False)

def current_user(cred: HTTPAuthorizationCredentials | None = Depends(bearer),
                 db: Session = Depends(get_db)) -> models.User:
    """Zavisnost za sve rute koje traže prijavu: korisnik se uzima iz tokena, ne iz tela zahteva."""
    if cred is None:
        raise HTTPException(401, "Potrebna je prijava")
    sesija = db.get(models.Sesija, token_hash(cred.credentials))
    if sesija is None:
        raise HTTPException(401, "Sesija je istekla, prijavi se ponovo")
    return sesija.user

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

# ---------- verifikacioni kod (šalje ga server, proverava ga server) ----------
KOD_VAZI_MIN = 10          # kod važi 10 minuta
KOD_MAX_POKUSAJA = 5       # posle 5 pogrešnih unosa kod se poništava
KOD_PAUZA_S = 60           # novi kod najranije posle 60 s

def kod_hash(user_id: int, kod: str) -> str:
    return hashlib.sha256(f"{user_id}:{kod}".encode()).hexdigest()

def posalji_novi_kod(db: Session, user: models.User) -> schemas.KodPoslat:
    K = models.Kod
    if db.query(K).filter(K.user_id == user.id,
                          K.created_at > func.now() - timedelta(seconds=KOD_PAUZA_S)).first():
        raise HTTPException(429, "Kod je upravo poslat. Novi možeš da tražiš za minut.")
    kod = f"{secrets.randbelow(1_000_000):06d}"
    rec = db.get(K, user.id) or K(user_id=user.id)
    rec.kod_hash, rec.pokusaji = kod_hash(user.id, kod), 0
    rec.created_at, rec.istice = func.now(), func.now() + timedelta(minutes=KOD_VAZI_MIN)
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
    zastita.ogranici(f"reg:{zastita.ip(request)}", 20, 3600, "Previše registracija sa ove adrese")
    U = models.User
    # Nepotvrđen nalog ne zauzima email (neko je možda upisao tuđi), a korisničko ime samo 30 min.
    db.query(U).filter(U.verifikovan.is_(False), or_(
        U.email == data.email,
        and_(func.lower(U.username) == data.username.lower(), U.created_at < func.now() - timedelta(minutes=30)),
    )).delete(synchronize_session=False)
    if db.query(U).filter(U.email == data.email).first():
        raise HTTPException(409, "Nalog sa ovim emailom već postoji")
    if db.query(U).filter(func.lower(U.username) == data.username.lower()).first():
        raise HTTPException(409, "Korisničko ime je zauzeto")
    user = U(username=data.username, ime=data.ime.strip(), email=data.email,
             password_hash=hash_password(data.password), verifikovan=False)
    db.add(user); db.flush()
    return posalji_novi_kod(db, user)

@app.post("/auth/prijava", response_model=schemas.KodPoslat)
def login(data: schemas.Login, request: Request, db: Session = Depends(get_db)):
    """Proverava lozinku i šalje kod na email. Token se dobija tek na /auth/potvrdi."""
    email = data.email.strip().lower()
    zastita.ogranici(f"prijava-ip:{zastita.ip(request)}", 60, 600)
    zastita.ogranici(f"prijava:{email}", 8, 600, "Previše pokušaja prijave za ovaj nalog")
    user = po_emailu(db, email)
    if not user or not check_password(data.password, user.password_hash):
        raise HTTPException(401, "Pogrešan email ili lozinka")
    return posalji_novi_kod(db, user)

@app.post("/auth/potvrdi", response_model=schemas.TokenOut)
def confirm(data: schemas.Potvrda, request: Request, db: Session = Depends(get_db)):
    zastita.ogranici(f"potvrdi-ip:{zastita.ip(request)}", 60, 600)
    user = po_emailu(db, data.email)
    K = models.Kod
    rec = user and db.query(K).filter(K.user_id == user.id, K.istice > func.now()).first()
    if not rec:
        raise HTTPException(400, "Kod je istekao ili ne postoji. Zatraži novi kod.")
    if not hmac.compare_digest(rec.kod_hash, kod_hash(user.id, data.kod.strip())):
        rec.pokusaji += 1
        ostalo = KOD_MAX_POKUSAJA - rec.pokusaji
        if ostalo <= 0:
            db.delete(rec)
        db.commit()
        raise HTTPException(400, f"Pogrešan kod. Preostalo pokušaja: {ostalo}" if ostalo > 0
                                 else "Previše pogrešnih pokušaja. Zatraži novi kod.")
    db.delete(rec)
    user.verifikovan = True
    db.commit()
    return new_session(db, user)

@app.post("/auth/kod-ponovo", response_model=schemas.KodPoslat)
def resend_code(data: schemas.EmailIn, request: Request, db: Session = Depends(get_db)):
    """Novi kod — samo ako je već poslat (tj. lozinka je već bila tačna)."""
    zastita.ogranici(f"ponovo-ip:{zastita.ip(request)}", 30, 3600)
    user = po_emailu(db, data.email)
    if not user or not db.get(models.Kod, user.id):
        raise HTTPException(400, "Prvo se prijavi ili registruj.")
    return posalji_novi_kod(db, user)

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
    return db.query(models.Board).filter(models.Board.parent_id.is_(None)).all()

# ---------- teme (opšta diskusija) ----------
@app.get("/boards/{board_id}/posts", response_model=list[schemas.PostOut])
def list_posts(board_id: int, db: Session = Depends(get_db)):
    return (db.query(models.Post).filter(models.Post.board_id == board_id)
            .order_by(models.Post.created_at.desc()).all())

@app.post("/posts", response_model=schemas.PostOut)
def create_post(data: schemas.PostCreate, user: models.User = Depends(current_user),
                db: Session = Depends(get_db)):
    check_board(db, data.board_id, "general")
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
    check_owner(post, user)
    db.delete(post); db.commit()
    return {"ok": True}

@app.post("/posts/{id}/comments", response_model=schemas.CommentOut)
def add_comment(id: int, data: schemas.CommentCreate, user: models.User = Depends(current_user),
                db: Session = Depends(get_db)):
    get_or_404(db, models.Post, id)
    comment = models.Comment(post_id=id, body=data.body, user_id=user.id)
    db.add(comment); db.commit(); db.refresh(comment)
    return comment

@app.delete("/comments/{id}")
def delete_comment(id: int, user: models.User = Depends(current_user), db: Session = Depends(get_db)):
    comment = get_or_404(db, models.Comment, id)
    check_owner(comment, user)
    db.delete(comment); db.commit()
    return {"ok": True}

# ---------- ankete (partneri za trening) ----------
@app.get("/ankete", response_model=list[schemas.AnketaOut])
def list_ankete(board_id: int | None = None, gender: str | None = None,
                age_min: int | None = None, age_max: int | None = None,
                pace_min: int | None = None, pace_max: int | None = None,
                db: Session = Depends(get_db)):
    """Javni spisak aktivnih anketa. Kontakt se ovde nikad ne vraća."""
    A = models.Anketa
    q = db.query(A).filter(A.aktivna.is_(True))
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
                               Z.created_at > func.now() - timedelta(days=1)).count()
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
