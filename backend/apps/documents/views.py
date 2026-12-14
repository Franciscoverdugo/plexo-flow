from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.esign import require_signature, sha256_file
from apps.audit import service as audit
from apps.processes.views import can_manage_process

from .models import Document, DocumentVersion
from .serializers import DocumentSerializer, DocumentVersionSerializer
from apps.orgs.auth import sin_agentes

ALLOWED_EXT = {"pdf", "docx", "doc", "xlsx", "xls", "pptx", "png", "jpg", "jpeg", "txt", "md", "vsdx"}


class DocumentViewSet(viewsets.ModelViewSet):
    """Guests see only the current approved version of documents of approved processes."""

    serializer_class = DocumentSerializer
    guest_readable = True
    filterset_fields = ["process", "node_id", "doc_type", "is_archived"]
    search_fields = ["code", "title", "external_ref", "node_label"]
    http_method_names = ["get", "post", "patch"]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        qs = Document.objects.select_related("process", "owner").prefetch_related("versions")
        if not self.request.user.is_authenticated:
            qs = qs.filter(is_archived=False, versions__status=DocumentVersion.Status.APPROVED,
                           process__revisions__state="approved").distinct()
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["authenticated"] = self.request.user.is_authenticated
        return ctx

    def perform_create(self, serializer):
        d = serializer.save(owner=serializer.validated_data.get("owner") or self.request.user)
        audit.log("document_created", d, changes={"title": d.title, "node": d.node_label})

    def perform_update(self, serializer):
        ch = audit.diff(serializer.instance, serializer.validated_data, ["title", "node_id", "owner", "external_ref", "is_archived"])
        d = serializer.save()
        if ch:
            audit.log("document_updated", d, changes=ch)

    @action(detail=True, methods=["post"], parser_classes=[MultiPartParser, FormParser])
    def upload(self, request, pk=None):
        """Upload a new version (draft). It becomes current only after approval."""
        d = self.get_object()
        f = request.FILES.get("file")
        desc = (request.data.get("change_description") or "").strip()
        if not f:
            raise ValidationError("Adjunta el archivo del documento.")
        if not desc:
            raise ValidationError("Describe qué cambió en esta versión.")
        ext = f.name.rsplit(".", 1)[-1].lower() if "." in f.name else ""
        if ext not in ALLOWED_EXT:
            raise ValidationError(f"No se permiten archivos .{ext}.")
        if d.versions.filter(status=DocumentVersion.Status.DRAFT).exists():
            raise ValidationError("Ya hay una versión en borrador esperando aprobación.")
        number = (d.versions.order_by("-number").values_list("number", flat=True).first() or 0) + 1
        v = DocumentVersion(document=d, number=number, change_description=desc, uploaded_by=request.user, original_name=f.name[:255])
        v.sha256 = sha256_file(f)
        v.file.save(f.name, f, save=False)
        v.save()
        audit.log("document_version_uploaded", d, changes={"version": number, "file": f.name})
        return Response(DocumentVersionSerializer(v).data, status=201)

    @action(detail=True, methods=["post"], url_path=r"versions/(?P<version_id>\d+)/approve")
    @transaction.atomic
    def approve(self, request, pk=None, version_id=None):
        sin_agentes(request, "aprobar documentos")
        d = self.get_object()
        if not can_manage_process(request.user, d.process):
            raise PermissionDenied("Solo el dueño del proceso o un administrador pueden aprobar documentos.")
        v = get_object_or_404(DocumentVersion, pk=version_id, document=d, status=DocumentVersion.Status.DRAFT)
        require_signature(request)
        now = timezone.now()
        d.versions.filter(status=DocumentVersion.Status.APPROVED).update(status=DocumentVersion.Status.OBSOLETE)
        v.status, v.approved_by, v.approved_at = DocumentVersion.Status.APPROVED, request.user, now
        v.effective_date = timezone.localdate()
        v.next_review_date = v.effective_date + timedelta(days=30 * d.review_interval_months)
        v.save()
        audit.log("document_version_approved", d, changes={"version": v.number})
        return Response(DocumentSerializer(d, context=self.get_serializer_context()).data)

    @action(detail=True, methods=["get"], url_path=r"versions/(?P<version_id>\d+)/download")
    def download(self, request, pk=None, version_id=None):
        d = self.get_object()
        v = get_object_or_404(DocumentVersion, pk=version_id, document=d)
        if not request.user.is_authenticated and v.status != DocumentVersion.Status.APPROVED:
            raise Http404
        if v.status == DocumentVersion.Status.OBSOLETE:
            audit.log("obsolete_document_opened", d, changes={"version": v.number})
        resp = FileResponse(v.file.open("rb"), as_attachment=False, filename=v.original_name or v.file.name.rsplit("/", 1)[-1])
        return resp
