from django.contrib import admin

from apps.accounts.models import Profile
from apps.audit.models import AuditEntry
from apps.documents.models import Document, DocumentVersion
from apps.kaizen.models import ActionItem, Kaizen
from apps.metrics.models import DataSource, Metric
from apps.processes.models import Failure, Process, ProcessLink, ProcessRevision, Proposal

for m in (Profile, Process, ProcessRevision, ProcessLink, Failure, Proposal, Kaizen, ActionItem, DataSource, Metric, Document, DocumentVersion):
    admin.site.register(m)


@admin.register(AuditEntry)
class AuditAdmin(admin.ModelAdmin):
    list_display = ["at", "username", "action", "object_type", "object_repr"]
    list_filter = ["action", "object_type"]

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def has_add_permission(self, request):
        return False
