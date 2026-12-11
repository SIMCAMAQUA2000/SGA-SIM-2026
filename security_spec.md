# Security Specification — SGA-SIM Firestore Rules

## 1. Data Invariants

1. **Identity & Ownership**: Every operational record (`estabelecimentos`, `produtos`, `parametros_padrao`, `requisicoes`, `laudos`, `rnc`, and user `counters`) MUST store `ownerId == request.auth.uid` on creation, and `ownerId` MUST be immutable after creation.
2. **Verified Email Mandate**: Standard reads/writes and admin overrides MUST require `request.auth != null && request.auth.token.email_verified == true`.
3. **RBAC & Approval Gate**:
   - Newly self-registered non-admin users (`Google` or `Email/Password`) MUST start as `role: 'pendente'` and `ativo: false` (with `permissoes: null`) and CANNOT elevate their own `role`, `ativo`, or `permissoes` on create or update.
   - Active roles (`admin`, `servidor`, `user`, `visualizador`) and granular permissions (`ver_todos_registros`, `criar_requisicoes`, `editar_laudos_status`, `gerenciar_cadastros`, `gerenciar_rnc`, `importar_dados`) can ONLY be modified by a verified admin (`isAdmin()`).
   - Blocked (`bloqueado` or `ativo: false`) and pending (`pendente`) accounts are denied read/write access across all operational collections.
4. **Referential Integrity**:
   - A `produto` cannot be created without an existing `estabelecimento_id` in `/estabelecimentos/{estabelecimento_id}` accessible to the user.
   - A `requisicao` cannot be created without an existing `estabelecimento_id`, and if `produto_id` is non-empty, `/produtos/{produto_id}` must exist.
   - A `laudo` (`/laudos/{requisicaoId}`) cannot be created without an existing `/requisicoes/{requisicaoId}`, and chunked parts (`/laudos/{requisicaoId}/partes/{parteId}`) require an existing `/laudos/{requisicaoId}` and enforce bounded chunk size (`<= 750,000` chars, index `0..25`).
   - An `rnc` cannot be created without an existing `/requisicoes/{requisicao_id}` whose `status == 'Não Conforme'`.
5. **PII Isolation & Query Enforcement**: `users`, `estabelecimentos`, `requisicoes`, `laudos` (including `/laudos/{requisicaoId}/partes`), and `rnc` restrict `get` and `list` to `isAdmin()`, approved global readers (`canGlobalRead()`), or the record owner (`existing().ownerId == request.auth.uid`). `users` list is restricted to `isAdmin()` or self (`existing().uid == request.auth.uid`).
6. **Immutable Security Audit Log**: `/auditoria_seguranca/{logId}` is readable and appendable ONLY by verified admins (`isAdmin()`), with `ator_uid == request.auth.uid` and `created_at == request.time`, and `update`/`delete` are unconditionally denied (`false`).
7. **Terminal State Locking**: Once a `requisicao` reaches `'Conforme'` or `'Não Conforme'`, non-admin users cannot alter `status` (only `isAdmin()` may override terminal status), though authorized staff may still attach Drive folder and file links (`drive_req_folder_*`, `drive_req_pdf_*`, `drive_analise_folder_*`, `drive_laudo_file_id`, `laudo_url`).
8. **Temporal Integrity & Path Hardening**: Every document ID path variable must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars), every string/map field has strict `.size()` bounds, Drive folder/file IDs validate `isValidId()` and Drive URLs are restricted to HTTPS `https://drive.google.com/` strings <= 500 chars, `/configuracoes/{configId}` is writable only by `isAdmin()`, and `created_at`/`updated_at` enforce `request.time`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)

1. **Unauthenticated Read/Write**: Unauthenticated user attempts `get` or `list` on `/estabelecimentos`.
2. **Unverified Email Spoofing**: Authenticated user with `email: "sim.agricultura.camaqua.rs@gmail.com"` and `email_verified: false` attempts to `list` or `update` `/requisicoes`.
3. **Self-Assigned Admin/Active Role on Signup**: Non-admin user creates `/users/{uid}` with `role: "admin"` or `ativo: true`.
4. **Self-Privilege Escalation on Update**: Approved `servidor` updates their own `/users/{uid}` doc to grant `role: "admin"` or `permissoes.ver_todos_registros: true`.
5. **Pending/Blocked User Mutation**: User with `role: "pendente"` or `role: "bloqueado"` attempts to create or list `/requisicoes`.
6. **Identity Spoofing & Cross-Owner Hijack**: User `uid-A` creates an `estabelecimento` with `ownerId: "uid-B"` or references an inaccessible establishment.
7. **Shadow Field Injection**: User creates a `requisicao` with an unexpected ghost field `isVerified: true`.
8. **Orphaned Produto**: User creates a `produto` referencing non-existent `estabelecimento_id: "non-existent-id"`.
9. **Terminal Status Bypass**: Non-admin updates a `requisicao` whose existing `status` is `'Conforme'` back to `'Pendente'`.
10. **RNC on Pending Requisicao**: User attempts to create an `rnc` for a `requisicao` whose `status` is `'Pendente'`.
11. **Audit Log Tampering**: Even an admin attempts `update` or `delete` on `/auditoria_seguranca/{logId}`.
12. **Privilege Escalation on `/admins`**: Non-admin user attempts to write `/admins/{uid}` to grant themselves admin privileges.
