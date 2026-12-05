"""Zaštita od zloupotrebe: ograničenje broja pokušaja (rate limit) i veličine zahteva.

Brojači se čuvaju u memoriji procesa — dovoljno za jedan uvicorn proces.
Ako backend radi iza proxy-ja (nginx, Cloudflare…), pokreni uvicorn sa
--proxy-headers --forwarded-allow-ips="<ip proxy-ja>", inače svi korisnici imaju istu IP adresu.
"""
import threading, time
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
    return request.client.host if request.client else "nepoznato"

async def ogranici_velicinu(request: Request, call_next):
    """Middleware: odbij telo zahteva veće od MAX_VELICINA_ZAHTEVA (413)."""
    duzina = request.headers.get("content-length")
    if duzina and duzina.isdigit() and int(duzina) > MAX_VELICINA_ZAHTEVA:
        return JSONResponse({"detail": "Zahtev je prevelik"}, status_code=413)
    return await call_next(request)
