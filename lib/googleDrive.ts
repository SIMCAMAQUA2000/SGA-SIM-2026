// lib/googleDrive.ts

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive'] as const;

export const DEFAULT_DRIVE_ROOT_FOLDER_ID = '15P_XcpkltduESvjIvIqcY5ikeb5OWzsM';
export const DEFAULT_DRIVE_ROOT_FOLDER_URL =
  'https://drive.google.com/drive/folders/15P_XcpkltduESvjIvIqcY5ikeb5OWzsM';

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export interface DriveFolderItem {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  size?: string;
  modifiedTime?: string;
}

export interface EstablishmentDriveInfo {
  id: string;
  nome: string;
  numero_sim?: string | null;
  drive_folder_id?: string | null;
  drive_folder_url?: string | null;
  drive_req_folder_id?: string | null;
  drive_req_folder_url?: string | null;
  drive_analises_folder_id?: string | null;
  drive_analises_folder_url?: string | null;
}

export interface EstablishmentDriveStructureResult {
  drive_folder_id: string;
  drive_folder_url: string;
  drive_req_folder_id: string;
  drive_req_folder_url: string;
  drive_analises_folder_id: string;
  drive_analises_folder_url: string;
  mainFolderName: string;
  createdMain: boolean;
  createdReq: boolean;
  createdAnalises: boolean;
}

export interface RequisicaoDriveStructureResult {
  drive_req_folder_id: string;
  drive_req_folder_url: string;
  drive_analise_folder_id: string;
  drive_analise_folder_url: string;
}

export class DriveApiError extends Error {
  status: number;
  code: 'TOKEN_EXPIRED' | 'PERMISSION_DENIED' | 'NOT_FOUND' | 'API_ERROR';

  constructor(
    message: string,
    status: number,
    code: 'TOKEN_EXPIRED' | 'PERMISSION_DENIED' | 'NOT_FOUND' | 'API_ERROR'
  ) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
    this.code = code;
  }
}

export function isValidDriveId(id: string | null | undefined): id is string {
  return typeof id === 'string' && DRIVE_ID_REGEX.test(id);
}

export function extractDriveFolderId(input: string | null | undefined): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (DRIVE_ID_REGEX.test(trimmed) && !trimmed.includes('http')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'drive.google.com' && host !== 'docs.google.com') {
      return null;
    }
    const folderMatch = parsed.pathname.match(/\/folders\/([a-zA-Z0-9_-]{1,128})/);
    if (folderMatch && isValidDriveId(folderMatch[1])) {
      return folderMatch[1];
    }
    const queryId = parsed.searchParams.get('id');
    if (queryId && isValidDriveId(queryId)) {
      return queryId;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildDriveFolderUrl(folderId: string): string {
  if (!isValidDriveId(folderId)) {
    throw new Error('ID de pasta do Google Drive inválido.');
  }
  return `https://drive.google.com/drive/folders/${folderId}`;
}

export function buildDriveFileUrl(fileId: string): string {
  if (!isValidDriveId(fileId)) {
    throw new Error('ID de arquivo do Google Drive inválido.');
  }
  return `https://drive.google.com/file/d/${fileId}/view`;
}

export function resolveDriveFileUrl(file: { id: string; webViewLink?: string }): string {
  if (file.webViewLink && isSafeDriveUrl(file.webViewLink)) {
    return file.webViewLink;
  }
  return buildDriveFileUrl(file.id);
}

export function isSupabaseStorageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      (host.endsWith('.supabase.co') || host.endsWith('.supabase.in')) &&
      parsed.pathname.includes('/storage/')
    );
  } catch {
    return false;
  }
}

export function isSafeDriveUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'https:' &&
      (host === 'drive.google.com' || host === 'docs.google.com')
    );
  } catch {
    return false;
  }
}

function escapeDriveQueryString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function sanitizeDriveName(name: string, maxLen = 120): string {
  return name
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ')
    .replace(/[\/\\]+/g, '-')
    .trim()
    .slice(0, maxLen);
}

