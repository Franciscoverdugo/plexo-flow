from .middleware import current_request
from .models import AuditEntry


def _ip(request):
    if not request:
        return None
    fwd = request.META.get("HTTP_X_FORWARDED_FOR")
    return (fwd.split(",")[0].strip() if fwd else request.META.get("REMOTE_ADDR")) or None


def log(action: str, obj=None, *, changes=None, process_id=None, user=None, object_type=None, object_repr=None):
    request = current_request()
    if user is None and request is not None and getattr(request, "user", None) and request.user.is_authenticated:
        user = request.user
    if obj is not None and process_id is None:
        process_id = getattr(obj, "process_id", None) or (obj.pk if obj.__class__.__name__ == "Process" else None)
    return AuditEntry.objects.create(
        user=user,
        username=getattr(user, "username", "") or "",
        action=action,
        object_type=object_type or (obj.__class__.__name__ if obj is not None else ""),
        object_id=str(getattr(obj, "pk", "") or ""),
        object_repr=(object_repr or (str(obj) if obj is not None else ""))[:255],
        process_id=process_id,
        changes=changes or {},
        ip=_ip(request),
    )


def diff(instance, data: dict, fields) -> dict:
    """Old/new values for the fields that change - stored in the audit entry."""
    out = {}
    for f in fields:
        if f in data:
            old = getattr(instance, f, None)
            new = data[f]
            old_v = getattr(old, "pk", old)
            new_v = getattr(new, "pk", new)
            if str(old_v) != str(new_v):
                out[f] = {"from": None if old_v is None else str(old_v), "to": None if new_v is None else str(new_v)}
    return out
