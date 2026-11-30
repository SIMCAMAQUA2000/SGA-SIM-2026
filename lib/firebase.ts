// lib/firebase.ts

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const ADMIN_EMAIL = 'sim.agricultura.camaqua.rs@gmail.com';

export function isUserAdmin(email?: string | null): boolean {
  return (email || '').toLowerCase() === ADMIN_EMAIL;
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
      const current = Number(snap.data().count || 0);
      const updated = current + 1;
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

export function sanitizeText(value: string | null | undefined, maxLength: number): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

export function sanitizeRequiredText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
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
