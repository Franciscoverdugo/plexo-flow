# Architecture

## Data model (main tables)

- `Process` (tree: `parent`), `ProcessRevision` (JSON content: `sipoc`, `asis`, `tobe`, `unit`; states draft → in_review → approved → superseded), `ProcessLink`.
- `Failure`, `FailurePhoto`, `FailureMode`, `PfmeaItem` (AP per AIAG-VDA), `Proposal` (per step, reviewed by owner / Black Belt).
- `Kaizen` (PDCA stage, Black Belt review, savings claim / validation, triple constraint, `kind` and `charter` reserved for DMAIC), `ActionItem`, `ImprovementTarget`.
- `Indicator`, `IndicatorMonth` (plan / actual / comment), `Observation` (weekly / daily points), `PdcaAction`.
- `Document`, `DocumentVersion` (draft / approved / obsolete, SHA-256).
- `DataSource`, `Metric`, `MetricPoint` (read-only SQL, Welch t-test).
- `AuditEntry` (append-only), `Profile` (role, belt).

## Rules worth knowing

- Writes default to editor role; object rules on top: process owner chain, Black Belt (`belt` black / master), author / owner of the record.
- Approvals, effectiveness checks and savings validation require the password again (`apps/accounts/esign.py`).
- Bowler: up = actual ÷ plan, down = plan ÷ actual, range = 100 % inside; G ≥ 100 %, A ≥ 90 % (per indicator); months after today or before "first judged month" are not judged.
- Control chart: individuals, σ = MR̄ / 1.128, limits ± 3σ, Western Electric rules 1-4 plus 6-point trend; "in control" looks at the last 8 points; limits can restart at `limits_from`.
- Flow metrics are computed the same way in Python (`apps/processes/flow.py`) and in the editor (`frontend/src/editor/engine.ts`).
