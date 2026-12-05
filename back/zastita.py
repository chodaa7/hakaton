"""Zaštita od zloupotrebe: ograničenje broja pokušaja (rate limit) i veličine zahteva.

Brojači se čuvaju u memoriji procesa — dovoljno za jedan uvicorn proces.
Ako backend radi iza proxy-ja (Render, nginx, Cloudflare…), postavi BROJ_PROKSIJA u .env
(vidi ip() ispod), inače svi korisnici imaju istu IP adresu — adresu proxy-ja.
"""
import os, threading, time
from collections import defaultdict, deque
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

MAX_VELICINA_ZAHTEVA = 64 * 1024   # 64 KB je više nego dovoljno za temu od 10 000 znakova

_lock = threading.Lock()
_pokusaji: dict[str, deque] = defaultdict(deque)

def ogranici(kljuc: str, max_broj: int, sekundi: int,
             poruka: str = "Previše pokušaja. Sačekaj malo pa probaj ponovo.") -> None:
    """Dozvoli najviše `max_broj` poziva sa istim ključem u poslednjih `sekundi`, inače 429."""
    sad = time.monotonic()
    with _lock:
        if len(_pokusaji) > 50_000:                      # povremeno očisti prazne brojače
            for k in [k for k, q in _pokusaji.items() if not q or q[-1] <= sad - 3600]:
                del _pokusaji[k]
        q = _pokusaji[kljuc]
        while q and q[0] <= sad - sekundi:
            q.popleft()
        if len(q) >= max_broj:
            ceka = int(q[0] + sekundi - sad) + 1
            raise HTTPException(429, f"{poruka} (još {ceka} s)", headers={"Retry-After": str(ceka)})
        q.append(sad)

def ip(request: Request) -> str:
    """IP adresa klijenta za brojače pokušaja.

    Iza proxy-ja (BROJ_PROKSIJA=N) uzima se N-ta adresa S DESNA iz X-Forwarded-For: nju je
    dopisao naš proxy. Sve levo od nje klijent može sam da upiše — kad bi se uzimala prva
    (leva) adresa, svaki zahtev bi mogao da „dođe“ sa nove adrese i nijedan limit ne bi važio.
    Bez BROJ_PROKSIJA zaglavlje se ignoriše i koristi se adresa same konekcije.
    """
    n = int(os.getenv("BROJ_PROKSIJA") or 0)
    if n > 0:
        adrese = [a.strip() for a in ",".join(request.headers.getlist("x-forwarded-for")).split(",")
                  if a.strip()]
        if len(adrese) >= n:
            return adrese[-n]
    return request.client.host if request.client else "nepoznato"

async def ogranici_velicinu(request: Request, call_next):
    """Middleware: odbij telo zahteva veće od MAX_VELICINA_ZAHTEVA (413)."""
    duzina = request.headers.get("content-length")
    if duzina and duzina.isdigit() and int(duzina) > MAX_VELICINA_ZAHTEVA:
        return JSONResponse({"detail": "Zahtev je prevelik"}, status_code=413)
    return await call_next(request)
