// lib/laudoStorage.ts

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, fileToDataUrl } from '@/lib/firebase';

export const MAX_LAUDO_SINGLE_DOC_BYTES = 650 * 1024;
export const MAX_LAUDO_FIRESTORE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_LAUDO_DRIVE_BYTES = 25 * 1024 * 1024; // 25 MB
const LAUDO_CHUNK_CHAR_SIZE = 700000;
const MAX_LAUDO_CHUNKS = 25;

export function formatFileSizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.0', '')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export async function saveLaudoFileToFirestore(params: {
  requisicaoId: string;
  ownerId: string;
  file: File;
  canGlobalRead: boolean;
  currentUid: string;
}): Promise<{ nome: string; fileSize: number; chunked: boolean }> {
  const { requisicaoId, ownerId, file, canGlobalRead, currentUid } = params;

  if (file.size <= 0) {
    throw new Error('O arquivo selecionado está vazio.');
  }
  if (file.size > MAX_LAUDO_FIRESTORE_BYTES) {
    throw new Error(
      `O arquivo excede o limite de 10 MB para armazenamento direto (${formatFileSizeLabel(
        file.size
      )}). Conecte o Google Drive para enviar arquivos de até 25 MB.`
    );
  }

  const dataUrl = await fileToDataUrl(file);
  const nomeSanitizado = file.name.slice(0, 255);
  const contentType = (file.type || 'application/octet-stream').slice(0, 100);
  const laudoRef = doc(db, 'laudos', requisicaoId);
  const existingSnap = await getDoc(laudoRef);
  const effectiveOwnerId = existingSnap.exists()
    ? String(existingSnap.data().ownerId || ownerId)
    : ownerId;

  const isSingleDoc = dataUrl.length <= 880000;

  if (isSingleDoc) {
    if (existingSnap.exists()) {
      await updateDoc(laudoRef, {
        nome: nomeSanitizado,
        content_type: contentType,
        data_url: dataUrl,
        chunked: false,
        total_chunks: 0,
        file_size: file.size,
        updated_at: serverTimestamp(),
      });
      if (existingSnap.data()?.chunked) {
        await cleanupLaudoChunks({
          requisicaoId,
          keepCount: 0,
          canGlobalRead,
          currentUid,
        });
      }
    } else {
      await setDoc(laudoRef, {
        requisicao_id: requisicaoId,
        nome: nomeSanitizado,
        content_type: contentType,
        data_url: dataUrl,
        chunked: false,
        total_chunks: 0,
        file_size: file.size,
        ownerId: effectiveOwnerId,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    return { nome: nomeSanitizado, fileSize: file.size, chunked: false };
  }

  const chunks: string[] = [];
  for (let offset = 0; offset < dataUrl.length; offset += LAUDO_CHUNK_CHAR_SIZE) {
    chunks.push(dataUrl.slice(offset, offset + LAUDO_CHUNK_CHAR_SIZE));
  }

  if (chunks.length > MAX_LAUDO_CHUNKS) {
    throw new Error(
      'Arquivo muito grande após codificação (máximo 10 MB no banco ou 25 MB via Google Drive).'
    );
  }

  if (existingSnap.exists()) {
    await updateDoc(laudoRef, {
      nome: nomeSanitizado,
      content_type: contentType,
      data_url: 'CHUNKED',
      chunked: true,
      total_chunks: chunks.length,
      file_size: file.size,
      updated_at: serverTimestamp(),
    });
  } else {
    await setDoc(laudoRef, {
      requisicao_id: requisicaoId,
      nome: nomeSanitizado,
      content_type: contentType,
      data_url: 'CHUNKED',
      chunked: true,
      total_chunks: chunks.length,
      file_size: file.size,
      ownerId: effectiveOwnerId,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  }

  const batch = writeBatch(db);
  chunks.forEach((chunkStr, idx) => {
    const parteId = `parte_${String(idx).padStart(3, '0')}`;
    const parteRef = doc(db, 'laudos', requisicaoId, 'partes', parteId);
    batch.set(parteRef, {
      requisicao_id: requisicaoId,
      index: idx,
      chunk: chunkStr,
      ownerId: effectiveOwnerId,
      created_at: serverTimestamp(),
    });
  });
  await batch.commit();

  if (existingSnap.exists() && Number(existingSnap.data()?.total_chunks || 0) > chunks.length) {
    await cleanupLaudoChunks({
      requisicaoId,
      keepCount: chunks.length,
      canGlobalRead,
      currentUid,
    });
  }

  return { nome: nomeSanitizado, fileSize: file.size, chunked: true };
}

async function cleanupLaudoChunks(params: {
  requisicaoId: string;
  keepCount: number;
  canGlobalRead: boolean;
  currentUid: string;
}): Promise<void> {
  const { requisicaoId, keepCount, canGlobalRead, currentUid } = params;
  const partesCol = collection(db, 'laudos', requisicaoId, 'partes');
  const q = canGlobalRead
    ? query(partesCol)
    : query(partesCol, where('ownerId', '==', currentUid));
  const snap = await getDocs(q).catch(() => null);
  if (!snap || snap.empty) return;

  const batch = writeBatch(db);
  let hasDeletes = false;
  snap.docs.forEach((docSnap) => {
    const idx = Number(docSnap.data()?.index ?? -1);
    if (keepCount === 0 || idx >= keepCount || idx < 0) {
      batch.delete(docSnap.ref);
      hasDeletes = true;
    }
  });
  if (hasDeletes) {
    await batch.commit().catch(() => {});
  }
}

export async function downloadLaudoFileFromFirestore(params: {
  requisicaoId: string;
  canGlobalRead: boolean;
  currentUid: string;
  fallbackNumero?: number | string;
}): Promise<boolean> {
  const { requisicaoId, canGlobalRead, currentUid, fallbackNumero } = params;
  const snap = await getDoc(doc(db, 'laudos', requisicaoId));
  if (!snap.exists()) return false;

  const data = snap.data() as {
    nome?: string;
    data_url?: string;
    chunked?: boolean;
  };

  let fullDataUrl = String(data.data_url || '');
  if (data.chunked || fullDataUrl === 'CHUNKED') {
    const partesCol = collection(db, 'laudos', requisicaoId, 'partes');
    const q = canGlobalRead
      ? query(partesCol)
      : query(partesCol, where('ownerId', '==', currentUid));
    const partesSnap = await getDocs(q);
    if (partesSnap.empty) return false;

    const ordered = partesSnap.docs
      .map((d) => ({
        index: Number(d.data()?.index ?? 0),
        chunk: String(d.data()?.chunk || ''),
      }))
      .sort((a, b) => a.index - b.index);

    fullDataUrl = ordered.map((p) => p.chunk).join('');
  }

  if (!fullDataUrl) return false;

  const a = document.createElement('a');
  a.href = fullDataUrl;
  a.download = String(data.nome || `laudo_req_${fallbackNumero ?? requisicaoId}`);
  a.click();
  return true;
}

export async function deleteLaudoAndChunks(params: {
  requisicaoId: string;
  canGlobalRead: boolean;
  currentUid: string;
}): Promise<void> {
  const { requisicaoId, canGlobalRead, currentUid } = params;
  await cleanupLaudoChunks({
    requisicaoId,
    keepCount: 0,
    canGlobalRead,
    currentUid,
  });
  await deleteDoc(doc(db, 'laudos', requisicaoId)).catch(() => {});
}
