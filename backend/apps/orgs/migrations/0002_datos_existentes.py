"""Instalaciones que ya tenían datos (antes había una sola empresa): todo pasa a una empresa inicial,
y cada usuario existente queda como miembro con el rol que tenía."""
from django.db import migrations

RAICES = [("processes", "Process"), ("kaizen", "Kaizen"), ("kaizen", "ImprovementTarget"), ("documents", "Document"),
          ("metrics", "DataSource"), ("metrics", "Metric"), ("control", "Indicator"), ("core", "Sequence"), ("audit", "AuditEntry")]


def asignar(apps, schema_editor):
    Organization = apps.get_model("orgs", "Organization")
    Membership = apps.get_model("orgs", "Membership")
    Profile = apps.get_model("accounts", "Profile")
    User = apps.get_model("auth", "User")
    hay_datos = any(apps.get_model(a, m)._base_manager.exists() for a, m in RAICES) or User.objects.exists()
    if not hay_datos:
        return
    org = Organization.objects.create(name="Mi empresa", slug="mi-empresa")
    for a, m in RAICES:
        apps.get_model(a, m)._base_manager.filter(organization__isnull=True).update(organization=org)
    for u in User.objects.all():
        p = Profile.objects.filter(user=u).first()
        role = "admin" if u.is_superuser else (p.role if p else "viewer")
        Membership.objects.get_or_create(organization=org, user=u, defaults={"role": role})
        if p:
            Profile.objects.filter(pk=p.pk).update(active_org=org)


class Migration(migrations.Migration):
    dependencies = [
        ("orgs", "0001_initial"),
        ("accounts", "0003_profile_active_org"),
        ("audit", "0002_auditentry_organization"),
        ("core", "0002_sequence_organization_alter_sequence_prefix_and_more"),
        ("processes", "0003_process_organization_alter_process_code_and_more"),
        ("kaizen", "0004_improvementtarget_organization_kaizen_organization_and_more"),
        ("metrics", "0002_datasource_organization_metric_organization_and_more"),
        ("documents", "0003_document_organization_alter_document_code_and_more"),
        ("control", "0002_indicator_organization"),
    ]
    operations = [migrations.RunPython(asignar, migrations.RunPython.noop)]
