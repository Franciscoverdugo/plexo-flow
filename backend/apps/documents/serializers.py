from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.serializers import UserBriefSerializer

from .models import Document, DocumentVersion
from apps.accounts.serializers import MiembroField


class DocumentVersionSerializer(serializers.ModelSerializer):
    uploaded_by = UserBriefSerializer(read_only=True)
    approved_by = UserBriefSerializer(read_only=True)
    url = serializers.SerializerMethodField()

    class Meta:
        model = DocumentVersion
        fields = ["id", "number", "url", "original_name", "change_description", "status", "uploaded_by", "uploaded_at", "approved_by",
                  "approved_at", "effective_date", "next_review_date", "sha256"]

    def get_url(self, obj):
        return f"{settings.BASE_PATH}/api/v1/documents/{obj.document_id}/versions/{obj.id}/download/" if obj.file else None


class DocumentSerializer(serializers.ModelSerializer):
    owner = UserBriefSerializer(read_only=True)
    owner_id = MiembroField(source="owner", allow_null=True,
                                                  required=False, write_only=True)
    process_code = serializers.CharField(source="process.code", read_only=True)
    current = serializers.SerializerMethodField()
    versions = serializers.SerializerMethodField()

    class Meta:
        model = Document
        fields = ["id", "code", "doc_type", "title", "process", "process_code", "node_id", "node_label", "owner", "owner_id",
                  "external_ref", "review_interval_months", "is_archived", "current", "versions", "created_at", "updated_at"]
        read_only_fields = ["code"]

    def get_current(self, obj):
        v = obj.current_version
        return DocumentVersionSerializer(v).data if v else None

    def get_versions(self, obj):
        if not self.context.get("authenticated", True):
            return []
        return DocumentVersionSerializer(obj.versions.all(), many=True).data
