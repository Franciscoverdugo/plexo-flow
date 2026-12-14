# Compliance matrix

LeanFlow is a tool. A tool cannot be "ISO 9001 certified"; an organization is. This matrix shows, for
each requirement that touches documented information, monitoring and improvement, which module supports
it and how. It also states what is only partly covered and what is left to the organization.

Status: **Met** = the software enforces it. **Supported** = the software gives the means; the organization
must use them. **Partial** = covered in part; the gap is stated.

## 1. Quality management: ISO 9001:2015 = NMX-CC-9001-IMNC-2015 (Mexico) = ANSI/ISO/ASQ Q9001-2015 (USA)

The Mexican and US standards are identical adoptions of ISO 9001:2015, so one row covers all three.

| Clause | Requirement | Module | How it is met | Status |
|---|---|---|---|---|
| 4.4.1 a-c | Determine processes, inputs, outputs, sequence and interaction | Process catalog, SIPOC, swimlane, interfaces | L0 map (management / core / support), process tree with sub-processes, SIPOC per process, process links "output of A feeds B", drill-down from a step to its sub-process | Met |
| 4.4.1 c, 9.1 | Criteria, methods, performance indicators | Process control, Metrics | Indicators per process with target, direction and owner; monthly plan vs actual; control chart; link to read-only database queries | Met |
| 4.4.1 e | Responsibilities and authorities | Process owner, indicator owner, Kaizen owner, roles | Each process, indicator, Kaizen and action has a named owner; role-based permissions | Met |
| 4.4.2 a | Maintain documented information to support operation | Revisions, SOP / documents | Each process is a controlled document; each step can carry its own SOP | Met |
| 4.4.2 b | Retain documented information to show processes run as planned | Failure log, PFMEA, indicator results, audit trail | Records with dates, owners and evidence photos; nothing is overwritten silently | Met |
| 5.3 | Roles, responsibilities and authorities | Users and roles | Administrator, process owner, editor, viewer, guest; Black Belt reviewer flag | Met |
| 6.1 | Actions to address risks and opportunities | PFMEA (AIAG-VDA), Kaizen | Risk per step with Action Priority; high-AP lines open a Kaizen | Supported |
| 6.2 | Quality objectives and planning | Process control, improvement targets | Yearly targets, monthly phasing, owner, how results are evaluated | Supported |
| 7.5.2 | Identification, format, review and approval | Process revisions, documents | Unique codes (PRC-0001, SOP-0001, KZN-0001), revision number, approval with electronic signature, change summary required | Met |
| 7.5.3.1 a | Available and suitable where needed | Guest mode, PDF print | Approved processes readable by guests; print view with document-control header | Met |
| 7.5.3.1 b | Protected (confidentiality, improper use, loss of integrity) | Login, roles, SHA-256 | Session login with lockout; role checks on every write; SHA-256 fingerprint of approved content and of each document file | Met |
| 7.5.3.2 c | Control of changes (version control) | Revisions, diff | One draft at a time; approval supersedes the previous version; step-level diff between any two revisions | Met |
| 7.5.3.2 d | Retention and disposition; prevent unintended use of obsolete information | Superseded revisions, obsolete document versions | Old versions kept and marked superseded / obsolete; only the approved version is offered to guests; opening an obsolete file is audited; retention setting (10 years default) | Met |
| 7.5.3.2 | Documents of external origin | Documents (external reference field) | Reference to the external document and its version | Supported |
| 9.1.1 | What to monitor, methods, when, when to analyze | Process control | Indicator definition (formula, data source), monthly and weekly data, review of exceptions | Met |
| 9.1.3 | Analysis and evaluation | Control charts, bowler, before / after t-test | I-MR chart with Western Electric rules; plan vs actual status; Welch t-test before / after a Kaizen | Met |
| 9.2 | Internal audit | Audit trail, sample "Internal audit" process | Append-only trail of every change supports audits; the audit program itself is a process in the catalog | Supported |
| 9.3 | Management review inputs | Improvement dashboard, scorecard, exceptions | Status of actions, process performance, effectiveness of actions, improvement opportunities in one place | Supported |
| 10.2.1 a-c | React to nonconformity, find the cause, act | Failure log, PFMEA, PDCA actions | Failure with findings and photos; cause and countermeasure in PDCA / Kaizen | Met |
| 10.2.1 d | Review the effectiveness of the corrective action | Kaizen "Check" | A Kaizen cannot close until effectiveness is verified (signed) and open actions are done | Met |
| 10.2.2 | Retain evidence of nonconformities and results of actions | Failure log, Kaizen, audit trail | Kept with author, date and evidence | Met |
| 10.3 | Continual improvement | Kaizen, Black Belt review, improvement dashboard | Anyone proposes; Black Belt reviews; savings validated; results tracked | Met |

