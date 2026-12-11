// lib/supabaseMigration.ts

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  db,
  handleFirestoreError,
  isUserAdmin,
  OperationType,
  sanitizeRequiredText,
  sanitizeText,
  syncSequenceCounter,
} from '@/lib/firebase';
import { normalizeSupabaseUrl } from '@/lib/supabaseUrl';

export { normalizeSupabaseUrl };

export type SupabaseRow = Record<string, unknown>;

export interface SupabaseDataset {
  estabelecimentos: SupabaseRow[];
  produtos: SupabaseRow[];
  parametros_padrao: SupabaseRow[];
  requisicoes: SupabaseRow[];
  rnc: SupabaseRow[];
}

export interface SupabaseFetchResult {
  normalizedUrl: string;
  dataset: SupabaseDataset;
  notice: string | null;
}

export interface TableMigrationStats {
  total: number;
  imported: number;
  updated: number;
  skipped: number;
  errors: number;
}

export interface MigrationReport {
  estabelecimentos: TableMigrationStats;
  produtos: TableMigrationStats;
  parametros_padrao: TableMigrationStats;
  requisicoes: TableMigrationStats;
  rnc: TableMigrationStats;
  warnings: string[];
  syncedReqCounter: number;
  syncedRncCounter: number;
}

export const PRODUTO_PARAM_KEYS = [
  'analise_acidez',
  'analise_acido_sorbico',
  'analise_aerobios_mesofilos',
  'analise_bolores_e_leveduras',
  'analise_cloretos',
  'analise_clostridium_perfringens',
  'analise_enterobacteriaceae',
  'analise_escherichia_coli',
  'analise_estafilococos_coagulase',
  'analise_gordura',
  'analise_listeria_monocytogenes',
  'analise_nitratos',
  'analise_nitritos',
  'analise_proteinas',
  'analise_reacao_amido',
  'analise_relacao_umidade_proteina',
  'analise_salmonella_sp_25g',
  'analise_salmonella_spp',
  'analise_teor_de_calcio',
  'analise_umidade',
] as const;

export const AGUA_PARAM_KEYS = [
  'analise_coliformes_totais',
  'analise_escherichia_coli',
  'analise_cor_aparente',
  'analise_dureza_total',
  'analise_ferro',
  'analise_solidos_dissolvidos_totais',
  'analise_turbidez',
  'analise_ph',
] as const;

export const REQUISICAO_PARAM_KEYS = Array.from(
  new Set<string>([...PRODUTO_PARAM_KEYS, ...AGUA_PARAM_KEYS])
);

function parseBool(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 't' || normalized === 'sim';
  }
  return false;
}

function extractParametros(
  row: SupabaseRow,
  allowedKeys: readonly string[]
): Record<string, boolean> {
  let nested: Record<string, unknown> = {};
  const rawNested = row.parametros;
  if (typeof rawNested === 'string' && rawNested.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawNested);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        nested = parsed as Record<string, unknown>;
      }
    } catch {
      // ignore invalid JSON string
    }
  } else if (rawNested && typeof rawNested === 'object' && !Array.isArray(rawNested)) {
    nested = rawNested as Record<string, unknown>;
  }

  const result: Record<string, boolean> = {};
  for (const key of allowedKeys) {
    if (key in row && row[key] !== undefined && row[key] !== null && row[key] !== '') {
      result[key] = parseBool(row[key]);
    } else if (key in nested) {
      result[key] = parseBool(nested[key]);
    } else {
      result[key] = false;
    }
  }
  return result;
}

function toStringOrNull(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || s.toLowerCase() === 'null') return null;
  return s;
}

function normalizeLookupKey(val: unknown): string {
  const str = toStringOrNull(val);
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function toFirestoreDocId(rawId: unknown, fallbackIndex: number): string {
  const base = toStringOrNull(rawId) || `row_${fallbackIndex}`;
  const cleaned = base.replace(/[^a-zA-Z0-9_\-]/g, '_');
  return `supa_${cleaned}`.slice(0, 128);
}

function normalizeTipoAnalise(raw: unknown): 'PRODUTO' | 'AGUA' {
  const s = (toStringOrNull(raw) || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return s === 'AGUA' ? 'AGUA' : 'PRODUTO';
}

function normalizeStatus(raw: unknown): 'Pendente' | 'Conforme' | 'Não Conforme' {
  const s = (toStringOrNull(raw) || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .trim();
  if (s === 'conforme') return 'Conforme';
  if (s === 'nao conforme' || s === 'naoconforme') return 'Não Conforme';
  return 'Pendente';
}

function parsePositiveInt(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 1) {
    return Math.floor(val);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d+$/.test(trimmed)) {
      const n = parseInt(trimmed, 10);
      if (n >= 1) return n;
    }
  }
  return null;
}

function detectCsvDelimiter(firstLine: string): ',' | ';' {
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
    }
  }
  return semis > commas ? ';' : ',';
}