async function parseDriveResponse<T>(res: Response): Promise<T> {
  if (res.ok) {
    if (res.status === 204) return {} as T;
    return (await res.json()) as T;
  }

  let apiMessage = `Erro na API do Google Drive (HTTP ${res.status}).`;
  try {
    const errJson = (await res.json()) as {
      error?: { message?: string; status?: string };
    };
    if (errJson?.error?.message) {
      apiMessage = errJson.error.message;
    }
  } catch {
    // ignore JSON parse failure
  }

  if (res.status === 401) {
    throw new DriveApiError(
      'A sessão do Google Drive expirou. Clique em "Conectar Google Drive" para renovar o acesso.',
      401,
      'TOKEN_EXPIRED'
    );
  }
  if (res.status === 403) {
    throw new DriveApiError(
      `Permissão negada no Google Drive: ${apiMessage}`,
      403,
      'PERMISSION_DENIED'
    );
  }
  if (res.status === 404) {
    throw new DriveApiError(
      'Pasta ou arquivo não encontrado no Google Drive. Verifique se a conta Google conectada tem acesso à pasta.',
      404,
      'NOT_FOUND'
    );
  }

  throw new DriveApiError(apiMessage, res.status, 'API_ERROR');
}

export async function getDriveFolderMetadata(
  token: string,
  folderId: string
): Promise<DriveFolderItem> {
  if (!isValidDriveId(folderId)) {
    throw new Error('ID de pasta do Google Drive inválido.');
  }
  const params = new URLSearchParams({
    fields: 'id,name,mimeType,webViewLink,modifiedTime,trashed',
    supportsAllDrives: 'true',
  });
  const res = await fetch(`${DRIVE_FILES_API}/${folderId}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseDriveResponse<DriveFolderItem & { trashed?: boolean }>(res);
  if (data.trashed) {
    throw new DriveApiError('A pasta informada está na lixeira do Google Drive.', 404, 'NOT_FOUND');
  }
  return data;
}

export async function listDriveSubfolders(
  token: string,
  parentFolderId: string
): Promise<DriveFolderItem[]> {
  if (!isValidDriveId(parentFolderId)) {
    throw new Error('ID de pasta pai inválido.');
  }
  const q = `'${escapeDriveQueryString(parentFolderId)}' in parents and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,webViewLink,modifiedTime)',
    orderBy: 'name',
    pageSize: '200',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseDriveResponse<{ files?: DriveFolderItem[] }>(res);
  return data.files || [];
}

export async function listDriveFilesInFolder(
  token: string,
  parentFolderId: string
): Promise<DriveFileItem[]> {
  if (!isValidDriveId(parentFolderId)) {
    throw new Error('ID de pasta pai inválido.');
  }
  const q = `'${escapeDriveQueryString(parentFolderId)}' in parents and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,webViewLink,size,modifiedTime)',
    orderBy: 'folder,name',
    pageSize: '200',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseDriveResponse<{ files?: DriveFileItem[] }>(res);
  return data.files || [];
}

export async function findOrCreateDriveFolder(
  token: string,
  parentFolderId: string,
  folderName: string
): Promise<{ id: string; name: string; webViewLink: string; created: boolean }> {
  if (!isValidDriveId(parentFolderId)) {
    throw new Error('ID de pasta pai inválido.');
  }
  const safeName = sanitizeDriveName(folderName, 120) || 'Pasta';
  const q = `'${escapeDriveQueryString(parentFolderId)}' in parents and name = '${escapeDriveQueryString(
    safeName
  )}' and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`;

  const searchParams = new URLSearchParams({
    q,
    fields: 'files(id,name,webViewLink)',
    pageSize: '5',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const searchRes = await fetch(`${DRIVE_FILES_API}?${searchParams.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const existingData = await parseDriveResponse<{ files?: DriveFolderItem[] }>(searchRes);
  const existing = existingData.files?.[0];
  if (existing && isValidDriveId(existing.id)) {
    return {
      id: existing.id,
      name: existing.name,
      webViewLink: existing.webViewLink && isSafeDriveUrl(existing.webViewLink)
        ? existing.webViewLink
        : buildDriveFolderUrl(existing.id),
      created: false,
    };
  }

  const createParams = new URLSearchParams({
    fields: 'id,name,webViewLink',
    supportsAllDrives: 'true',
  });
  const createRes = await fetch(`${DRIVE_FILES_API}?${createParams.toString()}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: safeName,
      mimeType: DRIVE_FOLDER_MIME,
      parents: [parentFolderId],
    }),
  });

  const createdFolder = await parseDriveResponse<DriveFolderItem>(createRes);
  return {
    id: createdFolder.id,
    name: createdFolder.name,
    webViewLink:
      createdFolder.webViewLink && isSafeDriveUrl(createdFolder.webViewLink)
        ? createdFolder.webViewLink
        : buildDriveFolderUrl(createdFolder.id),
    created: true,
  };
}

