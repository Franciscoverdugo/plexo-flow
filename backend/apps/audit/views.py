from rest_framework import serializers, viewsets

from apps.accounts.models import Role

from .models import AuditEntry


class AuditEntrySerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditEntry
        fields = ["id", "at", "username", "action", "object_type", "object_id", "object_repr", "process_id", "changes", "ip"]


class AuditEntryViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = AuditEntrySerializer
    read_role = Role.OWNER
    filterset_fields = ["process_id", "object_type", "object_id", "action", "username"]
    search_fields = ["object_repr", "username", "action"]

    queryset = AuditEntry.objects.all()

    def list(self, request, *args, **kwargs):
        from rest_framework.response import Response

        qs = self.filter_queryset(self.get_queryset())
        limit = min(int(request.query_params.get("limit", 500) or 500), 5000)
        return Response(self.get_serializer(qs[:limit], many=True).data)
