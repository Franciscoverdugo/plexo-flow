"""
Electronic signature for approvals (in the spirit of 21 CFR Part 11 §11.50/11.200 and NOM-151 integrity):
the signer re-enters the password, and the record stores who signed, when, the meaning of the
signature and a SHA-256 hash of what was signed.
"""
import hashlib
import json

from rest_framework.exceptions import ValidationError


def require_signature(request):
    pwd = request.data.get("password") or ""
    if not request.user.check_password(pwd):
        raise ValidationError({"password": "Escribe tu contraseña para firmar esta aprobación."})


def sha256_json(obj) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")).hexdigest()


def sha256_file(f) -> str:
    h = hashlib.sha256()
    f.open("rb")
    for chunk in f.chunks():
        h.update(chunk)
    f.seek(0)
    return h.hexdigest()
