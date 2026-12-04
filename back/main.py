import hashlib, os
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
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

def hash_password(p: str) -> str:
    salt = os.urandom(16)
    h = hashlib.pbkdf2_hmac("sha256", p.encode(), salt, 200_000)
    return salt.hex() + ":" + h.hex()

def get_or_404(db, model, id):
    obj = db.get(model, id)
    if not obj:
        raise HTTPException(404, f"{model.__name__} ne postoji")
    return obj

def check_board(db, board_id, kind):
    board = get_or_404(db, models.Board, board_id)
    if board.kind != kind:
        raise HTTPException(400, f"Ovaj odeljak nije tipa '{kind}'")

# ---------- korisnici ----------
@app.post("/users", response_model=schemas.UserOut)
def create_user(data: schemas.UserCreate, db: Session = Depends(get_db)):
    exists = db.query(models.User).filter(
        (models.User.username == data.username) | (models.User.email == data.email)).first()
    if exists:
        raise HTTPException(409, "Korisnik već postoji")
    user = models.User(username=data.username, email=data.email,
                       password_hash=hash_password(data.password))
    db.add(user); db.commit(); db.refresh(user)
    return user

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
def create_post(data: schemas.PostCreate, db: Session = Depends(get_db)):
    check_board(db, data.board_id, "general")
    get_or_404(db, models.User, data.user_id)
    post = models.Post(**data.model_dump())
    db.add(post); db.commit(); db.refresh(post)
    return post

@app.get("/posts/{id}", response_model=schemas.PostDetail)
def get_post(id: int, db: Session = Depends(get_db)):
    return get_or_404(db, models.Post, id)

@app.put("/posts/{id}", response_model=schemas.PostOut)
def update_post(id: int, data: schemas.PostUpdate, db: Session = Depends(get_db)):
    post = get_or_404(db, models.Post, id)
    post.title, post.body = data.title, data.body
    db.commit(); db.refresh(post)
    return post

@app.delete("/posts/{id}")
def delete_post(id: int, db: Session = Depends(get_db)):
    db.delete(get_or_404(db, models.Post, id)); db.commit()
    return {"ok": True}

@app.post("/posts/{id}/comments", response_model=schemas.CommentOut)
def add_comment(id: int, data: schemas.CommentCreate, db: Session = Depends(get_db)):
    get_or_404(db, models.Post, id)
    get_or_404(db, models.User, data.user_id)
    comment = models.Comment(post_id=id, **data.model_dump())
    db.add(comment); db.commit(); db.refresh(comment)
    return comment

# ---------- ankete (partneri za trening) ----------
@app.get("/profiles", response_model=list[schemas.ProfileOut])
def list_profiles(board_id: int | None = None, gender: str | None = None,
                  age_min: int | None = None, age_max: int | None = None,
                  pace_min: int | None = None, pace_max: int | None = None,
                  db: Session = Depends(get_db)):
    q = db.query(models.Profile)
    P = models.Profile
    if board_id is not None: q = q.filter(P.board_id == board_id)
    if gender is not None:   q = q.filter(P.gender == gender)
    if age_min is not None:  q = q.filter(P.age >= age_min)
    if age_max is not None:  q = q.filter(P.age <= age_max)
    if pace_min is not None: q = q.filter(P.pace_sec_per_km >= pace_min)
    if pace_max is not None: q = q.filter(P.pace_sec_per_km <= pace_max)
    return q.order_by(P.created_at.desc()).all()

@app.post("/profiles", response_model=schemas.ProfileOut)
def create_profile(data: schemas.ProfileCreate, db: Session = Depends(get_db)):
    check_board(db, data.board_id, "partners")
    get_or_404(db, models.User, data.user_id)
    profile = models.Profile(**data.model_dump())
    db.add(profile); db.commit(); db.refresh(profile)
    return profile

@app.delete("/profiles/{id}")
def delete_profile(id: int, db: Session = Depends(get_db)):
    db.delete(get_or_404(db, models.Profile, id)); db.commit()
    return {"ok": True}