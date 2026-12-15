"""Local account authentication, password hashing, and session storage."""
import base64
import hashlib
import hmac
import io
import json
import os
import secrets
import threading
import time

REG_CODE = "Hchime-ai"
SESSION_TTL = 60 * 60 * 24 * 365
AUTH_LOCK = threading.Lock()


def auth_load(path, default):
    """Load a JSON file from *path*, returning *default* on missing/corrupt data."""
    try:
        with io.open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def auth_save(path, obj):
    """Atomically write *obj* as indented UTF-8 JSON to *path*."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with io.open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def pwd_hash(pwd, salt=None, iters=120000):
    """Hash *pwd* using PBKDF2-HMAC-SHA256."""
    salt = salt or secrets.token_hex(8)
    h = hashlib.pbkdf2_hmac(
        "sha256", (pwd or "").encode("utf-8"), salt.encode("utf-8"), iters
    )
    return "pbkdf2$%d$%s$%s" % (iters, salt, base64.b64encode(h).decode())


def pwd_ok(pwd, rec):
    """Verify *pwd* against a stored PBKDF2 hash record in constant time."""
    try:
        _, it, salt, want = (rec or "").split("$")
        h = hashlib.pbkdf2_hmac(
            "sha256", (pwd or "").encode("utf-8"), salt.encode("utf-8"), int(it)
        )
        return hmac.compare_digest(base64.b64encode(h).decode(), want)
    except Exception:
        return False


def auth_users(users_path):
    """Read the persisted user registry dict from *users_path*."""
    j = auth_load(users_path, {"users": []})
    if not isinstance(j, dict):
        j = {"users": []}
    j.setdefault("users", [])
    return j


def auth_pub(u):
    """Return the non-sensitive public fields of user record *u*."""
    return {
        "name": u.get("name", ""),
        "lang": u.get("lang", ""),
        "created": u.get("created", 0),
    }


def auth_find(users_path, name):
    """Case-insensitively find a user by *name* in *users_path*."""
    name = (name or "").strip()
    for u in auth_users(users_path)["users"]:
        if u.get("name", "").lower() == name.lower():
            return u
    return None


def sess_new(sess_path, uid, lock=AUTH_LOCK):
    """Create and persist a new session token for *uid*, pruning expired ones."""
    with lock:
        s = auth_load(sess_path, {})
        if not isinstance(s, dict):
            s = {}
        now = time.time()
        s = {
            k: v
            for k, v in s.items()
            if isinstance(v, dict) and now - float(v.get("last", 0)) < SESSION_TTL
        }
        tok = secrets.token_urlsafe(24)
        s[tok] = {"uid": uid, "created": now, "last": now}
        auth_save(sess_path, s)
    return tok


def sess_drop(sess_path, tok, lock=AUTH_LOCK):
    """Invalidate session *tok* if present."""
    if not tok:
        return
    with lock:
        s = auth_load(sess_path, {})
        if isinstance(s, dict) and tok in s:
            s.pop(tok, None)
            auth_save(sess_path, s)


def auth_user_by_token(sess_path, users_path, tok):
    """Return the active user dict for session *tok*, or ``None``."""
    if not tok:
        return None
    s = auth_load(sess_path, {})
    rec = s.get(tok) if isinstance(s, dict) else None
    if not isinstance(rec, dict):
        return None
    if time.time() - float(rec.get("last", 0)) > SESSION_TTL:
        return None
    for u in auth_users(users_path)["users"]:
        if u.get("id") == rec.get("uid"):
            return u
    return None
