"""Slanje verifikacionog koda na email preko EmailJS REST API-ja — sa servera, ne iz browsera.

Potrebno u .env (vrednosti iz EmailJS naloga):
  EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_PRIVATE_KEY
U EmailJS: Account → Security → uključi "Allow EmailJS API for non-browser applications".
Šablon dobija parametre: email, to_name, passcode (isti kao ranije).

Lokalni razvoj bez EmailJS-a: DEV=1 u .env → kod se samo ispiše u konzolu uvicorn-a.
"""
import json, logging, os, urllib.error, urllib.request
from fastapi import HTTPException

log = logging.getLogger("uvicorn.error")
EMAILJS_URL = "https://api.emailjs.com/api/v1.0/email/send"

def posalji_kod(email: str, ime: str, kod: str) -> None:
    service, template, public = (os.getenv(k) for k in
                                 ("EMAILJS_SERVICE_ID", "EMAILJS_TEMPLATE_ID", "EMAILJS_PUBLIC_KEY"))
    if not (service and template and public):
        if os.getenv("DEV") == "1":
            log.warning("[DEV] EmailJS nije podešen — verifikacioni kod za %s: %s", email, kod)
            return
        log.error("EmailJS nije podešen (EMAILJS_* u .env), a DEV nije 1")
        raise HTTPException(503, "Slanje emaila nije podešeno na serveru")

    telo = {"service_id": service, "template_id": template, "user_id": public,
            "template_params": {"email": email, "to_name": ime, "passcode": kod}}
    if os.getenv("EMAILJS_PRIVATE_KEY"):
        telo["accessToken"] = os.getenv("EMAILJS_PRIVATE_KEY")
    zahtev = urllib.request.Request(EMAILJS_URL, data=json.dumps(telo).encode(), method="POST",
                                    headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(zahtev, timeout=10) as r:
            r.read()
    except urllib.error.HTTPError as e:
        log.error("EmailJS odbio slanje (%s): %s", e.code, e.read()[:300])
        raise HTTPException(502, "Slanje emaila nije uspelo. Pokušaj ponovo za minut.")
    except OSError as e:
        log.error("EmailJS nedostupan: %s", e)
        raise HTTPException(502, "Slanje emaila nije uspelo. Pokušaj ponovo za minut.")
