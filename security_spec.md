# Security Specification — SGA-SIM Firestore Rules

## 1. Data Invariants

1. **Identity & Ownership**: Every record (`estabelecimentos`, `produtos`, `parametros_padrao`, `requisicoes`, `laudos`, `rnc`, and user `counters`) MUST store `ownerId == request.auth.uid` on creation, and `ownerId` MUST be immutable after creation.
2. **Verified Email Mandate**: Standard writes and admin overrides MUST require `request.auth != null && request.auth.token.email_verified == true`.
3. **Referential Integrity**:
   - A `produto` cannot be created without an existing `estabelecimento_id` in `/estabelecimentos/{estabelecimento_id}` belonging to the same owner (or admin).
   - A `requisicao` cannot be created without an existing `estabelecimento_id` in `/estabelecimentos/{estabelecimento_id}`, and if `produto_id` is non-empty, `/produtos/{produto_id}` must exist.
   - A `laudo` (`/laudos/{requisicaoId}`) cannot be created without an existing `/requisicoes/{requisicaoId}`.
   - An `rnc` cannot be created without an existing `/requisicoes/{requisicao_id}` whose `status == 'Não Conforme'`.
4. **PII Isolation & Query Enforcement**: `estabelecimentos` and `requisicoes` contain PII (`cnpj_cpf`, `endereco`, `email_laudo`, `email_cobranca`, `email_envio_laudo`). Both `get` and `list` MUST be restricted to `resource.data.ownerId == request.auth.uid` or the verified admin email (`sim.agricultura.camaqua.rs@gmail.com`). No `get()` or `exists()` calls are permitted inside `allow list`.
5. **Terminal State Locking**: A `requisicao` is created with `status == 'Pendente'`. Once `status` becomes `'Conforme'` or `'Não Conforme'`, non-admin users cannot revert or alter `status` (only `isAdmin()` may override terminal status; non-admins may still attach/update `laudo_url`/`laudo_nome`/`has_laudo_arquivo`).
6. **Temporal Integrity**: All `created_at` and `updated_at` fields MUST equal `request.time` on creation, `created_at` is immutable on update, and `updated_at` MUST equal `request.time` on update.
7. **Path & Size Hardening**: Every document ID path variable must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and every string/map field has strict `.size()` bounds.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)

1. **Unauthenticated Read/Write**: Unauthenticated user attempts `get` or `list` on `/estabelecimentos`.
2. **Unverified Email Spoofing**: Authenticated user with `email: "sim.agricultura.camaqua.rs@gmail.com"` and `email_verified: false` attempts to `list` or `update` `/requisicoes`.
3. **Identity Spoofing on Create**: User `uid-A` creates an `estabelecimento` with `ownerId: "uid-B"`.
4. **Shadow Field Injection**: User creates a `requisicao` with an unexpected ghost field `isVerified: true`.
5. **Orphaned Produto**: User creates a `produto` referencing non-existent `estabelecimento_id: "non-existent-id"`.
6. **Cross-Owner Reference Hijack**: User `uid-A` creates a `requisicao` referencing `estabelecimento_id` owned by `uid-B`.
7. **Terminal Status Bypass**: Non-admin owner updates a `requisicao` whose existing `status` is `'Conforme'` back to `'Pendente'`.
8. **RNC on Pending Requisicao**: User attempts to create an `rnc` for a `requisicao` whose `status` is `'Pendente'` instead of `'Não Conforme'`.
9. **Oversized String / Resource Poisoning**: User attempts to create an `estabelecimento` with `nome` > 200 chars or doc ID > 128 chars (`..` or special characters).
10. **Immutable Field Tampering**: User attempts to update `created_at` or `ownerId` on an existing `rnc` or `estabelecimento`.
11. **Client Timestamp Forgery**: User creates a `requisicao` with a forged past `created_at` timestamp instead of `serverTimestamp()` (`request.time`).
12. **Privilege Escalation**: Non-admin user attempts to write `/admins/{uid}` to grant themselves admin privileges.