## 2. Risk analysis: AIAG & VDA FMEA Handbook (1st ed., 2019)

| Item | How it is met | Status |
|---|---|---|
| Structure / function / failure analysis | PFMEA line per process step: function, failure mode, effect, cause | Met |
| Risk analysis S, O, D 1-10 | Ratings per line; occurrence can be suggested from the failure log (failures in 12 months) | Met |
| Action Priority (H / M / L) instead of RPN | AP computed with the handbook's table; RPN shown only for reference | Met |
| Optimization and re-rating | Recommended action, link to a Kaizen, S / O / D after the action and AP after | Met |
| Special characteristics, full 7-step form | Field for special characteristic; the complete AIAG-VDA form layout is not reproduced | Partial |

## 3. Electronic records and signatures

| Reference | Requirement | How it is met | Status |
|---|---|---|---|
| 21 CFR Part 11 (used as good practice; not a legal requirement for this industry) 11.10(e) | Secure, time-stamped audit trail that does not obscure previous entries | Append-only audit trail; the database model refuses edits and deletes | Met |
| 11.50, 11.200 | Signature shows signer, date / time and meaning; two components | Approvals, effectiveness checks and savings validation require re-entering the password; name, time, meaning and record hash are stored | Met |
| 11.10(d), (g) | Limit access; authority checks | Role checks on every API write; separation of duties (the submitter of a revision cannot approve it unless they own the process) | Met |
| 11.10(k) | Control of system documentation | This repository, README and CHANGELOG | Supported |

## 4. Records integrity in Mexico: NOM-151-SCFI-2016

| Requirement | How it is met | Status |
|---|---|---|
| Integrity of data messages | SHA-256 of approved process content and of each document file, shown on screen and in the print footer | Partial |
| Time-stamp certificate (constancia) from an accredited provider (PSC) | Not issued by the software. If a record must have legal NOM-151 value, send its SHA-256 to a PSC | Not covered |

## 5. Personal data in Mexico: LFPDPPP (2025)

| Requirement | How it is met | Status |
|---|---|---|
| Privacy notice before collecting data | Notice on the login page; controller and contact set in .env | Met |
| Data minimization | Stores only user name, name, e-mail, role, job title and activity | Met |
| ARCO rights (access, rectification, cancellation, opposition) | Administrator edits or deactivates users; audit history keeps the name as required for quality records | Supported |
| Security measures | Login lockout, hashed passwords (PBKDF2), role checks, protected media files | Met |

## 6. Authentication: NIST SP 800-63B-4 (USA)

| Requirement | How it is met | Status |
|---|---|---|
| Minimum 15 characters for single-factor passwords | Password validator min length 15 | Met |
| Blocklist of common / compromised passwords | Django common-password validator | Met |
| No composition rules, no forced periodic change | None configured | Met |
| Rate limiting of failed attempts | 10 login attempts per minute per client; account lock after 5 failures for 15 minutes | Met |
| Multi-factor authentication | Not built in. Put the app behind the company SSO / VPN for MFA | Partial |

## 7. Lean and Six Sigma practice

| Practice | Source | How it is used |
|---|---|---|
| Swimlane and VSM symbols | Value-stream mapping conventions (Rother & Shook, *Learning to See*) | Process, decision, inventory, transport, inspection, Kaizen burst; push, pull, information and rework connectors |
| VA / NVA / NNVA | Lean value classification | Each step classified; % value added and waste time computed per revision |
| Control charts | Western Electric rules (1956); AIAG SPC manual | I-MR chart, 4 rules plus trend; limits can be recalculated after a documented change |
| Bowler chart | Hoshin kanri practice | Plan, actual, performance, G / A / R status, comment per month; red two months running escalates to an A3 / Kaizen |
| Savings | Common CI program practice | Hard, soft and avoidance savings; validated by a Black Belt with data and signature |
| Triple constraint | PMBOK | Time (planned vs actual finish), cost (CPI = budget / actual), scope (% delivered) |

## Sources

- NMX-CC-9001-IMNC-2015: https://www.gob.mx/ and Secretaría de Economía catalog (platiica.economia.gob.mx)
- ANSI/ISO/ASQ Q9001-2015: https://webstore.ansi.org/
- NOM-151-SCFI-2016: Diario Oficial de la Federación, https://www.dof.gob.mx/
- LFPDPPP (2025): Cámara de Diputados, https://www.diputados.gob.mx/LeyesBiblio/
- NIST SP 800-63B-4: https://pages.nist.gov/800-63-4/sp800-63b.html
- 21 CFR Part 11: https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11
- AIAG & VDA FMEA Handbook (2019): https://www.aiag.org/
