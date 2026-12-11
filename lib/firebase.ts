// lib/firebase.ts

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, type User } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDoc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

function initDb(): Firestore {
  const settings =
    typeof window !== 'undefined' ? { experimentalForceLongPolling: true } : {};
  try {
    return initializeFirestore(app, settings, firebaseConfig.firestoreDatabaseId);
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = initDb();
export const auth = getAuth(app);

export const ADMIN_EMAIL = 'sim.agricultura.camaqua.rs@gmail.com';
export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
export const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

export type UserRole =
  | 'admin'
  | 'servidor'
  | 'user'
  | 'visualizador'
  | 'pendente'
  | 'bloqueado';

export interface UserPermissions {
  ver_todos_registros: boolean;
  criar_requisicoes: boolean;
  editar_laudos_status: boolean;
  gerenciar_cadastros: boolean;
  gerenciar_rnc: boolean;
  importar_dados: boolean;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName?: string | null;
  photoURL?: string | null;
  authProvider?: string | null;
  role: UserRole;
  ativo?: boolean;
  permissoes?: Partial<UserPermissions> | null;
  aprovado_por?: string | null;
  aprovado_em?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  last_login_at?: unknown;
}

export const DEFAULT_ADMIN_PERMISSIONS: UserPermissions = {
  ver_todos_registros: true,
  criar_requisicoes: true,
  editar_laudos_status: true,
  gerenciar_cadastros: true,
  gerenciar_rnc: true,
  importar_dados: true,
};

export const DEFAULT_SERVIDOR_PERMISSIONS: UserPermissions = {
  ver_todos_registros: true,
  criar_requisicoes: true,
  editar_laudos_status: true,
  gerenciar_cadastros: true,
  gerenciar_rnc: true,
  importar_dados: false,
};

export const DEFAULT_VISUALIZADOR_PERMISSIONS: UserPermissions = {
  ver_todos_registros: true,
  criar_requisicoes: false,
  editar_laudos_status: false,
  gerenciar_cadastros: false,
  gerenciar_rnc: false,
  importar_dados: false,
};

export const EMPTY_PERMISSIONS: UserPermissions = {
  ver_todos_registros: false,
  criar_requisicoes: false,
  editar_laudos_status: false,
  gerenciar_cadastros: false,
  gerenciar_rnc: false,
  importar_dados: false,
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrador',
  servidor: 'Servidor / Fiscal',
  user: 'Operador (Legado)',
  visualizador: 'Somente Leitura',
  pendente: 'Aguardando Aprovação',
  bloqueado: 'Bloqueado',
};

export function isUserAdmin(email?: string | null): boolean {
  return (email || '').toLowerCase() === ADMIN_EMAIL;
}

export function resolveEffectivePermissions(
  email?: string | null,
  profile?: UserProfile | null
): UserPermissions {
  if (isUserAdmin(email) || profile?.role === 'admin') {
    return { ...DEFAULT_ADMIN_PERMISSIONS };
  }
  if (!profile || profile.role === 'pendente' || profile.role === 'bloqueado' || profile.ativo === false) {
    return { ...EMPTY_PERMISSIONS };
  }
  if (profile.role === 'visualizador') {
    return {
      ...EMPTY_PERMISSIONS,
      ver_todos_registros: Boolean(profile.permissoes?.ver_todos_registros ?? true),
    };
  }
  if (!profile.permissoes) {
    // Legacy role === 'user' without explicit map
    return {
      ver_todos_registros: false,
      criar_requisicoes: true,
      editar_laudos_status: true,
      gerenciar_cadastros: true,
      gerenciar_rnc: true,
      importar_dados: false,
    };
  }
  return {
    ver_todos_registros: Boolean(profile.permissoes.ver_todos_registros),
    criar_requisicoes: Boolean(profile.permissoes.criar_requisicoes),
    editar_laudos_status: Boolean(profile.permissoes.editar_laudos_status),
    gerenciar_cadastros: Boolean(profile.permissoes.gerenciar_cadastros),
    gerenciar_rnc: Boolean(profile.permissoes.gerenciar_rnc),
    importar_dados: Boolean(profile.permissoes.importar_dados),
  };
}

export function getFriendlyAuthErrorMessage(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const msg = error instanceof Error ? error.message : String(error || '');

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'O login por E-mail e Senha ainda não foi ativado no Firebase Console. Peça ao administrador para habilitar "E-mail/senha" em Authentication → Sign-in method.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha inválidos. Verifique os dados informados.';
    case 'auth/email-already-in-use':
      return 'Este e-mail já está cadastrado. Tente entrar com sua senha ou use "Esqueci minha senha".';
    case 'auth/weak-password':
      return 'A senha deve ter pelo menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'O endereço de e-mail informado não é válido.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Aguarde alguns minutos antes de tentar novamente.';
    case 'auth/user-disabled':
      return 'Esta conta foi desativada no sistema de autenticação.';
    case 'auth/popup-closed-by-user':
      return 'A janela de login foi fechada antes de concluir a autenticação.';
    default:
      return msg || 'Não foi possível concluir a autenticação.';
  }
}

export function isQuotaExceededError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error || '');
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    combined.includes('resource-exhausted') ||
    combined.includes('quota exceeded') ||
    combined.includes('free daily')
  );
}

