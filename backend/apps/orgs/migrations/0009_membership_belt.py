from django.db import migrations, models


def copiar(apps, schema_editor):
    """La cinta pasa a ser por empresa: cada membresía hereda la cinta que la persona tenía en su perfil."""
    Membership = apps.get_model("orgs", "Membership")
    Profile = apps.get_model("accounts", "Profile")
    cintas = dict(Profile.objects.exclude(belt="").values_list("user_id", "belt"))
    for m in Membership.objects.filter(user_id__in=list(cintas)):
        m.belt = cintas[m.user_id]
        m.save(update_fields=["belt"])


class Migration(migrations.Migration):
    dependencies = [("orgs", "0008_subprocesos_calidad"), ("accounts", "0001_initial")]
    operations = [
        migrations.AddField(model_name="membership", name="belt",
                            field=models.CharField(blank=True, default="", help_text="Cinta (Black Belt…) en ESTA empresa; da derecho a aprobar revisiones aquí", max_length=8)),
        migrations.RunPython(copiar, migrations.RunPython.noop),
    ]
