// app/api/supabase-fetch/route.ts

import { NextRequest, NextResponse } from 'next/server';
import { isBlockedHostname, normalizeSupabaseUrl } from '@/lib/supabaseUrl';

type SupabaseRow = Record<string, unknown>;

interface SupabaseDatasetPayload {
  estabelecimentos: SupabaseRow[];
  produtos: SupabaseRow[];
  parametros_padrao: SupabaseRow[];
  requisicoes: SupabaseRow[];
  rnc: SupabaseRow[];
}

function isLikelyAnonOrPublishableKey(apiKey: string): boolean {
  const trimmed = apiKey.trim();
  if (trimmed.startsWith('sb_publishable_')) return true;
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const json = Buffer.from(parts[1], 'base64url').toString('utf8');
      const payload = JSON.parse(json) as { role?: string };
      return payload?.role === 'anon';
    } catch {
      return false;
    }
  }
  return false;
}

async function fetchTableFromRest(
  cleanUrl: string,
  apiKey: string,
  tableName: string,
  optional = false
): Promise<{ rows: SupabaseRow[]; found: boolean }> {
  const cleanKey = apiKey.trim();
  const pageSize = 1000;
  let offset = 0;
  const allRows: SupabaseRow[] = [];

  while (true) {
    const endpoint = `${cleanUrl}/rest/v1/${tableName}?select=*`;
    const targetUrl = new URL(endpoint);
    if (isBlockedHostname(targetUrl.hostname)) {
      throw new Error('Endereço bloqueado por segurança.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'GET',
        headers: {
          apikey: cleanKey,
          Authorization: `Bearer ${cleanKey}`,
          Range: `${offset}-${offset + pageSize - 1}`,
          'Range-Unit': 'items',
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(
          `Tempo esgotado ao consultar "${tableName}" no Supabase. Se o projeto estiver retomando de uma pausa, aguarde alguns segundos ou exporte em CSV/JSON.`
        );
      }
      throw new Error(
        `Não foi possível conectar ao Supabase (${cleanUrl}). Verifique a URL ou se o projeto está ativo.`
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      let details = '';
      try {
        details = await response.text();
      } catch {
        details = '';
      }

      if (response.status === 404 && optional && !details.includes('PGRST125')) {
        return { rows: [], found: false };
      }

      if (details.includes('PGRST125')) {
        throw new Error(
          `URL do Supabase inválida (${endpoint}). Informe apenas a URL base do projeto, sem "/rest/v1" (ex: https://seuprojeto.supabase.co).`
        );
      }

      if (response.status === 540 || details.toLowerCase().includes('paused')) {
        throw new Error(
          'O projeto Supabase está pausado no momento. Acesse o painel do Supabase, clique em "Restore / Resume" uma vez e tente novamente (ou use a aba Upload de Arquivos CSV/JSON).'
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new Error(
          `Acesso negado ao ler a tabela "${tableName}" no Supabase (HTTP ${response.status}). Confira a Project URL e use a chave "service_role" ou "Secret key" (em Project Settings -> API).`
        );
      }

      if (response.status === 404) {
        throw new Error(
          `Tabela "${tableName}" não encontrada neste projeto Supabase. Verifique se a URL é do projeto correto ou importe via arquivos CSV/JSON.`
        );
      }

      throw new Error(
        `Falha ao ler "${tableName}" no Supabase (HTTP ${response.status}): ${details || response.statusText}`
      );
    }

    const batch = (await response.json()) as unknown;
    if (!Array.isArray(batch)) {
      throw new Error(`Resposta inesperada da tabela "${tableName}" no Supabase.`);
    }

    allRows.push(...(batch as SupabaseRow[]));
    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  return { rows: allRows, found: true };
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      supabaseUrl?: unknown;
      supabaseKey?: unknown;
    };

    const rawUrl = typeof body?.supabaseUrl === 'string' ? body.supabaseUrl : '';
    const rawKey = typeof body?.supabaseKey === 'string' ? body.supabaseKey.trim() : '';

    const normalizedUrl = normalizeSupabaseUrl(rawUrl);
    if (!rawKey) {
      return NextResponse.json(
        { error: 'Informe a chave API do Supabase.' },
        { status: 400 }
      );
    }

    const [estRes, prodRes, paramRes, reqRes, rncRes] = await Promise.all([
      fetchTableFromRest(normalizedUrl, rawKey, 'estabelecimentos', false),
      fetchTableFromRest(normalizedUrl, rawKey, 'produtos', true),
      fetchTableFromRest(normalizedUrl, rawKey, 'parametros_padrao', true),
      fetchTableFromRest(normalizedUrl, rawKey, 'requisicoes', true),
      fetchTableFromRest(normalizedUrl, rawKey, 'rnc', true),
    ]);

    let rncRows = rncRes.rows;
    if (!rncRes.found) {
      const rncsFallback = await fetchTableFromRest(normalizedUrl, rawKey, 'rncs', true);
      if (rncsFallback.found) {
        rncRows = rncsFallback.rows;
      }
    }

    const dataset: SupabaseDatasetPayload = {
      estabelecimentos: estRes.rows,
      produtos: prodRes.rows,
      parametros_padrao: paramRes.rows,
      requisicoes: reqRes.rows,
      rnc: rncRows,
    };

    const total =
      dataset.estabelecimentos.length +
      dataset.produtos.length +
      dataset.parametros_padrao.length +
      dataset.requisicoes.length +
      dataset.rnc.length;

    let notice: string | null = null;
    if (total === 0 && isLikelyAnonOrPublishableKey(rawKey)) {
      notice =
        'A conexão funcionou, mas nenhuma linha foi retornada. Se as tabelas do Supabase têm RLS ativado, a chave "anon" / "publishable" não tem permissão de leitura — use a chave "service_role" / "Secret key" (Project Settings -> API) ou exporte as tabelas em CSV.';
    } else if (total === 0) {
      notice = 'A conexão funcionou, mas todas as tabelas consultadas estão vazias neste projeto.';
    }

    return NextResponse.json({
      normalizedUrl,
      dataset,
      notice,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao conectar ao Supabase.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
