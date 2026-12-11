// app/(app)/importar/page.tsx

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/FirebaseProvider';
import { ADMIN_EMAIL } from '@/lib/firebase';
import {
  detectTableKeyFromFileName,
  fetchAllFromSupabaseWithNotice,
  importDatasetToFirestore,
  normalizeSupabaseUrl,
  parseCombinedJsonDataset,
  parseUploadedFileContent,
  type MigrationReport,
  type SupabaseDataset,
  type TableMigrationStats,
} from '@/lib/supabaseMigration';

type ImportMode = 'api' | 'files';

const EMPTY_DATASET: SupabaseDataset = {
  estabelecimentos: [],
  produtos: [],
  parametros_padrao: [],
  requisicoes: [],
  rnc: [],
};

const TABLE_LABELS: { key: keyof SupabaseDataset; label: string; requiredNote: string }[] = [
  {
    key: 'estabelecimentos',
    label: 'Estabelecimentos',
    requiredNote: 'Tabela: estabelecimentos (.csv ou .json)',
  },
  {
    key: 'produtos',
    label: 'Produtos',
    requiredNote: 'Tabela: produtos (.csv ou .json)',
  },
  {
    key: 'parametros_padrao',
    label: 'Parâmetros Padrão (Água)',
    requiredNote: 'Opcional: parametros_padrao (.csv ou .json)',
  },
  {
    key: 'requisicoes',
    label: 'Requisições de Análise',
    requiredNote: 'Tabela: requisicoes (.csv ou .json)',
  },
  {
    key: 'rnc',
    label: 'Relatórios de Não Conformidade (RNC)',
    requiredNote: 'Opcional: rnc (.csv ou .json)',
  },
];

function StatsRow({ label, stats }: { label: string; stats: TableMigrationStats }) {
  return (
    <tr className="border-t">
      <td className="py-2 px-3 font-medium text-gray-800">{label}</td>
      <td className="py-2 px-3 text-gray-700 font-mono">{stats.total}</td>
      <td className="py-2 px-3 text-green-700 font-mono">{stats.imported}</td>
      <td className="py-2 px-3 text-blue-700 font-mono">{stats.updated}</td>
      <td className="py-2 px-3 text-gray-500 font-mono">{stats.skipped}</td>
      <td className="py-2 px-3 text-red-600 font-mono">{stats.errors}</td>
    </tr>
  );
}

