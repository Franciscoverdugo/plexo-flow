import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections, connection

from apps.lienzo.calidad import escalar


class Command(BaseCommand):
    help = "Escala reportes sin atender (supervisor, gerencia, vencidos). Con --cada N se repite cada N segundos."

    def add_arguments(self, parser):
        parser.add_argument("--cada", type=int, default=0, help="Repetir cada N segundos (servicio escalador)")

    def handle(self, *args, cada=0, **kw):
        while True:
            close_old_connections()
            try:
                n = escalar()
                if n:
                    self.stdout.write(f"Escalados: {n}")
            except Exception as e:  # el servicio no debe morir por un error de una vuelta
                self.stderr.write(f"Error al escalar: {e}")
                connection.close()  # la siguiente vuelta abre una conexión limpia
            if not cada:
                break
            time.sleep(cada)