export function parseCsvText(rawText: string): SupabaseRow[] {
  const text = rawText.replace(/^\uFEFF/, '').trim();
  if (!text) return [];

  const firstNewline = text.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? text : text.slice(0, firstNewline);
  const delimiter = detectCsvDelimiter(firstLine);

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const parsedRows: SupabaseRow[] = [];

  for (let r = 1; r < rows.length; r++) {
    const vals = rows[r];
    if (vals.length === 1 && vals[0].trim() === '') continue;
    const obj: SupabaseRow = {};
    headers.forEach((header, idx) => {
      if (!header) return;
      const rawVal = idx < vals.length ? vals[idx] : '';
      obj[header] = rawVal === '' ? null : rawVal;
    });
    parsedRows.push(obj);
  }

  return parsedRows;
}

export function parseUploadedFileContent(fileName: string, content: string): SupabaseRow[] {
  const trimmed = content.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  const lower = fileName.toLowerCase();
  if (lower.endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is SupabaseRow => Boolean(item && typeof item === 'object'));
    }
    if (parsed && typeof parsed === 'object') {
      if (Array.isArray((parsed as { data?: unknown }).data)) {
        return (parsed as { data: SupabaseRow[] }).data;
      }
      return [parsed as SupabaseRow];
    }
    throw new Error('Formato JSON inválido. Esperado um array de registros.');
  }

  return parseCsvText(trimmed);
}

export function parseCombinedJsonDataset(content: string): Partial<SupabaseDataset> | null {
  const trimmed = content.replace(/^\uFEFF/, '').trim();
  if (!trimmed.startsWith('{')) return null;

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    const keys: (keyof SupabaseDataset)[] = [
      'estabelecimentos',
      'produtos',
      'parametros_padrao',
      'requisicoes',
      'rnc',
    ];
    const matched = keys.some((k) => Array.isArray(parsed[k]));
    if (!matched) return null;

    const result: Partial<SupabaseDataset> = {};
    for (const k of keys) {
      if (Array.isArray(parsed[k])) {
        result[k] = (parsed[k] as unknown[]).filter(
          (item): item is SupabaseRow => Boolean(item && typeof item === 'object')
        );
      }
    }
    return result;
  } catch {
    return null;
  }
}

export function detectTableKeyFromFileName(fileName: string): keyof SupabaseDataset | null {
  const normalized = fileName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (normalized.includes('estabeleciment')) return 'estabelecimentos';
  if (normalized.includes('produt')) return 'produtos';
  if (normalized.includes('parametr')) return 'parametros_padrao';
  if (normalized.includes('requisic')) return 'requisicoes';
  if (normalized.includes('rnc')) return 'rnc';
  return null;
}

export async function fetchAllFromSupabaseWithNotice(
  supabaseUrl: string,
  supabaseKey: string
): Promise<SupabaseFetchResult> {
  const normalizedUrl = normalizeSupabaseUrl(supabaseUrl);
  if (!supabaseKey.trim()) {
    throw new Error('Informe a chave API do Supabase.');
  }

  const response = await fetch('/api/supabase-fetch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      supabaseUrl: normalizedUrl,
      supabaseKey: supabaseKey.trim(),
    }),
  });

  const payload = (await response.json()) as {
    error?: string;
    normalizedUrl?: string;
    dataset?: SupabaseDataset;
    notice?: string | null;
  };

  if (!response.ok || !payload.dataset) {
    throw new Error(
      payload?.error || `Falha ao buscar dados do Supabase (HTTP ${response.status}).`
    );
  }

  return {
    normalizedUrl: payload.normalizedUrl || normalizedUrl,
    dataset: payload.dataset,
    notice: payload.notice ?? null,
  };
}