export function getFriendlyFirestoreErrorMessage(error: unknown): string {
  if (isQuotaExceededError(error)) {
    return `Cota diária gratuita do Firestore (plano Starter/Spark Enterprise) atingida. O limite reinicia à meia-noite (horário do Pacífico). Para continuar imediatamente, faça upgrade em: ${FIRESTORE_UPGRADE_URL}`;
  }
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed?.error) {
      if (isQuotaExceededError(parsed.error)) {
        return `Cota diária gratuita do Firestore (plano Starter/Spark Enterprise) atingida. O limite reinicia à meia-noite (horário do Pacífico). Upgrade: ${FIRESTORE_UPGRADE_URL}`;
      }
      if (parsed.error.toLowerCase().includes('missing or insufficient permissions')) {
        return `Permissão insuficiente ou validação bloqueada ao gravar em "${parsed.path || 'coleção'}" (${parsed.operationType || 'write'}). Verifique se sua conta Google está verificada e se o estabelecimento/produto selecionado existe e pertence ao seu usuário.`;
      }
      return `Erro no Firestore (${parsed.operationType || 'operação'} em ${parsed.path || 'coleção'}): ${parsed.error}`;
    }
  } catch {
    // plain message
  }
  if (raw.toLowerCase().includes('missing or insufficient permissions')) {
    return 'Permissão insuficiente ou validação bloqueada no Firestore. Recarregue a página e tente novamente.';
  }
  return raw;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (connectionTested || typeof window === 'undefined') return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export interface EnsureUserProfileResult {
  ok: boolean;
  error?: string;
}

const ensuredUserProfiles = new Set<string>();
const pendingUserProfiles = new Map<string, Promise<EnsureUserProfileResult>>();

export async function ensureUserProfile(user: User | null): Promise<EnsureUserProfileResult> {
  if (!user || !user.uid || user.emailVerified === false || !user.email) {
    return { ok: false, error: 'unverified-or-missing-auth' };
  }
  if (ensuredUserProfiles.has(user.uid)) {
    return { ok: true };
  }

  const existingPromise = pendingUserProfiles.get(user.uid);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<EnsureUserProfileResult> => {
    const userRef = doc(db, 'users', user.uid);
    try {
      const safeEmail = sanitizeRequiredText(user.email, 200);
      if (!safeEmail || safeEmail.length < 3) {
        return { ok: false, error: 'invalid-email' };
      }
      const safeDisplayName = sanitizeText(user.displayName, 200);
      const safePhotoURL = sanitizeText(user.photoURL, 1000);
      const safeProvider = sanitizeText(user.providerData?.[0]?.providerId || 'password', 50);
      const adminByEmail = isUserAdmin(safeEmail);

      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        await setDoc(
          userRef,
          {
            uid: user.uid,
            email: safeEmail,
            displayName: safeDisplayName,
            photoURL: safePhotoURL,
            authProvider: safeProvider,
            role: adminByEmail ? 'admin' : 'pendente',
            ativo: adminByEmail,
            permissoes: adminByEmail ? DEFAULT_ADMIN_PERMISSIONS : null,
            created_at: serverTimestamp(),
            updated_at: serverTimestamp(),
            last_login_at: serverTimestamp(),
          },
          { merge: true }
        );
        ensuredUserProfiles.add(user.uid);
        return { ok: true };
      }

      const existingData = snap.data();
      const needsAdminUpgrade =
        adminByEmail &&
        (existingData.role !== 'admin' || existingData.ativo !== true || !existingData.permissoes);

      const needsSync =
        needsAdminUpgrade ||
        existingData.email !== safeEmail ||
        (existingData.displayName ?? null) !== safeDisplayName ||
        (existingData.photoURL ?? null) !== safePhotoURL ||
        (existingData.authProvider ?? null) !== safeProvider;

      if (needsSync) {
        const patch: Record<string, unknown> = {
          email: safeEmail,
          displayName: safeDisplayName,
          photoURL: safePhotoURL,
          authProvider: safeProvider,
          updated_at: serverTimestamp(),
          last_login_at: serverTimestamp(),
        };
        if (needsAdminUpgrade) {
          patch.role = 'admin';
          patch.ativo = true;
          patch.permissoes = DEFAULT_ADMIN_PERMISSIONS;
        }
        await setDoc(userRef, patch, { merge: true });
      }

      ensuredUserProfiles.add(user.uid);
      return { ok: true };
    } catch (error) {
      const friendly = getFriendlyFirestoreErrorMessage(error);
      console.warn(
        `[ensureUserProfile] Aviso ao sincronizar perfil users/${user.uid}:`,
        friendly
      );
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      pendingUserProfiles.delete(user.uid);
    }
  })();

  pendingUserProfiles.set(user.uid, task);
  return task;
}

