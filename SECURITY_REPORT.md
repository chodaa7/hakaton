> **Status (7. 12. 2026): svi nalazi su rešeni.** Šta je urađeno za svaki nalaz piše u [README.md → Bezbednosni izveštaj](README.md#bezbednosni-izveštaj).

# Security review: artemErmolin28/hzs9-domaci-principi @ main

| | |
|---|---|
| **Project** | `artemErmolin28/hzs9-domaci-principi` (github.com) |
| **Version** | `main` |
| **Commit** | `f25dd98b65005575ca74d80d76a85c680aa3a0df` |
| **Reviewed** | 2026-12-07 |
| **Method** | Static LLM review using the receiver's `review_prompt.md`; run by Claude, not by the sandbox agent |

## Summary

The code shows deliberate security work: the acting user is always taken from the session token, role checks run on the server for every moderation route, all SQL is parameterized, user content is consistently HTML-escaped in the frontend, tokens and verification codes are stored only as hashes, and no secret is committed. No Critical or High issue was found. The remaining gaps concern availability and session/transport hygiene: one client can use up the site-wide email budget and stop every login (two-step login depends on email), sessions never expire and cannot be revoked, and the MariaDB connection path carries credentials and user data without TLS.

Fix F-1, F-2 and F-3 first; the Low findings are mostly rate-limit and validation gaps that are cheap to close.

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 3 |
| Low | 6 |
| Informational | 2 |

| ID | Severity | Finding | Location |
|---|---|---|---|
| F-1 | Medium | One client can exhaust the site-wide email budget and block all logins | `back/main.py:163-164` |
| F-2 | Medium | Database connection to MariaDB/MySQL is made without TLS | `back/database.py:21-24` |
| F-3 | Medium | Sessions never expire and cannot be revoked by the user | `back/main.py:109-119` |
| F-4 | Low | Per-email attempt limits let anyone lock a known account out of login | `back/main.py:228` |
| F-5 | Low | No limit on topics and comments, and the topic list has no pagination | `back/main.py:301-312` |
| F-6 | Low | Request size limit is skipped when Content-Length is absent | `back/zastita.py:49-54` |
| F-7 | Low | Registration and login reveal which emails have accounts | `back/main.py:214-217` |
| F-8 | Low | Name and password rules are enforced only in the browser | `back/schemas.py:14-18` |
| F-9 | Low | Public repository names the production database endpoint and account | `back/prebaci_bazu.py:22-24` |
| F-10 | Informational | PBKDF2 iteration count is below current guidance | `back/main.py:74-82` |
| F-11 | Informational | No Content-Security-Policy or framing protection; API documentation is public | `front/.htaccess:20-24` |

## Findings

### [Medium] F-1: One client can exhaust the site-wide email budget and block all logins

- **Location:** `back/main.py:163-164`, `back/main.py:182-185`, `back/main.py:207`
- **Category:** `CWE-770: Allocation of Resources Without Limits or Throttling`
- **Confidence:** High
- **Description:** Every login needs a code sent by email, and all code emails share one global budget (`MEJL_DNEVNO`, 300 per 24 h by default). Unauthenticated registration sends one email per request to any syntactically valid address and is limited only to 20 per hour per IP. A single address therefore reaches 300 in 15 hours, and a handful of addresses in minutes. From then on `/auth/prijava` and `/auth/registracija` answer 429 for every user, and about 300 requests a day keep it that way. Existing sessions keep working; nobody can sign in or register. The counters are in process memory, so a restart clears them and the mail provider's own quota becomes the limit instead.
- **Evidence:**
  ```python
  MEJL_PO_ADRESI = 5
  MEJL_DNEVNO = int(os.getenv("MAX_MEJLOVA_DNEVNO") or 300)
  ...
  zastita.ogranici("mejl:svi", MEJL_DNEVNO, 86400,
                   "Server je danas poslao previše emailova. Pokušaj ponovo sutra")
  ...
  zastita.ogranici(f"reg:{zastita.ip(request)}", 20, 3600, "Previše registracija sa ove adrese")
  ```
- **Recommendation:** Give registration its own, smaller budget so it cannot consume the emails that logins of verified accounts need. Lower the per-IP registration rate (for example 3 per hour), add a CAPTCHA or proof-of-work to registration, and alert when half the daily budget is used.

### [Medium] F-2: Database connection to MariaDB/MySQL is made without TLS

- **Location:** `back/database.py:21-24`, `back/prebaci_bazu.py:42`
- **Category:** `CWE-319: Cleartext Transmission of Sensitive Information`
- **Confidence:** Medium
- **Description:** For a `mysql://` URL the engine is created with PyMySQL and no `ssl` argument. PyMySQL 1.1.2 uses TLS only when asked, so the database password, password hashes, emails, session token hashes and private contacts travel unencrypted. `prebaci_bazu.py` tells the operator to point the hosted backend at an external MariaDB host, which puts that traffic on the public internet between two providers; anyone on the path can read it or take the database password. Assumption: production uses the MariaDB setup this script creates. If production uses the hosting provider's internal PostgreSQL, the issue is limited to the migration script. The PostgreSQL path relies on libpq's default `sslmode=prefer`, which encrypts when offered but does not verify the server certificate.
- **Evidence:**
  ```python
  if URL.startswith("mysql"):
      engine = create_engine(URL, pool_pre_ping=True, pool_recycle=280,
                             connect_args={"charset": "utf8mb4", "init_command": "SET time_zone = '+00:00'"})
  ```
- **Recommendation:** Pass TLS settings for MySQL, for example `connect_args={"ssl": {"ca": "<provider CA>"}, ...}` with certificate and host name verification, in both files. Use `sslmode=verify-full` for an external PostgreSQL URL. If the database host cannot offer TLS, keep the database and backend on the same private network.

### [Medium] F-3: Sessions never expire and cannot be revoked by the user

- **Location:** `back/main.py:109-119`, `back/models.py:28-34`, `front/js/api.js:22`
- **Category:** `CWE-613: Insufficient Session Expiration`
- **Confidence:** High
- **Description:** A session row has `created_at`, but nothing reads it: a token stays valid until explicit logout, a ban, or deletion of the account. There is no password change, no "log out everywhere", and no cap on sessions per user. The token is kept in `localStorage`, so a token that leaks once (a shared computer left signed in, a malicious extension, any future XSS) gives permanent access, including to a moderator or admin account. Removing an address from `ADMIN_EMAILS` takes effect only at restart and does not end that user's sessions.
- **Evidence:**
  ```python
  sesija = db.get(models.Sesija, token_hash(cred.credentials))
  if sesija is None:
      raise HTTPException(401, "Sesija je istekla, prijavi se ponovo")
  if je_banovan(sesija.user):
      raise greska_ban(sesija.user)
  return sesija.user
  ```
- **Recommendation:** Reject sessions older than a fixed age (for example 30 days, shorter for moderators and admins) and delete them at startup with the expired codes. Add a "log out all devices" action, and delete a user's sessions whenever their role changes.

### [Low] F-4: Per-email attempt limits let anyone lock a known account out of login

- **Location:** `back/main.py:228`, `back/main.py:240`
- **Category:** `CWE-645: Overly Restrictive Account Lockout Mechanism`
- **Confidence:** High
- **Description:** Both limits are keyed only by the target email and are counted before the password or code is checked. Eight requests to `/auth/prijava` with the victim's email and any password make the victim's own login return 429 for ten minutes; ten requests to `/auth/potvrdi` block code confirmation the same way, and five wrong codes delete the victim's active code. No authentication is needed and about one request a minute sustains it. Moderator and admin emails are easy targets (see F-7). Impact is limited to new logins, since existing sessions stay valid.
- **Evidence:**
  ```python
  zastita.ogranici(f"prijava-ip:{zastita.ip(request)}", 60, 600)
  zastita.ogranici(f"prijava:{email}", 8, 600, "Previše pokušaja prijave za ovaj nalog")
  ...
  zastita.ogranici(f"potvrdi-ip:{zastita.ip(request)}", 60, 600)
  zastita.ogranici(f"potvrdi:{email}", 10, 600, "Previše pokušaja za ovaj nalog")
  ```
- **Recommendation:** Key the strict limit on the email and client address together and keep a much higher ceiling per email alone. Count only failed attempts, and do not count `/auth/potvrdi` calls when the account has no active code.

### [Low] F-5: No limit on topics and comments, and the topic list has no pagination

- **Location:** `back/main.py:301-312`, `back/main.py:335-341`, `back/models.py:57-59`
- **Category:** `CWE-770: Allocation of Resources Without Limits or Throttling`
- **Confidence:** High
- **Description:** Training requests and reports have daily caps, but a signed-in user can create any number of topics (10,000 characters each) and comments (2,000 each). `/boards/{id}/posts` is public, returns every topic with its full body, and computes `broj_komentara` by loading all comments of each topic. One account can fill a small database and make this unauthenticated listing, which the home page and forum call on every visit, slow or unusable.
- **Evidence:**
  ```python
  @app.get("/boards/{board_id}/posts", response_model=list[schemas.PostOut])
  def list_posts(board_id: int, db: Session = Depends(get_db)):
      return (db.query(models.Post).filter(models.Post.board_id == board_id)
              .order_by(models.Post.created_at.desc()).all())
  ...
  @property
  def broj_komentara(self) -> int:
      return len(self.comments)
  ```
- **Recommendation:** Add per-user limits (for example 5 topics and 30 comments per hour), page the list with `limit`/`offset`, return an excerpt instead of the full body, and count comments with a SQL `COUNT`.

### [Low] F-6: Request size limit is skipped when Content-Length is absent

- **Location:** `back/zastita.py:49-54`, `back/zastita.py:14-15`
- **Category:** `CWE-770: Allocation of Resources Without Limits or Throttling`
- **Confidence:** Medium
- **Description:** The middleware compares only the declared `Content-Length` with the 64 KB limit. A body sent with chunked transfer encoding has no such header, passes the check, and is read into memory in full before validation rejects it. The endpoints that accept a body without a token (`/auth/*`) make this reachable without an account. A few large bodies in parallel can exhaust the memory of a small instance; the restart that follows also clears every in-memory rate-limit counter, including the daily email budget and the login attempt counters. Whether a proxy in front buffers or caps bodies depends on the deployment.
- **Evidence:**
  ```python
  async def ogranici_velicinu(request: Request, call_next):
      duzina = request.headers.get("content-length")
      if duzina and duzina.isdigit() and int(duzina) > MAX_VELICINA_ZAHTEVA:
          return JSONResponse({"detail": "Zahtev je prevelik"}, status_code=413)
      return await call_next(request)
  ```
- **Recommendation:** Count bytes while the body is being received and stop at the limit (wrap the ASGI `receive` callable), or enforce the limit at the proxy. Keep rate-limit counters in the database or Redis so a restart does not reset them.

### [Low] F-7: Registration and login reveal which emails have accounts

- **Location:** `back/main.py:214-217`, `back/main.py:229-231`
- **Category:** `CWE-204: Observable Response Discrepancy`
- **Confidence:** High for registration, Medium for the login timing
- **Description:** `/auth/registracija` answers 409 with a distinct message when the email, or the username, already belongs to a verified account. It needs no authentication and allows 20 probes per hour per address. `/auth/prijava` returns one message for both cases, but skips the 200,000-iteration PBKDF2 when no account exists, so response time tells the two apart. On a forum built for meeting training partners this discloses who is a member, and it supplies targets for F-4.
- **Evidence:**
  ```python
  if db.query(U).filter(U.email == data.email).first():
      raise HTTPException(409, "Nalog sa ovim emailom već postoji")
  ...
  user = po_emailu(db, email)
  if not user or not check_password(data.password, user.password_hash):
      raise HTTPException(401, "Pogrešan email ili lozinka")
  ```
- **Recommendation:** Answer registration the same way in both cases ("code sent") and, when the email is taken, send that address a notice instead of a code. In login, run `check_password` against a fixed dummy hash when the user does not exist.

### [Low] F-8: Name and password rules are enforced only in the browser

- **Location:** `back/schemas.py:14-18`, `front/js/validacija.js:30-46`, `back/posta.py:26-27`
- **Category:** `CWE-602: Client-Side Enforcement of Server-Side Security`
- **Confidence:** High
- **Description:** The browser requires a letters-only name and a password with a letter and a digit; the server checks only lengths. A direct API call can register with a password such as eight identical letters, and with any 100 characters as `ime`. That value is placed in the verification email as `to_name` and sent to whatever address the same request names. An attacker can therefore make the forum's mail service deliver a message carrying their own text, such as a link, to arbitrary third parties, within the email limits. If the mail template prints `to_name` without escaping, HTML can be injected as well; the template is not in the repository.
- **Evidence:**
  ```python
  class UserCreate(BaseModel):
      username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9._-]+$")
      ime: str = Field(min_length=2, max_length=100)
      email: str = Field(max_length=100, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
      password: str = Field(min_length=8, max_length=200)
  ```
- **Recommendation:** Repeat the browser's rules in `UserCreate` (letters, spaces, apostrophe and hyphen for `ime`; a letter and a digit for `password`). Do not include a user-supplied name in email sent to an address that is not yet verified.

### [Low] F-9: Public repository names the production database endpoint and account

- **Location:** `back/prebaci_bazu.py:22-24`, `back/prebaci_bazu.py:100`
- **Category:** `CWE-497: Exposure of Sensitive System Information to an Unauthorized Control Sphere`
- **Confidence:** Medium
- **Description:** The migration script hardcodes three identifiers of the production MariaDB: host name, database name and account name. No password is committed. The error hint on line 100 states that the account must be allowed to connect from any host. Together these describe an internet-reachable database whose only remaining protection is one password, which invites online guessing, and with F-2 that password also crosses the network unencrypted.
- **Evidence:** Three module-level constants (`LOOPIA_HOST`, `LOOPIA_BAZA`, `LOOPIA_KORISNIK`) at lines 22-24; values not reproduced here. Line 100:
  ```python
  poruka += "\n  → Loopia odbija lozinku: proveri lozinku i da korisnik ima Host %."
  ```
- **Recommendation:** Read these values from the environment or prompt for them, as the script already does for the password. Restrict the database account to the backend's outbound addresses if the host allows it, and use a long random password; rotate it, since the identifiers are already public.

### [Informational] F-10: PBKDF2 iteration count is below current guidance

- **Location:** `back/main.py:74-82`
- **Category:** `CWE-916: Use of Password Hash With Insufficient Computational Effort`
- **Confidence:** High
- **Description:** Passwords use PBKDF2-HMAC-SHA256 with a random 16-byte salt and a constant-time comparison, which is sound. The 200,000 iterations are below the 600,000 that OWASP currently recommends for this construction, so a stolen database is cheaper to attack offline than it needs to be. The stored format holds only salt and hash, so the count cannot be raised later without guessing which count a given hash used.
- **Evidence:**
  ```python
  def hash_password(p: str) -> str:
      salt = os.urandom(16)
      h = hashlib.pbkdf2_hmac("sha256", p.encode(), salt, 200_000)
      return salt.hex() + ":" + h.hex()
  ```
- **Recommendation:** Store the algorithm and iteration count in the hash string (for example `pbkdf2_sha256$600000$<salt>$<hash>`), treat existing two-part values as 200,000, and re-hash at the next successful login. Argon2id is the stronger alternative.

### [Informational] F-11: No Content-Security-Policy or framing protection; API documentation is public

- **Location:** `front/.htaccess:20-24`, `front/js/api.js:22`, `back/main.py:62`
- **Category:** `CWE-1021: Improper Restriction of Rendered UI Layers or Frames`
- **Confidence:** High
- **Description:** The only response header the site sets is `Cache-Control`. There is no Content-Security-Policy, no `frame-ancestors` or `X-Frame-Options`, no `X-Content-Type-Options`, no `Referrer-Policy` and no HSTS. I found no injection point: the frontend escapes consistently and loads no third-party script. The session token is in `localStorage`, however, so any future XSS could read it, and a CSP is the missing second layer. Separately, `FastAPI()` is created with defaults, which leaves `/docs` and `/openapi.json` open in production.
- **Evidence:**
  ```apache
  <IfModule mod_headers.c>
    <FilesMatch "\.html$">
      Header set Cache-Control "no-cache"
    </FilesMatch>
  </IfModule>
  ```
- **Recommendation:** Send a CSP such as `default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src https://api.bgmaratonforum.online; frame-ancestors 'none'`, plus `X-Content-Type-Options: nosniff`, `Referrer-Policy` and HSTS. This requires moving the inline script in `profil.html` and the inline `onclick` handlers into script files. In production create the app with `FastAPI(docs_url=None, redoc_url=None, openapi_url=None)`.

## Scope

This review is a static analysis performed by an LLM. I read the source of commit `f25dd98` (branch `main`); the application was not run or probed, no dynamic testing was performed, and no dependency scanner was invoked. The one check outside the tree: I inspected the published source of the pinned PyMySQL 1.1.2 package to confirm its TLS default for F-2.

Reviewed
--------
- **Backend (`back/`)** — every file in full: `main.py` (all routes, auth, 2FA code flow, moderation), `zastita.py` (rate limiter, client IP, body-size middleware), `schemas.py`, `models.py`, `database.py`, `posta.py`, `prebaci_bazu.py`, `requirements.txt`, `.env.example`.
- **Frontend (`front/`)** — every script in full: `js/api.js`, `js/zajednica.js`, `js/admin.js`, `js/nalog.js`, `js/pocetna.js`, `js/validacija.js`, the inline script in `profil.html`; every `innerHTML` / `insertAdjacentHTML` sink was traced back to its data source. `.htaccess` in full. HTML files were searched for external resources, inline handlers and `target="_blank"` links.
- **Deployment and CI** — `render.yaml`, `.github/workflows/budi-server.yml`, `.github/workflows/deploy-front.yml`, `.gitignore`. There is no `.gitlab-ci.yml`.

Checked and found sound (no finding)
------------------------------------
- **Injection** — all queries go through SQLAlchemy with bound parameters; the raw SQL in `main.py` and `prebaci_bazu.py` is static or built from model table names.
- **XSS** — every user-controlled value reaching `innerHTML` passes through `esc()` or `telo()`; contact links are built with `encodeURIComponent` or digits only; `?next=` accepts only local `*.html` pages.
- **Authorization** — ownership and role are checked server-side on every write route; request IDs are checked against the token's user; a partner's contact is returned only for an accepted request.
- **CORS** — the localhost origin regex is always on, but the API authenticates with a bearer token from `localStorage`, not cookies, so a foreign origin has nothing to send.
- **Secrets** — none committed; `.env` is ignored; CI uses repository secrets.

Could not be decided from the code
----------------------------------
- **Client IP behind the proxy** — `BROJ_PROKSIJA=1` assumes the hosting proxy appends the real client address last in `X-Forwarded-For` (`render.yaml:39-40` says to verify this after deployment). If the last entry is a shared proxy address, all per-IP limits become site-wide limits; if it is client-controlled, they can be bypassed.
- **Email template** — the EmailJS template is not in the repository, so whether `to_name` is HTML-escaped is unknown (see F-8).
- **Dependencies** — I know of no published vulnerability in the pinned versions, but they are newer than much of my training data, and transitive packages (Starlette, h11, and others) are not pinned. Confirm with `pip-audit` or OSV.
- **CWE names** — written from my knowledge of the CWE catalog, not looked up in the receiver's `cwe.tsv`.

Skipped
-------
- `front/css/style.css` (styling only) and `front/img/*` (binary images).
- `README.md` — treated as untrusted prose; used only to confirm the intended design, not relied on.
- Markup of the HTML pages beyond the searches listed above.