export async function fetchAllFromSupabase(
  supabaseUrl: string,
  supabaseKey: string
): Promise<SupabaseDataset> {
  const result = await fetchAllFromSupabaseWithNotice(supabaseUrl, supabaseKey);
  return result.dataset;
}

interface EstabSnapshotInfo {
  id: string;
  nome: string;
  numero_sim: string | null;
  cnpj_cpf: string | null;
  endereco: string | null;
}

interface ProdutoSnapshotInfo {
  id: string;
  nome: string;
  estabelecimento_id: string;
}

function makeEmptyStats(total: number): TableMigrationStats {
  return { total, imported: 0, updated: 0, skipped: 0, errors: 0 };
}

async function runInChunks<T>(
  items: T[],
  chunkSize: number,
  worker: (item: T, index: number) => Promise<void>,
  onChunkDone?: (completed: number, total: number) => void
): Promise<void> {
  for (let start = 0; start < items.length; start += chunkSize) {
    const end = Math.min(start + chunkSize, items.length);
    const slice = items.slice(start, end);
    await Promise.all(slice.map((item, idx) => worker(item, start + idx)));
    onChunkDone?.(end, items.length);
  }
}

export async function importDatasetToFirestore(
  dataset: SupabaseDataset,
  uid: string,
  userEmail: string | null | undefined,
  options: {
    overwriteExisting: boolean;
    emailVerified?: boolean;
    isAdminOverride?: boolean;
    onProgress?: (msg: string) => void;
  }
): Promise<MigrationReport> {
  if (options.emailVerified === false) {
    throw new Error(
      'Sua conta precisa estar com e-mail verificado no Google/Firebase para gravar os dados.'
    );
  }

  const admin = Boolean(options.isAdminOverride) || isUserAdmin(userEmail);
  const warnings: string[] = [];

  const report: MigrationReport = {
    estabelecimentos: makeEmptyStats(dataset.estabelecimentos.length),
    produtos: makeEmptyStats(dataset.produtos.length),
    parametros_padrao: makeEmptyStats(dataset.parametros_padrao.length),
    requisicoes: makeEmptyStats(dataset.requisicoes.length),
    rnc: makeEmptyStats(dataset.rnc.length),
    warnings,
    syncedReqCounter: 0,
    syncedRncCounter: 0,
  };

  // Load existing estabelecimentos & produtos so partial CSV imports resolve foreign keys seamlessly
  options.onProgress?.('Carregando cadastros existentes no Firebase...');
  const estabMap = new Map<string, EstabSnapshotInfo>();
  const estabByNameMap = new Map<string, EstabSnapshotInfo>();
  const existingEstIds = new Set<string>();
  const existingEstQuery = admin
    ? query(collection(db, 'estabelecimentos'))
    : query(collection(db, 'estabelecimentos'), where('ownerId', '==', uid));
  let existingEstSnap;
  try {
    existingEstSnap = await getDocs(existingEstQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'estabelecimentos');
  }
  existingEstSnap.docs.forEach((d) => {
    existingEstIds.add(d.id);
    const data = d.data();
    const info: EstabSnapshotInfo = {
      id: d.id,
      nome: sanitizeRequiredText(String(data.nome || 'Estabelecimento'), 200) || 'Estabelecimento',
      numero_sim: sanitizeText((data.numero_sim as string | null) ?? null, 50),
      cnpj_cpf: sanitizeText((data.cnpj_cpf as string | null) ?? null, 30),
      endereco: sanitizeText((data.endereco as string | null) ?? null, 300),
    };
    estabMap.set(d.id, info);
    if (d.id.startsWith('supa_')) {
      estabMap.set(d.id.slice(5), info);
    }
    const nameKey = normalizeLookupKey(info.nome);
    if (nameKey && !estabByNameMap.has(nameKey)) {
      estabByNameMap.set(nameKey, info);
    }
  });

  const prodMap = new Map<string, ProdutoSnapshotInfo>();
  const prodByEstNameMap = new Map<string, ProdutoSnapshotInfo>();
  const existingProdIds = new Set<string>();
  const existingProdQuery = admin
    ? query(collection(db, 'produtos'))
    : query(collection(db, 'produtos'), where('ownerId', '==', uid));
  let existingProdSnap;
  try {
    existingProdSnap = await getDocs(existingProdQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'produtos');
  }
  existingProdSnap.docs.forEach((d) => {
    existingProdIds.add(d.id);
    const data = d.data();
    const info: ProdutoSnapshotInfo = {
      id: d.id,
      nome: String(data.nome || ''),
      estabelecimento_id: String(data.estabelecimento_id || ''),
    };
    prodMap.set(d.id, info);
    if (d.id.startsWith('supa_')) {
      prodMap.set(d.id.slice(5), info);
    }
    const prodNameKey = normalizeLookupKey(info.nome);
    if (prodNameKey && info.estabelecimento_id) {
      prodByEstNameMap.set(`${info.estabelecimento_id}::${prodNameKey}`, info);
    }
  });

  // 1. Estabelecimentos
  if (dataset.estabelecimentos.length > 0) {
    options.onProgress?.(`Importando estabelecimentos (0/${dataset.estabelecimentos.length})...`);
    await runInChunks(
      dataset.estabelecimentos,
      10,
      async (row, i) => {
        const rawId = toStringOrNull(row.id) ?? String(i + 1);
        const docId = toFirestoreDocId(rawId, i + 1);
        try {
          const ref = doc(db, 'estabelecimentos', docId);
          const nome =
            sanitizeRequiredText(toStringOrNull(row.nome) || 'Estabelecimento sem nome', 200) ||
            'Estabelecimento sem nome';
          const cnpj_cpf = sanitizeText(toStringOrNull(row.cnpj_cpf), 30);
          const numero_sim = sanitizeText(toStringOrNull(row.numero_sim), 50);
          const endereco = sanitizeText(toStringOrNull(row.endereco), 300);
          const email_laudo = sanitizeText(toStringOrNull(row.email_laudo), 200);
          const email_cobranca = sanitizeText(toStringOrNull(row.email_cobranca), 200);

          if (existingEstIds.has(docId)) {
            if (options.overwriteExisting) {
              await updateDoc(ref, {
                nome,
                cnpj_cpf,
                numero_sim,
                endereco,
                email_laudo,
                email_cobranca,
                updated_at: serverTimestamp(),
              });
              report.estabelecimentos.updated++;
              const info: EstabSnapshotInfo = { id: docId, nome, numero_sim, cnpj_cpf, endereco };
              estabMap.set(docId, info);
              estabMap.set(rawId, info);
              const nameKey = normalizeLookupKey(nome);
              if (nameKey) estabByNameMap.set(nameKey, info);
            } else {
              report.estabelecimentos.skipped++;
            }
          } else {
            await setDoc(ref, {
              nome,
              cnpj_cpf,
              numero_sim,
              endereco,
              email_laudo,
              email_cobranca,
              ownerId: uid,
              created_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            });
            existingEstIds.add(docId);
            report.estabelecimentos.imported++;
            const info: EstabSnapshotInfo = { id: docId, nome, numero_sim, cnpj_cpf, endereco };
            estabMap.set(docId, info);
            estabMap.set(rawId, info);
            const nameKey = normalizeLookupKey(nome);
            if (nameKey && !estabByNameMap.has(nameKey)) {
              estabByNameMap.set(nameKey, info);
            }
          }
        } catch (err) {
          report.estabelecimentos.errors++;
          warnings.push(
            `Estabelecimento (${rawId}): ${err instanceof Error ? err.message : String(err)}`
          );
        }
      },
      (done, total) => {
        options.onProgress?.(`Importando estabelecimentos (${done}/${total})...`);
      }
    );
  }

  // 2. Produtos
  if (dataset.produtos.length > 0) {
    options.onProgress?.(`Importando produtos (0/${dataset.produtos.length})...`);
    await runInChunks(
      dataset.produtos,
      10,
      async (row, i) => {
        const rawId = toStringOrNull(row.id) ?? String(i + 1);
        const docId = toFirestoreDocId(rawId, i + 1);
        const rawEstId = toStringOrNull(row.estabelecimento_id);

        let resolvedEst = rawEstId
          ? estabMap.get(rawEstId) || estabMap.get(toFirestoreDocId(rawEstId, 0))
          : undefined;
        if (!resolvedEst && row.estabelecimento_nome) {
          resolvedEst = estabByNameMap.get(normalizeLookupKey(row.estabelecimento_nome));
        }

        if (!resolvedEst || !existingEstIds.has(resolvedEst.id)) {
          report.produtos.errors++;
          warnings.push(
            `Produto "${toStringOrNull(row.nome) || rawId}" ignorado: estabelecimento_id (${rawEstId ?? 'vazio'}) não encontrado.`
          );
          return;
        }

        try {
          const ref = doc(db, 'produtos', docId);
          const nome =
            sanitizeRequiredText(toStringOrNull(row.nome) || 'Produto sem nome', 200) ||
            'Produto sem nome';
          const numero_registro =
            sanitizeRequiredText(toStringOrNull(row.numero_registro) || 'S/N', 50) || 'S/N';
          const parametros = extractParametros(row, PRODUTO_PARAM_KEYS);

          if (existingProdIds.has(docId)) {
            if (options.overwriteExisting) {
              if (admin) {
                await updateDoc(ref, {
                  nome,
                  numero_registro,
                  parametros,
                  updated_at: serverTimestamp(),
                });
              } else {
                await updateDoc(ref, {
                  nome,
                  numero_registro,
                  updated_at: serverTimestamp(),
                });
                await updateDoc(ref, {
                  parametros,
                  updated_at: serverTimestamp(),
                });
              }
              report.produtos.updated++;
              const prodInfo: ProdutoSnapshotInfo = {
                id: docId,
                nome,
                estabelecimento_id: resolvedEst.id,
              };
              prodMap.set(docId, prodInfo);
              prodMap.set(rawId, prodInfo);
              const pNameKey = normalizeLookupKey(nome);
              if (pNameKey) prodByEstNameMap.set(`${resolvedEst.id}::${pNameKey}`, prodInfo);
            } else {
              report.produtos.skipped++;
            }
          } else {
            await setDoc(ref, {
              estabelecimento_id: resolvedEst.id,
              numero_registro,
              nome,
              parametros,
              ownerId: uid,
              created_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            });
            existingProdIds.add(docId);
            report.produtos.imported++;
            const prodInfo: ProdutoSnapshotInfo = {
              id: docId,
              nome,
              estabelecimento_id: resolvedEst.id,
            };
            prodMap.set(docId, prodInfo);
            prodMap.set(rawId, prodInfo);
            const pNameKey = normalizeLookupKey(nome);
            if (pNameKey) prodByEstNameMap.set(`${resolvedEst.id}::${pNameKey}`, prodInfo);
          }
        } catch (err) {
          report.produtos.errors++;
          warnings.push(`Produto (${rawId}): ${err instanceof Error ? err.message : String(err)}`);
        }
      },
      (done, total) => {
        options.onProgress?.(`Importando produtos (${done}/${total})...`);
      }
    );
  }

  // 3. Parâmetros padrão (Água)
  if (dataset.parametros_padrao.length > 0) {
    options.onProgress?.('Importando parâmetros padrão de água...');
    const aguaRow =
      dataset.parametros_padrao.find(
        (r) => normalizeTipoAnalise(r.tipo_analise) === 'AGUA'
      ) || dataset.parametros_padrao[0];

    if (aguaRow) {
      try {
        const docId = `${uid}_AGUA`;
        const ref = doc(db, 'parametros_padrao', docId);
        const snap = await getDoc(ref);
        const parametros = extractParametros(aguaRow, AGUA_PARAM_KEYS);

        if (snap.exists()) {
          if (options.overwriteExisting) {
            await updateDoc(ref, {
              parametros,
              updated_at: serverTimestamp(),
            });
            report.parametros_padrao.updated++;
          } else {
            report.parametros_padrao.skipped++;
          }
        } else {
          await setDoc(ref, {
            tipo_analise: 'AGUA',
            parametros,
            ownerId: uid,
            created_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          });
          report.parametros_padrao.imported++;
        }
      } catch (err) {
        report.parametros_padrao.errors++;
        warnings.push(
          `Parâmetros de água: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  // 4. Requisições
  options.onProgress?.(`Carregando requisições existentes (${dataset.requisicoes.length} para importar)...`);
  const reqMap = new Map<string, { id: string; status: string; has_laudo_arquivo: boolean }>();
  let maxReqNumero = 0;

  const existingReqQuery = admin
    ? query(collection(db, 'requisicoes'))
    : query(collection(db, 'requisicoes'), where('ownerId', '==', uid));
  let existingReqSnap;
  try {
    existingReqSnap = await getDocs(existingReqQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'requisicoes');
  }
  existingReqSnap.docs.forEach((d) => {
    const data = d.data();
    const num = parsePositiveInt(data.numero);
    if (num && num > maxReqNumero) maxReqNumero = num;
    const reqInfo = {
      id: d.id,
      status: String(data.status || 'Pendente'),
      has_laudo_arquivo: Boolean(data.has_laudo_arquivo),
    };
    reqMap.set(d.id, reqInfo);
    if (d.id.startsWith('supa_')) {
      reqMap.set(d.id.slice(5), reqInfo);
    }
  });

  // Pre-assign deterministic numbers before running parallel chunked writes
  let nextFallbackReqNumero = maxReqNumero;
  const preparedReqs = dataset.requisicoes.map((row, i) => {
    const rawId = toStringOrNull(row.id) ?? String(i + 1);
    const docId = toFirestoreDocId(rawId, i + 1);
    const parsedNumero = parsePositiveInt(row.numero) ?? parsePositiveInt(rawId);
    const numero = parsedNumero ?? ++nextFallbackReqNumero;
    if (numero > nextFallbackReqNumero) nextFallbackReqNumero = numero;
    return { row, rawId, docId, numero };
  });

  if (preparedReqs.length > 0) {
    options.onProgress?.(`Importando requisições (0/${preparedReqs.length})...`);
    await runInChunks(
      preparedReqs,
      10,
      async ({ row, rawId, docId, numero }) => {
        const rawEstId = toStringOrNull(row.estabelecimento_id);

        let resolvedEst = rawEstId
          ? estabMap.get(rawEstId) || estabMap.get(toFirestoreDocId(rawEstId, 0))
          : undefined;
        if (!resolvedEst && row.estabelecimento_nome) {
          resolvedEst = estabByNameMap.get(normalizeLookupKey(row.estabelecimento_nome));
        }

        if (!resolvedEst || !existingEstIds.has(resolvedEst.id)) {
          report.requisicoes.errors++;
          warnings.push(
            `Requisição #${rawId} ignorada: estabelecimento_id (${rawEstId ?? 'vazio'}) não encontrado.`
          );
          return;
        }

        const rawProdId = toStringOrNull(row.produto_id);
        let resolvedProd = rawProdId
          ? prodMap.get(rawProdId) || prodMap.get(toFirestoreDocId(rawProdId, 0))
          : undefined;
        if (!resolvedProd && row.produto_nome) {
          resolvedProd = prodByEstNameMap.get(
            `${resolvedEst.id}::${normalizeLookupKey(row.produto_nome)}`
          );
        }

        // Only reference produto_id if it actually exists in Firestore
        const validProdId =
          resolvedProd && existingProdIds.has(resolvedProd.id) ? resolvedProd.id : null;

        const tipoAnalise = normalizeTipoAnalise(row.tipo_analise);
        const finalStatus = normalizeStatus(row.status);
        const laudoUrl = sanitizeText(toStringOrNull(row.laudo_url), 2000);
        const laudoNome = sanitizeText(toStringOrNull(row.laudo_nome), 255);

        let currentOp: 'update' | 'create-pendente' | 'create-post-update' = 'create-pendente';
        const parametros = extractParametros(row, REQUISICAO_PARAM_KEYS);
        const estNome =
          sanitizeRequiredText(
            toStringOrNull(row.estabelecimento_nome) || resolvedEst.nome,
            200
          ) || 'Estabelecimento';
        const reqPayload = {
          numero,
          tipo_analise: tipoAnalise,
          estabelecimento_id: resolvedEst.id,
          estabelecimento_nome: estNome,
          estabelecimento_numero_sim:
            sanitizeText(toStringOrNull(row.estabelecimento_numero_sim), 50) ??
            sanitizeText(resolvedEst.numero_sim, 50),
          estabelecimento_cnpj_cpf:
            sanitizeText(toStringOrNull(row.estabelecimento_cnpj_cpf), 30) ??
            sanitizeText(resolvedEst.cnpj_cpf, 30),
          estabelecimento_endereco:
            sanitizeText(toStringOrNull(row.estabelecimento_endereco), 300) ??
            sanitizeText(resolvedEst.endereco, 300),
          produto_id: validProdId,
          produto_nome:
            sanitizeText(toStringOrNull(row.produto_nome), 200) ??
            (resolvedProd ? sanitizeText(resolvedProd.nome, 200) : null),
          status: 'Pendente' as const,
          laudo_url: null,
          laudo_nome: null,
          has_laudo_arquivo: false,
          data_coleta: sanitizeText(toStringOrNull(row.data_coleta), 30),
          hora_coleta: sanitizeText(toStringOrNull(row.hora_coleta), 20),
          mes_referencia: sanitizeText(toStringOrNull(row.mes_referencia), 50),
          numero_lacre: sanitizeText(toStringOrNull(row.numero_lacre), 50),
          observacoes: sanitizeText(toStringOrNull(row.observacoes), 2000),
          data_producao_lote: sanitizeText(toStringOrNull(row.data_producao_lote), 100),
          tipo_produto_temperatura: sanitizeText(
            toStringOrNull(row.tipo_produto_temperatura),
            50
          ),
          email_envio_laudo: sanitizeText(toStringOrNull(row.email_envio_laudo), 200),
          data_validade: sanitizeText(toStringOrNull(row.data_validade), 30),
          temp_produto: sanitizeText(toStringOrNull(row.temp_produto), 30),
          temp_ambiente: sanitizeText(toStringOrNull(row.temp_ambiente), 30),
          parametros,
          ownerId: uid,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        };

        try {
          const ref = doc(db, 'requisicoes', docId);
          const existingReq = reqMap.get(docId);

          if (existingReq) {
            currentOp = 'update';
            if (options.overwriteExisting) {
              const canEditStatus = admin || existingReq.status === 'Pendente';
              const effectiveStatus = canEditStatus ? finalStatus : existingReq.status;
              await updateDoc(ref, {
                status: effectiveStatus,
                laudo_url: laudoUrl,
                laudo_nome: laudoNome,
                has_laudo_arquivo: existingReq.has_laudo_arquivo,
                updated_at: serverTimestamp(),
              });
              report.requisicoes.updated++;
              const info = {
                id: docId,
                status: effectiveStatus,
                has_laudo_arquivo: existingReq.has_laudo_arquivo,
              };
              reqMap.set(docId, info);
              reqMap.set(rawId, info);
            } else {
              report.requisicoes.skipped++;
            }
            if (numero > maxReqNumero) maxReqNumero = numero;
            return;
          }

          currentOp = 'create-pendente';
          await setDoc(ref, reqPayload);

          if (finalStatus !== 'Pendente' || laudoUrl || laudoNome) {
            currentOp = 'create-post-update';
            await updateDoc(ref, {
              status: finalStatus,
              laudo_url: laudoUrl,
              laudo_nome: laudoNome,
              has_laudo_arquivo: false,
              updated_at: serverTimestamp(),
            });
          }

          if (numero > maxReqNumero) maxReqNumero = numero;
          const info = { id: docId, status: finalStatus, has_laudo_arquivo: false };
          reqMap.set(docId, info);
          reqMap.set(rawId, info);
          report.requisicoes.imported++;
        } catch (err) {
          report.requisicoes.errors++;
          const msg = err instanceof Error ? err.message : String(err);
          let extraDiag = '';
          try {
            const [estSnapCheck, prodSnapCheck, reqSnapCheck] = await Promise.all([
              getDoc(doc(db, 'estabelecimentos', resolvedEst.id)).catch(() => null),
              validProdId
                ? getDoc(doc(db, 'produtos', validProdId)).catch(() => null)
                : Promise.resolve(null),
              getDoc(doc(db, 'requisicoes', docId)).catch(() => null),
            ]);
            extraDiag = `estExists=${estSnapCheck ? estSnapCheck.exists() : '?'}, prodExists=${
              validProdId ? (prodSnapCheck ? prodSnapCheck.exists() : '?') : 'n/a'
            }, reqExists=${reqSnapCheck ? reqSnapCheck.exists() : '?'}, num=${numero}`;
          } catch {
            extraDiag = `num=${numero}`;
          }
          console.warn('Migration requisicao warning:', {
            rawId,
            docId,
            currentOp,
            admin,
            numero,
            tipoAnalise,
            finalStatus,
            estId: resolvedEst.id,
            prodId: validProdId,
            extraDiag,
            error: msg,
          });
          warnings.push(
            `Requisição #${rawId} [${currentOp}, admin=${admin}, status=${finalStatus}, tipo=${tipoAnalise}, est=${resolvedEst.id}, prod=${validProdId ?? 'null'}, ${extraDiag}]: ${msg}`
          );
        }
      },
      (done, total) => {
        options.onProgress?.(`Importando requisições (${done}/${total})...`);
      }
    );
  }

  // 5. RNCs
  let maxRncNumero = 0;
  const existingRncIds = new Set<string>();

  const existingRncQuery = admin
    ? query(collection(db, 'rnc'))
    : query(collection(db, 'rnc'), where('ownerId', '==', uid));
  let existingRncSnap;
  try {
    existingRncSnap = await getDocs(existingRncQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'rnc');
  }
  existingRncSnap.docs.forEach((d) => {
    existingRncIds.add(d.id);
    const num = parsePositiveInt(d.data().numero);
    if (num && num > maxRncNumero) maxRncNumero = num;
  });

  let nextFallbackRncNumero = maxRncNumero;
  const preparedRncs = dataset.rnc.map((row, i) => {
    const rawId = toStringOrNull(row.id) ?? String(i + 1);
    const docId = toFirestoreDocId(rawId, i + 1);
    const parsedRncNumero = parsePositiveInt(row.numero) ?? parsePositiveInt(rawId);
    const numero = parsedRncNumero ?? ++nextFallbackRncNumero;
    if (numero > nextFallbackRncNumero) nextFallbackRncNumero = numero;
    return { row, rawId, docId, numero };
  });

  if (preparedRncs.length > 0) {
    options.onProgress?.(`Importando RNCs (0/${preparedRncs.length})...`);
    await runInChunks(
      preparedRncs,
      10,
      async ({ row, rawId, docId, numero }) => {
        const rawReqId = toStringOrNull(row.requisicao_id);

        if (!rawReqId) {
          report.rnc.errors++;
          warnings.push(`RNC #${rawId} ignorado: requisicao_id vazio.`);
          return;
        }

        const resolvedReq =
          reqMap.get(rawReqId) || reqMap.get(toFirestoreDocId(rawReqId, 0));

        if (!resolvedReq) {
          report.rnc.errors++;
          warnings.push(
            `RNC #${rawId} ignorado: requisição vinculada (${rawReqId}) não encontrada.`
          );
          return;
        }
        if (resolvedReq.status !== 'Não Conforme') {
          report.rnc.errors++;
          warnings.push(
            `RNC #${rawId} ignorado: requisição #${rawReqId} está com status "${resolvedReq.status}" (precisa ser "Não Conforme").`
          );
          return;
        }

        try {
          const ref = doc(db, 'rnc', docId);
          const descricao =
            sanitizeText(toStringOrNull(row.descricao_nao_conformidade), 10000) || '';
          const acoes = sanitizeText(toStringOrNull(row.acoes_corretivas), 10000) || '';

          if (existingRncIds.has(docId)) {
            if (options.overwriteExisting) {
              await updateDoc(ref, {
                descricao_nao_conformidade: descricao,
                acoes_corretivas: acoes,
                updated_at: serverTimestamp(),
              });
              report.rnc.updated++;
            } else {
              report.rnc.skipped++;
            }
            if (numero > maxRncNumero) maxRncNumero = numero;
          } else {
            await setDoc(ref, {
              requisicao_id: resolvedReq.id,
              numero,
              descricao_nao_conformidade: descricao,
              acoes_corretivas: acoes,
              ownerId: uid,
              created_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            });
            existingRncIds.add(docId);
            if (numero > maxRncNumero) maxRncNumero = numero;
            report.rnc.imported++;
          }
        } catch (err) {
          report.rnc.errors++;
          warnings.push(`RNC #${rawId}: ${err instanceof Error ? err.message : String(err)}`);
        }
      },
      (done, total) => {
        options.onProgress?.(`Importando RNCs (${done}/${total})...`);
      }
    );
  }

  if (
    !admin &&
    warnings.some((w) => w.toLowerCase().includes('permission'))
  ) {
    warnings.unshift(
      `Você está autenticado como "${userEmail || uid}" (perfil padrão). Caso existam registros pertencentes ao administrador (${ADMIN_EMAIL}), entre com a conta de administrador para importá-los.`
    );
  }

  // 6. Sync sequence counters so future records continue numbering cleanly
  options.onProgress?.('Sincronizando contadores de numeração...');
  if (maxReqNumero > 0) {
    report.syncedReqCounter = await syncSequenceCounter(uid, 'requisicoes', maxReqNumero);
  }
  if (maxRncNumero > 0) {
    report.syncedRncCounter = await syncSequenceCounter(uid, 'rnc', maxRncNumero);
  }

  return report;
}
