// app/api/proxy-storage-file/route.ts

import { NextRequest, NextResponse } from 'next/server';
import { isBlockedHostname } from '@/lib/supabaseUrl';

const MAX_PROXY_BYTES = 25 * 1024 * 1024; // 25 MB

function validateSupabaseStorageUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL do arquivo inválida.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Apenas URLs HTTPS são permitidas.');
  }

  const host = parsed.hostname.toLowerCase();
  if (isBlockedHostname(host)) {
    throw new Error('Host bloqueado por segurança.');
  }

  const isSupabaseHost = host.endsWith('.supabase.co') || host.endsWith('.supabase.in');
  if (!isSupabaseHost || !parsed.pathname.startsWith('/storage/v1/object/')) {
    throw new Error(
      'Apenas links de arquivos do Supabase Storage (/storage/v1/object/...) podem ser transferidos por esta rota.'
    );
  }

  return parsed;
}

function inferFilenameFromUrl(url: URL): string {
  const parts = url.pathname.split('/').filter(Boolean);
  const rawLast = parts[parts.length - 1] || 'laudo';
  try {
    return decodeURIComponent(rawLast).slice(0, 180);
  } catch {
    return rawLast.slice(0, 180);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { url?: unknown };
    const rawUrl = typeof body?.url === 'string' ? body.url : '';
    if (!rawUrl.trim()) {
      return NextResponse.json({ error: 'Informe a URL do arquivo.' }, { status: 400 });
    }

    const targetUrl = validateSupabaseStorageUrl(rawUrl);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);

    let res: Response;
    try {
      res = await fetch(targetUrl.toString(), {
        method: 'GET',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return NextResponse.json(
          { error: 'Tempo esgotado ao baixar o arquivo do Storage legado.' },
          { status: 504 }
        );
      }
      return NextResponse.json(
        { error: 'Não foi possível acessar o arquivo no Supabase Storage.' },
        { status: 502 }
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!res.ok) {
      return NextResponse.json(
        { error: `O Storage retornou erro HTTP ${res.status} ao baixar o arquivo.` },
        { status: res.status === 404 ? 404 : 502 }
      );
    }

    const contentLengthHeader = res.headers.get('content-length');
    if (contentLengthHeader) {
      const len = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(len) && len > MAX_PROXY_BYTES) {
        return NextResponse.json(
          { error: 'Arquivo excede o limite de 25 MB para transferência ao Google Drive.' },
          { status: 413 }
        );
      }
    }

    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_PROXY_BYTES) {
      return NextResponse.json(
        { error: 'Arquivo excede o limite de 25 MB para transferência ao Google Drive.' },
        { status: 413 }
      );
    }

    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const filename = inferFilenameFromUrl(targetUrl);

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'X-Original-Filename': encodeURIComponent(filename),
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro ao transferir arquivo.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
