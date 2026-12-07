# Prebacivanje podataka između Render PostgreSQL i Loopia MariaDB.
#
# Pokretanje (iz foldera back/):
#   python prebaci_bazu.py            Render → Loopia
#   python prebaci_bazu.py --nazad    Loopia → Render
#
# Pita:
#   1. External Database URL sa Rendera (bgmaraton-db → Connect → External), skriveno
#   2. host, ime baze i korisnika MariaDB baze (Loopia → Baze podataka), pa lozinku (skriveno)
# Pravi tabele u ciljnoj bazi, kopira sve redove sa istim ID-jevima i proverava da se brojevi slažu.
# Ciljna baza mora biti prazna; sa --obrisi prvo isprazni njene tabele.
import os
import sys
from getpass import getpass
from urllib.parse import quote

from sqlalchemy import create_engine, func, select, text

os.environ.setdefault("DATABASE_URL", "mysql://niko@localhost/niko")  # database.py traži adresu; ovde se ne koristi
import models  # samo definicije tabela

def loopia_url(host, baza, korisnik, lozinka):
    # @ u korisničkom imenu i specijalni znakovi u lozinki moraju biti kodirani u URL-u
    return f"mysql+pymysql://{quote(korisnik, safe='')}:{quote(lozinka, safe='')}@{host}:3306/{baza}"


def main():
    obrisi = "--obrisi" in sys.argv
    nazad = "--nazad" in sys.argv
    izvor_url = getpass("Render External Database URL (skriveno): ").strip()
    for staro in ("postgres://", "postgresql://"):
        if izvor_url.startswith(staro):
            izvor_url = "postgresql+psycopg://" + izvor_url[len(staro):]
    host = input("MariaDB host (npr. mysqlXXX.loopia.se): ").strip()
    baza = input("Ime baze: ").strip()
    korisnik = input("Korisnik baze: ").strip()
    lozinka = getpass(f"Lozinka za {korisnik} (skriveno): ")

    render = create_engine(izvor_url, connect_args={"options": "-c timezone=UTC"})
    loopia = create_engine(loopia_url(host, baza, korisnik, lozinka), connect_args={"charset": "utf8mb4", "init_command": "SET time_zone = '+00:00'"})

    with render.connect() as c:
        print("✓ Render baza:", c.execute(text("select version()")).scalar().split(",")[0])
    with loopia.connect() as c:
        print("✓ Loopia baza:", c.execute(text("select version()")).scalar())
    izvor, cilj = (loopia, render) if nazad else (render, loopia)
    print("Smer:", "Loopia → Render" if nazad else "Render → Loopia")

    models.Base.metadata.create_all(cilj)
    tabele = models.Base.metadata.sorted_tables  # roditelji pre dece (users pre posts…)

    with izvor.connect() as src, cilj.begin() as dst:
        if not nazad:  # Postgres (Render) ne dozvoljava gašenje provere; redosled roditelji → deca je dovoljan
            dst.execute(text("SET FOREIGN_KEY_CHECKS = 0"))
        if obrisi:
            for t in reversed(tabele):
                dst.execute(t.delete())
        for t in tabele:
            if dst.execute(select(func.count()).select_from(t)).scalar():
                sys.exit(f"✗ Tabela {t.name} u ciljnoj bazi nije prazna. Pokreni ponovo sa --obrisi.")
            redovi = [dict(r._mapping) for r in src.execute(select(t).order_by(*t.primary_key.columns))]
            if redovi:
                dst.execute(t.insert(), redovi)
            print(f"  {t.name}: {len(redovi)}")
        if nazad:
            # Postgres ne pomera brojač ID-jeva kad se ID upiše ručno; bez ovoga prva nova tema puca.
            for t in tabele:
                if "id" in t.c:
                    dst.execute(text(f"SELECT setval(pg_get_serial_sequence('{t.name}', 'id'), "
                                     f"COALESCE((SELECT MAX(id) FROM {t.name}), 0) + 1, false)"))
        else:
            dst.execute(text("SET FOREIGN_KEY_CHECKS = 1"))

    # provera: isti broj redova u svakoj tabeli
    with izvor.connect() as src, cilj.connect() as dst:
        lose = [t.name for t in tabele
                if src.execute(select(func.count()).select_from(t)).scalar()
                != dst.execute(select(func.count()).select_from(t)).scalar()]
    if lose:
        sys.exit(f"✗ Broj redova se ne slaže: {', '.join(lose)}")
    print("✓ Sve tabele prebačene, brojevi se slažu.")
    if nazad:
        print("\nNa Renderu (servis bgmaraton-api → Environment) vrati DATABASE_URL na")
        print("Internal Database URL baze bgmaraton-db (bgmaraton-db → Connect → Internal).")
        return
    print("\nNa Renderu (servis bgmaraton-api → Environment) postavi DATABASE_URL na ovo.")
    print("Sadrži lozinku: kopiraj ga direktno, NE šalji screenshot i ne lepi ga u chat.\n")
    print(loopia_url(host, baza, korisnik, lozinka).replace("mysql+pymysql://", "mysql://", 1))


if __name__ == "__main__":
    from sqlalchemy.exc import OperationalError
    try:
        main()
    except OperationalError as e:
        poruka = str(e.orig) if e.orig else str(e).splitlines()[0]
        if "1045" in poruka:
            poruka += "\n  → Baza odbija lozinku: proveri korisnika i lozinku."
        sys.exit(f"✗ Ne mogu da se povežem: {poruka}")
