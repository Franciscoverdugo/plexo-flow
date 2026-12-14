from django.conf import settings
from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import Role, has_role


class RoleBasedPermission(BasePermission):
    """
    Default access rule for every API view:
      * reads need a signed-in user, or guest mode on a view that sets ``guest_readable = True``;
      * writes need ``view.write_role`` (default: editor) or more.
    Views add object rules (owner approval, draft-only edits) on top.
    """

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS:
            if request.user and request.user.is_authenticated:
                return has_role(request.user, getattr(view, "read_role", Role.VIEWER))
            return settings.GUEST_MODE_ENABLED and getattr(view, "guest_readable", False)
        return bool(request.user and request.user.is_authenticated) and has_role(
            request.user, getattr(view, "write_role", Role.EDITOR)
        )


class IsAdminRole(BasePermission):
    def has_permission(self, request, view):
        return has_role(request.user, Role.ADMIN)
