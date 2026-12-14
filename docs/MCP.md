# Controlar tus flujos con Claude (MCP)

El servidor MCP de Plexo Consulting deja que Claude lea y edite tus flujos del **lienzo**:
listar empresas y flujos, leer un flujo, crear flujos, agregar / editar / borrar pasos, conectar y desconectar,
anotar problemas y documentos, y listar problemas.

Claude solo ve las empresas donde eres miembro y con tu rol en cada una (un lector no puede editar), y solo edita
los flujos de los departamentos donde tú puedes editar.

**Lo que un agente nunca puede hacer** (el servidor lo rechaza aunque el token sea de un administrador): firmar como
revisor, aprobar o publicar una versión oficial, rechazar revisiones, invitar o quitar personas, cambiar roles,
departamentos o permisos, crear empresas o tokens y cambiar contraseñas. Eso lo hace la persona en la app.

## 1. Crea tu token
En la app: **Mi cuenta → Tokens para Claude → Crear token**. Se muestra una sola vez; cópialo.
Puedes revocarlo cuando quieras desde la misma página.

## 2. Agrégalo a Claude Code
```sh
claude mcp add plexo \
  --env PLEXO_TOKEN=plx_tu_token \
  --env PLEXO_URL=http://localhost:8095 \
  -- /ruta/a/plexo-consulting/.venv/bin/python /ruta/a/plexo-consulting/mcp/plexo_mcp.py
```
Opcional: `--env PLEXO_EMPRESA=<id>` para trabajar siempre en una empresa (si no, la activa).

En Claude Desktop, lo mismo en `claude_desktop_config.json` (`command`, `args`, `env`).

## 3. Pídele cosas
- «Lista mis flujos»
- «Crea el flujo Recepción de pedidos con inicio, captura del pedido, una decisión "¿pedido completo?" y liberar la orden»
- «Anota el problema "3 de cada 10 pedidos llegan sin ficha técnica" en la decisión»
- «¿Qué problemas tiene el flujo de tejido?»

## Herramientas
listar_empresas · listar_flujos · leer_flujo · crear_flujo · agregar_paso · editar_paso · borrar_paso ·
conectar · desconectar · anotar_problema · anotar_documento · listar_problemas (con su seguimiento) · seguimiento_problema (estado, acción, responsable, fecha) · editar_ficha (ficha ISO del proceso) · revisiones_documento (historial y enviar a revisión; aprobar lo hace una persona) · anotar_kaizen (mejora sobre un paso, folio KZ) · editar_paso con cuello_botella
