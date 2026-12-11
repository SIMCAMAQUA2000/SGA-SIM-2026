// firestore.rules.test.ts
// Dirty Dozen Security Test Specification for SGA-SIM Firestore Rules

export interface DirtyDozenTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: {
    uid: string | null;
    email?: string;
    email_verified?: boolean;
  };
  docId?: string;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated list on estabelecimentos (PII isolation)',
    collection: 'estabelecimentos',
    operation: 'list',
    auth: { uid: null },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Email spoofing with email_verified=false',
    collection: 'requisicoes',
    operation: 'list',
    auth: {
      uid: 'attacker-uid',
      email: 'sim.agricultura.camaqua.rs@gmail.com',
      email_verified: false,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Identity spoofing: ownerId mismatch on create',
    collection: 'estabelecimentos',
    operation: 'create',
    docId: 'est-spoof',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      nome: 'Frigorífico Teste',
      ownerId: 'user-b',
      created_at: 'SERVER_TIMESTAMP',
      updated_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow field injection on requisicao create',
    collection: 'requisicoes',
    operation: 'create',
    docId: 'req-shadow',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      numero: 1,
      tipo_analise: 'AGUA',
      estabelecimento_id: 'est-1',
      estabelecimento_nome: 'Teste',
      status: 'Pendente',
      parametros: { analise_ph: true },
      isVerified: true,
      ownerId: 'user-a',
      created_at: 'SERVER_TIMESTAMP',
      updated_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned produto referencing missing estabelecimento',
    collection: 'produtos',
    operation: 'create',
    docId: 'prod-orphan',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      estabelecimento_id: 'missing-est',
      numero_registro: '001',
      nome: 'Salame',
      parametros: { analise_umidade: true },
      ownerId: 'user-a',
      created_at: 'SERVER_TIMESTAMP',
      updated_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-owner reference hijack on requisicao',
    collection: 'requisicoes',
    operation: 'create',
    docId: 'req-hijack',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      numero: 1,
      tipo_analise: 'AGUA',
      estabelecimento_id: 'est-owned-by-b',
      estabelecimento_nome: 'Alvo',
      status: 'Pendente',
      parametros: { analise_ph: true },
      ownerId: 'user-a',
      created_at: 'SERVER_TIMESTAMP',
      updated_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Terminal state reversal by non-admin user',
    collection: 'requisicoes',
    operation: 'update',
    docId: 'req-conforme',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      status: 'Pendente',
      updated_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Creating RNC for Pendente requisicao',
    collection: 'rnc',
    operation: 'create',
    docId: 'rnc-invalid',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      requisicao_id: 'req-pendente',
      numero: 1,
      descricao_nao_conformidade: 'Teste',
      acoes_corretivas: 'Teste',
      ownerId: 'user-a',
      created_at: 'SERVER_TIMESTAMP',
      updated_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Resource poisoning via oversized nome (>200 chars)',
    collection: 'estabelecimentos',
    operation: 'create',
    docId: 'est-long',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      nome: 'A'.repeat(250),
      ownerId: 'user-a',
      created_at: 'SERVER_TIMESTAMP',
      updated_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable ownerId / created_at tampering on update',
    collection: 'estabelecimentos',
    operation: 'update',
    docId: 'est-1',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      ownerId: 'user-b',
      updated_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client timestamp forgery on create',
    collection: 'estabelecimentos',
    operation: 'create',
    docId: 'est-time',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      nome: 'Laticínio Teste',
      ownerId: 'user-a',
      created_at: '2020-01-01T00:00:00.000Z',
      updated_at: '2020-01-01T00:00:00.000Z',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Privilege escalation writing /admins/{uid}',
    collection: 'admins',
    operation: 'create',
    docId: 'user-a',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      role: 'admin',
      email: 'a@example.com',
      created_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Self-assigned admin role escalation on /users/{uid}',
    collection: 'users',
    operation: 'create',
    docId: 'user-a',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      uid: 'user-a',
      email: 'a@example.com',
      role: 'admin',
      created_at: 'SERVER_TIMESTAMP',
      updated_at: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Cross-user PII read on /users/{otherUid}',
    collection: 'users',
    operation: 'get',
    docId: 'user-b',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
];