export async function uploadBlobToDriveFolder(
  token: string,
  parentFolderId: string,
  fileName: string,
  blob: Blob,
  mimeType?: string
): Promise<DriveFileItem> {
  if (!isValidDriveId(parentFolderId)) {
    throw new Error('ID da pasta de destino inválido.');
  }
  const safeFileName = sanitizeDriveName(fileName, 180) || 'arquivo.pdf';
  const effectiveMime = mimeType || blob.type || 'application/octet-stream';

  const metadata = {
    name: safeFileName,
    mimeType: effectiveMime,
    parents: [parentFolderId],
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, safeFileName);

  const params = new URLSearchParams({
    uploadType: 'multipart',
    fields: 'id,name,mimeType,webViewLink,size,modifiedTime',
    supportsAllDrives: 'true',
  });

  const res = await fetch(`${DRIVE_UPLOAD_API}?${params.toString()}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });

  return parseDriveResponse<DriveFileItem>(res);
}

export async function trashDriveFile(token: string, fileId: string): Promise<void> {
  if (!isValidDriveId(fileId)) {
    throw new Error('ID do item do Drive inválido.');
  }
  const params = new URLSearchParams({ supportsAllDrives: 'true' });
  const res = await fetch(`${DRIVE_FILES_API}/${fileId}?${params.toString()}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ trashed: true }),
  });
  await parseDriveResponse(res);
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractSimNumericValue(sim: string | null | undefined): number | null {
  if (!sim) return null;
  const match = sim.match(/\d+/);
  if (!match) return null;
  const num = Number.parseInt(match[0], 10);
  return Number.isFinite(num) ? num : null;
}

export function formatEstablishmentFolderName(est: {
  nome: string;
  numero_sim?: string | null;
}): string {
  const simNum = extractSimNumericValue(est.numero_sim);
  if (simNum !== null) {
    const padded = String(simNum).padStart(3, '0');
    return sanitizeDriveName(`SIM ${padded} - ${est.nome}`, 120);
  }
  return sanitizeDriveName(est.nome, 120);
}

export function matchEstablishmentFolder(
  est: { nome: string; numero_sim?: string | null },
  rootSubfolders: DriveFolderItem[]
): DriveFolderItem | null {
  const simNum = extractSimNumericValue(est.numero_sim);
  if (simNum !== null) {
    const simMatch = rootSubfolders.find((folder) => {
      const m = folder.name.match(/^\s*sim\s*0*(\d+)\b/i);
      if (!m) return false;
      const folderSim = Number.parseInt(m[1], 10);
      return Number.isFinite(folderSim) && folderSim === simNum;
    });
    if (simMatch) return simMatch;
  }

  const normEstName = normalizeText(est.nome);
  if (!normEstName) return null;

  const exactOrContains = rootSubfolders.find((folder) => {
    const normFolder = normalizeText(folder.name);
    if (normFolder === normEstName) return true;
    if (normEstName.length >= 5 && normFolder.includes(normEstName)) return true;
    return false;
  });
  if (exactOrContains) return exactOrContains;

  const tokens = normEstName.split(' ').filter((t) => t.length >= 3);
  if (tokens.length >= 2) {
    const tokenMatch = rootSubfolders.find((folder) => {
      const normFolder = normalizeText(folder.name);
      return tokens.every((t) => normFolder.includes(t));
    });
    if (tokenMatch) return tokenMatch;
  }

  return null;
}

export async function ensureEstablishmentDriveStructure(
  token: string,
  est: EstablishmentDriveInfo,
  rootFolderId: string,
  options?: { cachedSubfolders?: DriveFolderItem[]; createMainIfMissing?: boolean }
): Promise<EstablishmentDriveStructureResult> {
  let mainId = isValidDriveId(est.drive_folder_id) ? est.drive_folder_id : null;
  let mainUrl = mainId ? buildDriveFolderUrl(mainId) : '';
  let mainFolderName = formatEstablishmentFolderName(est);
  let createdMain = false;

  if (mainId) {
    try {
      const meta = await getDriveFolderMetadata(token, mainId);
      mainFolderName = meta.name || mainFolderName;
      mainUrl = meta.webViewLink && isSafeDriveUrl(meta.webViewLink)
        ? meta.webViewLink
        : buildDriveFolderUrl(meta.id);
    } catch (err) {
      if (err instanceof DriveApiError && err.code === 'NOT_FOUND') {
        mainId = null;
      } else {
        throw err;
      }
    }
  }

  if (!mainId) {
    const subfolders = options?.cachedSubfolders || (await listDriveSubfolders(token, rootFolderId));
    const matched = matchEstablishmentFolder(est, subfolders);
    if (matched && isValidDriveId(matched.id)) {
      mainId = matched.id;
      mainFolderName = matched.name;
      mainUrl = matched.webViewLink && isSafeDriveUrl(matched.webViewLink)
        ? matched.webViewLink
        : buildDriveFolderUrl(matched.id);
    } else if (options?.createMainIfMissing === false) {
      throw new Error(
        `Pasta principal de "${est.nome}" não encontrada dentro da pasta raiz do Drive.`
      );
    } else {
      const created = await findOrCreateDriveFolder(token, rootFolderId, mainFolderName);
      mainId = created.id;
      mainFolderName = created.name;
      mainUrl = created.webViewLink;
      createdMain = created.created;
    }
  }

  const reqFolder = await findOrCreateDriveFolder(token, mainId, 'Requerimentos');
  const analisesFolder = await findOrCreateDriveFolder(token, mainId, 'Análises');

  return {
    drive_folder_id: mainId,
    drive_folder_url: mainUrl,
    drive_req_folder_id: reqFolder.id,
    drive_req_folder_url: reqFolder.webViewLink,
    drive_analises_folder_id: analisesFolder.id,
    drive_analises_folder_url: analisesFolder.webViewLink,
    mainFolderName,
    createdMain,
    createdReq: reqFolder.created,
    createdAnalises: analisesFolder.created,
  };
}