export default function ImportarSupabasePage() {
  const { user, isAuthReady, isAdmin, permissions } = useAuth();

  const [mode, setMode] = useState<ImportMode>('api');
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseKey, setSupabaseKey] = useState('');
  const [dataset, setDataset] = useState<SupabaseDataset>(EMPTY_DATASET);
  const [fileNames, setFileNames] = useState<Partial<Record<keyof SupabaseDataset, string>>>({});
  const [overwriteExisting, setOverwriteExisting] = useState(false);

  const [fetching, setFetching] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [report, setReport] = useState<MigrationReport | null>(null);
  const [copiedWarnings, setCopiedWarnings] = useState(false);

  const totalLoaded =
    dataset.estabelecimentos.length +
    dataset.produtos.length +
    dataset.parametros_padrao.length +
    dataset.requisicoes.length +
    dataset.rnc.length;

  const canImport = isAdmin || permissions.importar_dados;

  const handleFetchFromSupabase = async (e: React.FormEvent) => {
    e.preventDefault();
    setFetching(true);
    setErrorMsg('');
    setNoticeMsg('');
    setReport(null);
    setProgressMsg('Conectando ao Supabase e buscando tabelas...');

    try {
      const normalized = normalizeSupabaseUrl(supabaseUrl);
      setSupabaseUrl(normalized);
      const result = await fetchAllFromSupabaseWithNotice(normalized, supabaseKey);
      setDataset(result.dataset);
      if (result.notice) {
        setNoticeMsg(result.notice);
        setProgressMsg('');
      } else {
        setProgressMsg(
          'Dados carregados! Confira a prévia abaixo e clique em Importar para o Firebase.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setProgressMsg('');
    } finally {
      setFetching(false);
    }
  };

  const handleFileChange = async (
    tableKey: keyof SupabaseDataset,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setNoticeMsg('');
    setReport(null);

    try {
      const text = await file.text();
      const combined = parseCombinedJsonDataset(text);
      if (combined && combined[tableKey]) {
        setDataset((prev) => ({
          ...prev,
          [tableKey]: combined[tableKey] || [],
        }));
      } else {
        const rows = parseUploadedFileContent(file.name, text);
        setDataset((prev) => ({
          ...prev,
          [tableKey]: rows,
        }));
      }
      setFileNames((prev) => ({
        ...prev,
        [tableKey]: file.name,
      }));
    } catch (err) {
      setErrorMsg(
        `Erro ao ler o arquivo "${file.name}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleBatchFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setErrorMsg('');
    setNoticeMsg('');
    setReport(null);

    const nextDataset = { ...dataset };
    const nextFileNames = { ...fileNames };
    const unrecognized: string[] = [];

    try {
      for (const file of files) {
        const text = await file.text();
        const combined = parseCombinedJsonDataset(text);
        if (combined) {
          (Object.keys(combined) as (keyof SupabaseDataset)[]).forEach((k) => {
            if (combined[k]) {
              nextDataset[k] = combined[k] || [];
              nextFileNames[k] = file.name;
            }
          });
          continue;
        }

        const detectedKey = detectTableKeyFromFileName(file.name);
        if (!detectedKey) {
          unrecognized.push(file.name);
          continue;
        }
        nextDataset[detectedKey] = parseUploadedFileContent(file.name, text);
        nextFileNames[detectedKey] = file.name;
      }

      setDataset(nextDataset);
      setFileNames(nextFileNames);

      if (unrecognized.length > 0) {
        setNoticeMsg(
          `Não foi possível identificar automaticamente a tabela de: ${unrecognized.join(', ')}. Selecione esses arquivos nos campos individuais abaixo.`
        );
      } else {
        setProgressMsg('Arquivos carregados na prévia! Clique em Importar para o Firebase.');
      }
    } catch (err) {
      setErrorMsg(
        `Erro ao processar os arquivos: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleClearDataset = () => {
    setDataset(EMPTY_DATASET);
    setFileNames({});
    setReport(null);
    setProgressMsg('');
    setNoticeMsg('');
    setErrorMsg('');
  };

  const handleImportToFirebase = async () => {
    if (!isAuthReady || !user) {
      setErrorMsg('Faça login antes de iniciar a importação.');
      return;
    }
    if (totalLoaded === 0) {
      setErrorMsg(
        'Carregue os dados do Supabase ou envie pelo menos um arquivo CSV/JSON primeiro.'
      );
      return;
    }

    setImporting(true);
    setErrorMsg('');
    setNoticeMsg('');
    setReport(null);
    setCopiedWarnings(false);

    try {
      const result = await importDatasetToFirestore(dataset, user.uid, user.email, {
        overwriteExisting,
        emailVerified: user.emailVerified,
        isAdminOverride: isAdmin,
        onProgress: (msg) => setProgressMsg(msg),
      });
      setReport(result);
      setProgressMsg('Importação concluída!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setProgressMsg('');
    } finally {
      setImporting(false);
    }
  };

  const handleCopyWarnings = async () => {
    if (!report || report.warnings.length === 0) return;
    try {
      await navigator.clipboard.writeText(report.warnings.join('\n'));
      setCopiedWarnings(true);
      setTimeout(() => setCopiedWarnings(false), 3000);
    } catch {
      // ignore clipboard error
    }
  };

  const totalReportErrors = report
    ? report.estabelecimentos.errors +
      report.produtos.errors +
      report.parametros_padrao.errors +
      report.requisicoes.errors +
      report.rnc.errors
    : 0;

  return (
    <div className="flex justify-center min-h-screen bg-gray-100 py-10">
      <div className="w-full max-w-5xl p-8 bg-white rounded-lg shadow-md space-y-8">
        <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-4 border-b pb-4">
          <div>
            <h1 className="text-3xl font-bold text-gray-800">
              Importar Dados do Supabase
            </h1>
            <p className="text-sm text-gray-600 mt-1">
              Transfira estabelecimentos, produtos, parâmetros de água, requisições e RNCs diretamente para o Firebase.
            </p>
          </div>
          <Link
            href="/dashboard"
            className="px-4 py-2 text-sm font-semibold text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300 self-start md:self-auto"
          >
            Voltar ao Dashboard
          </Link>
        </div>

        {user && (
          <div
            className={`border rounded-md p-4 text-sm space-y-1 ${
              canImport
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <p className="font-semibold">
              Sessão ativa: {user.email}{' '}
              <span className="font-normal">
                ({isAdmin ? 'Administrador' : canImport ? 'Importação liberada' : 'Sem permissão de importação'})
              </span>
            </p>
            {!canImport && (
              <p className="text-xs">
                Seu perfil atual não possui permissão para importar dados em lote. Solicite ao administrador ({ADMIN_EMAIL}) a habilitação de &ldquo;Importar dados&rdquo; no Painel de Segurança.
              </p>
            )}
          </div>
        )}

        <div className="bg-blue-50 border border-blue-200 rounded-md p-4 text-sm text-blue-900 space-y-1">
          <p className="font-semibold">Como funciona:</p>
          <p>
            Se o projeto no Supabase estiver pausado, clique em <strong>Restore / Resume</strong> uma única vez no painel do Supabase para liberar a leitura, ou baixe as tabelas em CSV pelo <strong>Table Editor</strong> e envie na aba 2.
          </p>
          <p>
            As credenciais ou arquivos informados aqui são processados apenas durante esta importação e nunca são armazenados.
          </p>
        </div>

        {/* Seleção do Modo */}
        <div className="flex space-x-2 border-b pb-3">
          <button
            type="button"
            onClick={() => setMode('api')}
            className={`px-4 py-2 text-sm font-semibold rounded-md ${
              mode === 'api'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            1. Conexão Direta (Supabase API)
          </button>
          <button
            type="button"
            onClick={() => setMode('files')}
            className={`px-4 py-2 text-sm font-semibold rounded-md ${
              mode === 'files'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            2. Upload de Arquivos (CSV / JSON)
          </button>
        </div>

        {mode === 'api' ? (
          <form onSubmit={handleFetchFromSupabase} className="space-y-4 border rounded-lg p-6 bg-gray-50">
            <h2 className="text-xl font-semibold text-gray-800">
              Conectar ao Supabase para Leitura Única
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="supabaseUrl" className="block text-sm font-medium text-gray-700">
                  Project URL (Supabase)
                </label>
                <input
                  id="supabaseUrl"
                  type="text"
                  required
                  placeholder="https://seuprojeto.supabase.co"
                  value={supabaseUrl}
                  onChange={(e) => setSupabaseUrl(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-white border border-gray-300 rounded-md text-gray-800"
                />
              </div>
              <div>
                <label htmlFor="supabaseKey" className="block text-sm font-medium text-gray-700">
                  API Key (service_role / Secret key recomendada)
                </label>
                <input
                  id="supabaseKey"
                  type="password"
                  required
                  placeholder="sb_secret_... ou eyJhbGciOi..."
                  value={supabaseKey}
                  onChange={(e) => setSupabaseKey(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-white border border-gray-300 rounded-md text-gray-800"
                />
              </div>
            </div>
            <p className="text-xs text-gray-600">
              Dica: No painel do Supabase, acesse <strong>Project Settings &rarr; API</strong> (ou <strong>API Keys</strong>), copie a <strong>Project URL</strong> e a chave <code>service_role</code> / <code>Secret key</code> para ignorar bloqueios de RLS durante a leitura.
            </p>
            <div className="flex items-center space-x-3 pt-2">
              <button
                type="submit"
                disabled={fetching || importing}
                className="px-5 py-2 font-bold text-white bg-slate-800 rounded-md hover:bg-slate-700 disabled:bg-gray-400"
              >
                {fetching ? 'Buscando dados...' : 'Buscar Dados do Supabase'}
              </button>
              {totalLoaded > 0 && (
                <button
                  type="button"
                  onClick={handleClearDataset}
                  disabled={fetching || importing}
                  className="px-4 py-2 text-sm text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300"
                >
                  Limpar Prévia
                </button>
              )}
            </div>
          </form>
        ) : (
          <div className="space-y-4 border rounded-lg p-6 bg-gray-50">
            <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-3">
              <h2 className="text-xl font-semibold text-gray-800">
                Enviar Arquivos Exportados do Supabase (CSV ou JSON)
              </h2>
              {totalLoaded > 0 && (
                <button
                  type="button"
                  onClick={handleClearDataset}
                  disabled={importing}
                  className="px-3 py-1 text-sm text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300 self-start"
                >
                  Limpar Arquivos
                </button>
              )}
            </div>

            <div className="p-4 bg-white border border-dashed border-blue-400 rounded-md space-y-2">
              <label className="block text-sm font-semibold text-blue-900">
                Seleção Rápida (vários arquivos de uma vez)
              </label>
              <p className="text-xs text-gray-600">
                Selecione juntos os CSVs/JSONs baixados do Supabase (ex: <code>estabelecimentos_rows.csv</code>, <code>produtos_rows.csv</code>, <code>requisicoes_rows.csv</code>, <code>rnc_rows.csv</code>) para preencher todas as tabelas automaticamente.
              </p>
              <input
                type="file"
                multiple
                accept=".csv,.json"
                onChange={handleBatchFilesChange}
                className="w-full text-sm text-gray-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-blue-300 file:bg-blue-50 file:text-blue-800 hover:file:bg-blue-100"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {TABLE_LABELS.map((item) => (
                <div key={item.key} className="p-4 bg-white border rounded-md">
                  <label className="block text-sm font-semibold text-gray-800">
                    {item.label}
                  </label>
                  <p className="text-xs text-gray-500 mb-2">{item.requiredNote}</p>
                  <input
                    type="file"
                    accept=".csv,.json"
                    onChange={(e) => handleFileChange(item.key, e)}
                    className="w-full text-sm text-gray-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-gray-300 file:bg-gray-50 file:text-gray-700 hover:file:bg-gray-100"
                  />
                  {fileNames[item.key] && (
                    <p className="text-xs text-green-700 mt-1">
                      Carregado: {fileNames[item.key]} ({dataset[item.key].length} registros)
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Prévia dos Registros Carregados */}
        <div className="border rounded-lg p-6 space-y-4">
          <h2 className="text-xl font-semibold text-gray-800">
            Prévia para Importação
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {TABLE_LABELS.map((item) => (
              <div key={item.key} className="p-3 bg-gray-50 border rounded-md text-center">
                <p className="text-xs text-gray-500">{item.label}</p>
                <p className="text-2xl font-bold text-gray-800 font-mono mt-1">
                  {dataset[item.key].length}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pt-2 border-t">
            <label className="flex items-center space-x-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
                className="rounded text-blue-600"
              />
              <span>Atualizar registros já importados anteriormente (se existirem)</span>
            </label>

            <button
              type="button"
              onClick={handleImportToFirebase}
              disabled={importing || fetching || totalLoaded === 0 || !canImport}
              className="px-6 py-3 font-bold text-white bg-green-600 rounded-md hover:bg-green-700 disabled:bg-gray-400"
            >
              {importing
                ? 'Importando para o Firebase...'
                : `Importar ${totalLoaded} Registros para o Firebase`}
            </button>
          </div>
        </div>

        {progressMsg && (
          <div className="p-4 bg-gray-50 border rounded-md text-sm text-gray-800 font-medium">
            {progressMsg}
          </div>
        )}

        {noticeMsg && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-md text-sm text-amber-900">
            {noticeMsg}
          </div>
        )}

        {errorMsg && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-md text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        {/* Relatório Final */}
        {report && (
          <div
            className={`border rounded-lg p-6 space-y-4 ${
              totalReportErrors === 0 ? 'bg-green-50/40 border-green-200' : 'bg-amber-50/40 border-amber-200'
            }`}
          >
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
              <h2 className="text-xl font-semibold text-gray-800">
                Resultado da Importação
              </h2>
              <span
                className={`text-sm font-semibold ${
                  totalReportErrors === 0 ? 'text-green-700' : 'text-amber-700'
                }`}
              >
                {totalReportErrors === 0
                  ? 'Importação concluída sem erros!'
                  : `Concluída com ${totalReportErrors} ocorrência(s)`}
              </span>
            </div>

            <div className="overflow-x-auto bg-white border rounded-md">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-100">
                  <tr>
                    <th className="py-2 px-3 text-left text-gray-600 font-semibold">Tabela</th>
                    <th className="py-2 px-3 text-left text-gray-600 font-semibold">Lidos</th>
                    <th className="py-2 px-3 text-left text-gray-600 font-semibold">Importados</th>
                    <th className="py-2 px-3 text-left text-gray-600 font-semibold">Atualizados</th>
                    <th className="py-2 px-3 text-left text-gray-600 font-semibold">Já existentes</th>
                    <th className="py-2 px-3 text-left text-gray-600 font-semibold">Erros</th>
                  </tr>
                </thead>
                <tbody>
                  <StatsRow label="Estabelecimentos" stats={report.estabelecimentos} />
                  <StatsRow label="Produtos" stats={report.produtos} />
                  <StatsRow label="Parâmetros Água" stats={report.parametros_padrao} />
                  <StatsRow label="Requisições" stats={report.requisicoes} />
                  <StatsRow label="RNCs" stats={report.rnc} />
                </tbody>
              </table>
            </div>

            {(report.syncedReqCounter > 0 || report.syncedRncCounter > 0) && (
              <p className="text-xs text-gray-600">
                Contadores sincronizados — próxima requisição: Nº {report.syncedReqCounter + 1}
                {report.syncedRncCounter > 0 ? ` | próximo RNC: Nº ${report.syncedRncCounter + 1}` : ''}.
              </p>
            )}

            {report.warnings.length > 0 && (
              <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-md space-y-2">
                <div className="flex justify-between items-center">
                  <p className="text-sm font-semibold text-yellow-800">
                    Avisos ({report.warnings.length}):
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyWarnings}
                    className="px-2.5 py-1 text-xs font-medium text-yellow-900 bg-yellow-200/70 hover:bg-yellow-200 rounded"
                  >
                    {copiedWarnings ? 'Copiado!' : 'Copiar avisos'}
                  </button>
                </div>
                <ul className="text-xs text-yellow-900 list-disc pl-5 space-y-0.5 max-h-52 overflow-y-auto">
                  {report.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/estabelecimentos/gerenciar"
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700"
              >
                Ver Cadastros
              </Link>
              <Link
                href="/historico"
                className="px-4 py-2 text-sm font-semibold text-white bg-slate-800 rounded-md hover:bg-slate-700"
              >
                Ver Histórico
              </Link>
              <Link
                href="/dashboard"
                className="px-4 py-2 text-sm font-semibold text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300"
              >
                Ir ao Dashboard
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
