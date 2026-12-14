<div align="center">

# Plexo Flow

**Map your processes, walk the floor, and turn every flow into controlled documents.**
**Mapea tus procesos, recórrelos en piso y convierte cada flujo en documentos controlados.**

Swimlane flows · work steps from the floor · findings with photo and video evidence · procedures, process sheets and work instructions · ISO 9001-style revision control

[English](#english) · [Español](#español) · [License: AGPL-3.0](LICENSE)

![Process canvas](docs/img/lienzo.png)

</div>

---

## English

Plexo Flow is an open-source tool for **quality and operations teams** who need to document how the business really works, from the macro process down to the work steps of a single station, and keep it alive.

### What it does

| | |
|---|---|
| **Process canvas** | Swimlane diagrams by area with ASME-style symbols (operation, transport, inspection, wait, storage, decision). Every step carries work and wait time and value class (VA / NNVA / NVA). The tool computes the critical path, % value added, handoffs and the bottleneck. |
| **Macro → subprocess → work steps** | Any step can be detailed as a subprocess (up to 3 levels). Its time rolls up to the parent box and its code is derived from the parent (`PRO-PRD-001.04`). |
| **Floor walk (Recorrido)** | Made for a phone or tablet: pick an area, tap an activity and record its work steps with a stopwatch, up to 3 photos and a 60 s video, who does it (job position) and the key point. |
| **Findings** | Report issues on the exact step where they happen. Closing a finding requires a comment and evidence; who reported it and who resolved it are recorded. |
| **Controlled documents** | Each flow generates its **procedure (PRO)**, **process sheet (HP)** and, for subprocesses, a **work instruction (IT)** with a station mode for the shop floor. Draft → review → approval with signature, superseded revisions kept, "what changed" diff. |
| **Official documents list** | The master list of documents, generated automatically: code, revision, status, effective date, next review. |
| **Teams** | Companies with isolated data, invitations, roles (read-only, quality, editor, owner, admin). |
| **Claude / MCP** | An MCP server so AI agents can read and edit flows with a personal token, under the same role rules. See [docs/MCP.md](docs/MCP.md). |

<table>
<tr>
<td width="50%"><img src="docs/img/ficha-paso.png" alt="Step page with findings and evidence"><br><sub>Step page: findings with photo and video evidence</sub></td>
<td width="50%"><img src="docs/img/instruccion-trabajo.png" alt="Work instruction"><br><sub>Work instruction generated from the work steps</sub></td>
</tr>
<tr>
<td><img src="docs/img/modo-estacion.png" alt="Station mode on a tablet"><br><sub>Station mode on a tablet</sub></td>
<td><img src="docs/img/hoja-proceso.png" alt="Process sheet"><br><sub>Process sheet (HP)</sub></td>
</tr>
</table>

<p align="center"><img src="docs/img/recorrido-celular.png" width="300" alt="Floor walk on a phone"><br><sub>Floor walk on a phone</sub></p>

### Stack

Django 5 + Django REST Framework · PostgreSQL (SQLite for local tests) · React 18 + TypeScript + Vite + Tailwind · [React Flow](https://reactflow.dev) for the canvas · gunicorn + WhiteNoise · MCP server built on the official `mcp` SDK.

### Run it locally

```sh
python3.12 -m venv .venv
.venv/bin/pip install -r backend/requirements/base.txt -r backend/requirements/dev.txt
(cd frontend && npm ci)
cd backend
export DJANGO_SETTINGS_MODULE=config.settings.development LEANFLOW_DB=sqlite
../.venv/bin/python manage.py migrate
../.venv/bin/python manage.py create_admin <user>
../.venv/bin/python manage.py seed_demo --owner <user>   # example textile plant
cd ..
./start.sh          # http://localhost:5175   ·   ./start.sh stop
```

Production-like on your machine (built frontend, gunicorn, `DEBUG` off): `./servir.sh` → `http://localhost:8097`.

### Self-host

`deploy/` contains a `docker-compose.yml` (app + PostgreSQL 16), an install script and an nginx example for serving the app under a sub-path (`LEANFLOW_BASE_PATH=/flow`). Secrets are generated on the server on first install and never leave it. See the configuration table below.

### Tests

```sh
DJANGO_SETTINGS_MODULE=config.settings.test .venv/bin/python -m pytest -q backend
(cd frontend && npx tsc --noEmit)
```

---

## Español

Plexo Flow es una herramienta de código abierto para **equipos de calidad y operaciones** que necesitan documentar cómo funciona de verdad el negocio, del proceso macro hasta los pasos de trabajo de una estación, y mantenerlo vivo.

- **Lienzo de procesos** con carriles por área y símbolos ASME; tiempos, clase de valor, ruta crítica, % de valor agregado y cuello de botella.
- **Macro → subproceso → pasos de trabajo**, hasta 3 niveles, con código derivado y tiempos que suben al proceso padre.
- **Recorrido en piso** desde el celular o la tablet: cronómetro, fotos, video, quién lo hace y punto clave.
- **Findings (hallazgos)** en el paso exacto donde ocurren; para cerrarlos se exige comentario y evidencia.
- **Documentos controlados**: procedimiento (PRO), hoja de proceso (HP) e instrucción de trabajo (IT) con modo estación; borrador → revisión → aprobación con firma.
- **Documentos oficiales**: la lista maestra se genera sola.
- **Equipos** con datos separados por empresa y roles.
- **MCP** para conectar agentes de IA con tu token y tu rol. Ver [docs/MCP.md](docs/MCP.md).

Para correrlo en tu máquina sigue los pasos de la sección en inglés: son los mismos comandos.

---

## Configuration / Configuración

| Variable | Purpose |
|---|---|
| `LEANFLOW_SECRET_KEY` | Django secret key (required in production) |
| `LEANFLOW_ALLOWED_HOSTS` | Allowed hostnames, comma-separated |
| `LEANFLOW_DB` | `sqlite` for local tests; PostgreSQL by default |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT` | PostgreSQL connection |
| `LEANFLOW_GUEST_MODE` | `1` lets anonymous visitors read approved flows |
| `LEANFLOW_ADMIN_PASSWORD` | Password for `create_admin` without typing it |
| `LEANFLOW_CSRF_ORIGINS` | Full origins the app is served from, comma-separated |
| `LEANFLOW_PUBLIC_URL` | Public URL used in e-mail links |
| `LEANFLOW_BASE_PATH` | Sub-path behind the proxy (e.g. `/flow`); empty = root |
| `LEANFLOW_VERIFICAR_CORREO` | `1` requires e-mail verification on sign-up |
| `LEANFLOW_EMAIL_BACKEND`, `LEANFLOW_EMAIL_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_TLS` | SMTP |
| `LEANFLOW_HTTPS` | `1` (production default): secure cookies and HSTS |

Never commit real values.

## Contributing · Security · License

- [CONTRIBUTING.md](CONTRIBUTING.md): how to propose changes.
- [SECURITY.md](SECURITY.md): how to report a vulnerability privately.
- Licensed under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)). You can use, study, modify and self-host it freely. If you offer a modified version to others over a network, you must share your changes under the same license.

Made by Plexo Consulting · [plexoconsulting.com/flow](https://plexoconsulting.com/flow/)