export async function getNextSequenceNumber(
  uid: string,
  counterName: 'requisicoes' | 'rnc'
): Promise<number> {
  const path = `users/${uid}/counters/${counterName}`;
  const counterRef = doc(db, 'users', uid, 'counters', counterName);
  try {
    const nextVal = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      if (!snap.exists()) {
        tx.set(counterRef, {
          count: 1,
          ownerId: uid,
          updated_at: serverTimestamp(),
        });
        return 1;
      }
      const rawCount = Number(snap.data().count || 0);
      const current = Number.isFinite(rawCount) && rawCount >= 0 ? Math.floor(rawCount) : 0;
      const updated = Math.min(Math.max(1, current + 1), 10000000);
      tx.update(counterRef, {
        count: updated,
        updated_at: serverTimestamp(),
      });
      return updated;
    });
    return nextVal;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncSequenceCounter(
  uid: string,
  counterName: 'requisicoes' | 'rnc',
  minCount: number
): Promise<number> {
  if (minCount < 1) return 0;
  const safeMin = Math.min(Math.floor(minCount), 10000000);
  const path = `users/${uid}/counters/${counterName}`;
  const counterRef = doc(db, 'users', uid, 'counters', counterName);
  try {
    const finalVal = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      if (!snap.exists()) {
        tx.set(counterRef, {
          count: safeMin,
          ownerId: uid,
          updated_at: serverTimestamp(),
        });
        return safeMin;
      }
      const rawCount = Number(snap.data().count || 0);
      const current = Number.isFinite(rawCount) && rawCount >= 0 ? Math.floor(rawCount) : 0;
      if (current >= safeMin) {
        return current;
      }
      tx.update(counterRef, {
        count: safeMin,
        updated_at: serverTimestamp(),
      });
      return safeMin;
    });
    return finalVal;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function getUtf8ByteLength(value: string): number {
  if (utf8Encoder) {
    return utf8Encoder.encode(value).length;
  }
  return value.length;
}

function truncateUtf8Safe(value: string, maxLength: number): string {
  let out = value.slice(0, maxLength);
  if (!utf8Encoder) return out;
  while (out.length > 0 && utf8Encoder.encode(out).length > maxLength) {
    out = out.slice(0, -1);
  }
  return out;
}

export function sanitizeText(value: unknown, maxLength: number): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  return truncateUtf8Safe(trimmed, maxLength);
}

export function sanitizeRequiredText(value: unknown, maxLength: number): string {
  if (value === null || value === undefined) return '';
  return truncateUtf8Safe(String(value).trim(), maxLength);
}

export function formatFirestoreDate(input: unknown): string {
  if (!input) return 'Não informado';
  try {
    if (input instanceof Timestamp) {
      return input.toDate().toLocaleDateString('pt-BR');
    }
    if (typeof input === 'object' && input !== null && 'seconds' in input) {
      const ts = input as { seconds: number };
      return new Date(ts.seconds * 1000).toLocaleDateString('pt-BR');
    }
    if (typeof input === 'string') {
      if (input.length < 10) return input || 'Não informado';
      const parsed = new Date(input);
      if (isNaN(parsed.getTime())) return input;
      return parsed.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
    }
    return String(input);
  } catch {
    return String(input);
  }
}

export function extractYearFromFirestoreDate(input: unknown): number {
  try {
    if (input instanceof Timestamp) {
      return input.toDate().getFullYear();
    }
    if (typeof input === 'object' && input !== null && 'seconds' in input) {
      const ts = input as { seconds: number };
      return new Date(ts.seconds * 1000).getFullYear();
    }
    if (typeof input === 'string') {
      const parsed = new Date(input);
      if (!isNaN(parsed.getTime())) return parsed.getFullYear();
    }
  } catch {
    // ignore
  }
  return new Date().getFullYear();
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}
