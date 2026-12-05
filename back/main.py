import hashlib, hmac, os, secrets
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import func
from sqlalchemy.orm import Session
from database import Base, engine, get_db, SessionLocal
import models, schemas

DISTRICTS = ["Barajevo", "Čukarica", "Grocka", "Lazarevac", "Mladenovac",
    "Novi Beograd", "Obrenovac", "Palilula", "Rakovica", "Savski venac",
    "Sopot", "Stari grad", "Surčin", "Voždovac", "Vračar", "Zemun", "Zvezdara"]

Base.metadata.create_all(engine)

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
app.add_middleware(CORSMiddleware, allow_origins=["*"],
                   allow_methods=["*"], allow_headers=["*"])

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

# ---------- prijava ----------
@app.post("/auth/registracija", response_model=schemas.TokenOut)
def register(data: schemas.UserCreate, db: Session = Depends(get_db)):
    if db.query(models.User).filter(models.User.email == data.email).first():
        raise HTTPException(409, "Nalog sa ovim emailom već postoji")
    if db.query(models.User).filter(func.lower(models.User.username) == data.username.lower()).first():
        raise HTTPException(409, "Korisničko ime je zauzeto")
    user = models.User(username=data.username, ime=data.ime.strip(), email=data.email,
                       password_hash=hash_password(data.password))
    db.add(user); db.commit(); db.refresh(user)
    return new_session(db, user)

@app.post("/auth/prijava", response_model=schemas.TokenOut)
def login(data: schemas.Login, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.email == data.email.strip().lower()).first()
    if not user or not check_password(data.password, user.password_hash):
        raise HTTPException(401, "Pogrešan email ili lozinka")
    return new_session(db, user)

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