export async function ensureRequisicaoDriveFolders(
  token: string,
  parentFolders: {
    drive_req_folder_id: string;
    drive_analises_folder_id: string;
  },
  reqInfo: {
    numero: number | string;
    tipo_analise: string;
    produto_nome?: string | null;
  }
): Promise<RequisicaoDriveStructureResult> {
  const numStr = String(reqInfo.numero || '').trim() || 'S-N';
  const tipoLabel = reqInfo.tipo_analise === 'AGUA' ? 'Água' : reqInfo.produto_nome || 'Produto';
  const suffix = sanitizeDriveName(tipoLabel, 50);

  const reqSubName = sanitizeDriveName(`Req Nº ${numStr} - ${suffix}`, 100);
  const analiseSubName = sanitizeDriveName(`Análise Req Nº ${numStr} - ${suffix}`, 100);

  const [reqSub, analiseSub] = await Promise.all([
    findOrCreateDriveFolder(token, parentFolders.drive_req_folder_id, reqSubName),
    findOrCreateDriveFolder(token, parentFolders.drive_analises_folder_id, analiseSubName),
  ]);

  return {
    drive_req_folder_id: reqSub.id,
    drive_req_folder_url: reqSub.webViewLink,
    drive_analise_folder_id: analiseSub.id,
    drive_analise_folder_url: analiseSub.webViewLink,
  };
}

function inferFilenameAndExtension(
  sourceUrl: string,
  mimeType: string,
  fallbackBaseName: string
): string {
  try {
    const parsed = new URL(sourceUrl);
    const last = parsed.pathname.split('/').filter(Boolean).pop();
    if (last) {
      const decoded = decodeURIComponent(last).trim();
      if (decoded && decoded.length <= 180) {
        return sanitizeDriveName(decoded, 180);
      }
    }
  } catch {
    // ignore URL parse error
  }

  let ext = '.pdf';
  const lowerMime = (mimeType || '').toLowerCase();
  if (lowerMime.includes('png')) ext = '.png';
  else if (lowerMime.includes('jpeg') || lowerMime.includes('jpg')) ext = '.jpg';
  else if (lowerMime.includes('webp')) ext = '.webp';
  return `${sanitizeDriveName(fallbackBaseName, 120)}${ext}`;
}

export async function fetchLegacyStorageFileBlob(
  storageUrl: string,
  fallbackBaseName: string
): Promise<{ blob: Blob; filename: string; contentType: string }> {
  // Tenta proxy server-side seguro para evitar bloqueio de CORS no navegador
  const proxyRes = await fetch('/api/proxy-storage-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: storageUrl }),
  });

  if (!proxyRes.ok) {
    let errMsg = `Não foi possível baixar o arquivo legado (HTTP ${proxyRes.status}).`;
    try {
      const errJson = (await proxyRes.json()) as { error?: string };
      if (errJson?.error) errMsg = errJson.error;
    } catch {
      // ignore json parse error
    }
    throw new Error(errMsg);
  }

  const contentType = proxyRes.headers.get('content-type') || 'application/octet-stream';
  const headerName = proxyRes.headers.get('x-original-filename');
  const decodedHeaderName = headerName ? decodeURIComponent(headerName) : '';
  const filename =
    decodedHeaderName || inferFilenameAndExtension(storageUrl, contentType, fallbackBaseName);

  const blob = await proxyRes.blob();
  return { blob, filename, contentType };
}
