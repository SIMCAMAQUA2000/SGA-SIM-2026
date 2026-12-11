// lib/supabaseUrl.ts

const PRIVATE_IP_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc00:/i,
  /^\[?fd/i,
  /\.local$/i,
  /\.internal$/i,
  /\.localhost$/i,
];

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return true;
  return PRIVATE_IP_PATTERNS.some((pattern) => pattern.test(host));
}

export function normalizeSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Informe a URL do projeto Supabase (ex: https://xyz.supabase.co).');
  }
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error('URL do Supabase inválida. Exemplo esperado: https://seuprojeto.supabase.co');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('URL do Supabase inválida. Utilize https://');
  }

  const host = parsed.hostname.toLowerCase();
  if (isBlockedHostname(host)) {
    throw new Error('URL inválida para conexão externa com o Supabase.');
  }

  if (host === 'supabase.com' || host === 'app.supabase.com') {
    const match = parsed.pathname.match(/\/(?:dashboard\/)?project\/([a-z0-9]+)/i);
    if (match && match[1] && match[1] !== '_') {
      return `https://${match[1]}.supabase.co`;
    }
    throw new Error(
      'Você colou o link do painel (supabase.com/dashboard). Copie a "Project URL" em Project Settings -> API (ex: https://seuprojeto.supabase.co).'
    );
  }

  if (host.endsWith('.supabase.co') || host.endsWith('.supabase.in')) {
    return `https://${parsed.host}`;
  }

  const cleanPath = parsed.pathname.replace(/\/rest\/v1.*$/i, '').replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}
