from datetime import datetime
from sqlalchemy import JSON, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship
from database import Base

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True)
    ime: Mapped[str] = mapped_column(String(100))  # ime i prezime, vidi se samo u nalogu
    email: Mapped[str] = mapped_column(String(100), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    verifikovan: Mapped[bool] = mapped_column(default=False)   # potvrdio email kodom
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    uloga: Mapped[str] = mapped_column(String(20), default="korisnik", server_default="korisnik")  # korisnik | moderator | admin
    banovan_do: Mapped[datetime | None]          # zabrana važi do ovog trenutka (9999. godina = trajno)
    ban_razlog: Mapped[str | None] = mapped_column(String(300))

class Kod(Base):
    """Verifikacioni kod poslat na email. Čuva se samo heš; jedan aktivan kod po korisniku."""
    __tablename__ = "kodovi"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    kod_hash: Mapped[str] = mapped_column(String(64))
    pokusaji: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    istice: Mapped[datetime]

class Sesija(Base):
    """Token za prijavu. Čuva se samo sha256 heš tokena, ne sam token."""
    __tablename__ = "sesije"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped["User"] = relationship()

class Board(Base):
    __tablename__ = "boards"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    kind: Mapped[str] = mapped_column(String(20), default="general")
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("boards.id"))
    children: Mapped[list["Board"]] = relationship(order_by="Board.id")  # redosled kao u spisku opština (seed)

class Post(Base):
    __tablename__ = "posts"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(150))
    body: Mapped[str] = mapped_column(Text)
    level: Mapped[str | None] = mapped_column(String(20))
    pace: Mapped[str | None] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    board_id: Mapped[int] = mapped_column(ForeignKey("boards.id"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    author: Mapped["User"] = relationship()
    comments: Mapped[list["Comment"]] = relationship(cascade="all, delete", order_by="Comment.created_at")

    @property
    def broj_komentara(self) -> int:
        return len(self.comments)

class Comment(Base):
    __tablename__ = "comments"
    id: Mapped[int] = mapped_column(primary_key=True)
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    post_id: Mapped[int] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    author: Mapped["User"] = relationship()

class Anketa(Base):
    """Anketa za traženje partnera. Jedna po korisniku, u pododeljku jedne opštine."""
    __tablename__ = "ankete"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    board_id: Mapped[int] = mapped_column(ForeignKey("boards.id"))
    age: Mapped[int]
    gender: Mapped[str] = mapped_column(String(20))
    pace_sec_per_km: Mapped[int]
    cilj: Mapped[str] = mapped_column(String(20))
    termini: Mapped[list[str]] = mapped_column(JSON, default=list)
    about: Mapped[str] = mapped_column(Text, default="")
    kontakt_tip: Mapped[str] = mapped_column(String(20))
    kontakt: Mapped[str] = mapped_column(String(100))  # privatno: nikad u javnom spisku
    aktivna: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    board: Mapped["Board"] = relationship()
    author: Mapped["User"] = relationship()

    @property
    def opstina(self) -> str:
        return self.board.name

class Zahtev(Base):
    """Zahtev za zajednički trening. Kad ga primalac prihvati, oboje vide kontakte iz svojih anketa."""
    __tablename__ = "zahtevi"
    id: Mapped[int] = mapped_column(primary_key=True)
    posiljalac_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    primalac_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    anketa_id: Mapped[int | None] = mapped_column(ForeignKey("ankete.id", ondelete="SET NULL"))
    poruka: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="ceka")  # ceka | prihvacen | odbijen
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    odgovoreno_at: Mapped[datetime | None]
    posiljalac: Mapped["User"] = relationship(foreign_keys=[posiljalac_id])
    primalac: Mapped["User"] = relationship(foreign_keys=[primalac_id])


class Prijava(Base):
    """Korisnik prijavljuje tuđu temu, komentar ili anketu. Čuva se i kratak pregled sadržaja,
    da admin vidi šta je prijavljeno i kad je sadržaj već obrisan."""
    __tablename__ = "prijave"
    id: Mapped[int] = mapped_column(primary_key=True)
    prijavio_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    autor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    tip: Mapped[str] = mapped_column(String(20))            # tema | komentar | anketa
    objekat_id: Mapped[int]
    tema_id: Mapped[int | None]                             # za komentar: tema u kojoj je (za link)
    pregled: Mapped[str] = mapped_column(Text)
    razlog: Mapped[str] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(20), default="otvorena")   # otvorena | obrisano | odbacena
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    reseno_at: Mapped[datetime | None]
    prijavio: Mapped["User | None"] = relationship(foreign_keys=[prijavio_id])
    autor: Mapped["User | None"] = relationship(foreign_keys=[autor_id])

class ModAkcija(Base):
    """Dnevnik moderacije: ko je šta obrisao, banovao ili kome je promenio ulogu.
    Imena se čuvaju kao tekst, da zapis ostane i kad se nalog obriše."""
    __tablename__ = "mod_dnevnik"
    id: Mapped[int] = mapped_column(primary_key=True)
    moderator: Mapped[str] = mapped_column(String(50))
    akcija: Mapped[str] = mapped_column(String(30))
    korisnik: Mapped[str | None] = mapped_column(String(50))   # na koga se odnosi
    opis: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
