// app/(app)/rnc/[id]/page.tsx

'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  db,
  extractYearFromFirestoreDate,
  formatFirestoreDate,
  handleFirestoreError,
  OperationType,
  sanitizeRequiredText,
} from '@/lib/firebase';
import { generateRncPdf } from '@/lib/pdfGenerator';
import { useAuth } from '@/components/FirebaseProvider';

const brasaoCamaquaUrl = '/images/brasao_camaqua_final.png';
const brasaoSimUrl = '/images/brasao-sim.png';

function SectionTitle({ title }: { title: string }) {
  return (
    <tr className="bg-gray-100 print:bg-gray-100">
      <th colSpan={2} className="p-1 text-left font-bold border-b border-gray-400 text-sm">
        {title}
      </th>
    </tr>
  );
}

interface RncDoc {
  id: string;
  requisicao_id: string;
  numero: number;
  descricao_nao_conformidade?: string;
  acoes_corretivas?: string;
  created_at?: unknown;
}

interface RequisicaoRefDoc {
  id: string;
  numero: number;
  data_coleta?: string | null;
  estabelecimento_nome?: string;
  estabelecimento_numero_sim?: string | null;
  produto_nome?: string | null;
  data_producao_lote?: string | null;
}

export default function RNCPage() {
  const params = useParams();
  const id = params.id as string;
  const { user, isAuthReady, isAdmin, permissions } = useAuth();
  const canManageRnc = isAdmin || permissions.gerenciar_rnc;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rnc, setRnc] = useState<RncDoc | null>(null);
  const [requisicao, setRequisicao] = useState<RequisicaoRefDoc | null>(null);
  const [message, setMessage] = useState('');

  const [descricao, setDescricao] = useState('');
  const [acoes, setAcoes] = useState('');
  const [printing, setPrinting] = useState(false);

  const handlePrint = async () => {
    if (!rnc || !requisicao || printing) return;
    setPrinting(true);
    setMessage('');
    try {
      await generateRncPdf({
        rncNumero: rnc.numero ?? rnc.id,
        ano: extractYearFromFirestoreDate(rnc.created_at),
        reqNumero: requisicao.numero ?? requisicao.id,
        dataColetaFormatada: formatFirestoreDate(requisicao.data_coleta),
        estabelecimentoNome: requisicao.estabelecimento_nome,
        estabelecimentoNumeroSim: requisicao.estabelecimento_numero_sim,
        produtoNome: requisicao.produto_nome,
        dataProducaoLote: requisicao.data_producao_lote,
        descricao,
        acoes,
      });
      setMessage('PDF da RNC gerado e baixado com sucesso!');
    } catch (err) {
      setMessage(`Erro ao gerar PDF: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPrinting(false);
    }
  };

  useEffect(() => {
    async function fetchData() {
      if (!isAuthReady || !user || !id) return;
      setLoading(true);

      try {
        const rncSnap = await getDoc(doc(db, 'rnc', id));
        if (!rncSnap.exists()) {
          setLoading(false);
          return;
        }

        const rncData = { id: rncSnap.id, ...(rncSnap.data() as Omit<RncDoc, 'id'>) };
        setRnc(rncData);
        setDescricao(rncData.descricao_nao_conformidade || '');
        setAcoes(rncData.acoes_corretivas || '');

        if (rncData.requisicao_id) {
          const reqSnap = await getDoc(doc(db, 'requisicoes', rncData.requisicao_id));
          if (reqSnap.exists()) {
            const reqData = { id: reqSnap.id, ...(reqSnap.data() as Omit<RequisicaoRefDoc, 'id'>) };
            setRequisicao(reqData);
            document.title = `RNC Nº ${rncData.numero ?? rncData.id} (Req ${reqData.numero ?? reqData.id})`;
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `rnc/${id}`);
      } finally {
        setLoading(false);
      }
    }

    fetchData();
  }, [isAuthReady, user, id]);

  const handleSave = async () => {
    setSaving(true);
    setMessage('');
    try {
      await updateDoc(doc(db, 'rnc', id), {
        descricao_nao_conformidade: sanitizeRequiredText(descricao, 10000),
        acoes_corretivas: sanitizeRequiredText(acoes, 10000),
        updated_at: serverTimestamp(),
      });
      setMessage('RNC salvo com sucesso!');
    } catch (err: unknown) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `rnc/${id}`);
      } catch (wrapped) {
        setMessage(`Erro ao salvar RNC: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="w-full max-w-4xl p-8 text-center">Carregando RNC...</div>;
  }

  if (!rnc || !requisicao) {
    return (
      <div className="w-full max-w-4xl p-8 text-center text-red-600 font-bold">
        Erro: RNC ou Requisição de origem não encontrados.
      </div>
    );
  }

  const rncNumero = rnc.numero ?? rnc.id;
  const reqNumero = requisicao.numero ?? requisicao.id;

  return (
    <div className="flex justify-center min-h-screen bg-gray-100 py-10 print:py-0">
      <div className="w-full max-w-4xl p-8 bg-white shadow-md print:shadow-none print:relative">

        {/* LAYOUT DE TELA */}
        <div className="print:hidden">
          <div className="flex justify-between items-center border-b pb-4 mb-6">
            <h1 className="text-2xl font-bold text-gray-800">
              RNC Nº {rncNumero} <span className="text-gray-500 text-lg">(Ref. Requisição {reqNumero})</span>
            </h1>
            <div className="flex items-center space-x-4">
              {canManageRnc && (
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="px-4 py-2 text-sm font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400"
                >
                  {saving ? 'Salvando...' : 'Salvar'}
                </button>
              )}
              <button
                type="button"
                onClick={handlePrint}
                disabled={printing}
                className="px-4 py-2 text-sm font-bold text-white bg-green-600 rounded-md hover:bg-green-700 disabled:bg-gray-400"
              >
                {printing ? 'Gerando PDF...' : 'Imprimir / Baixar PDF'}
              </button>
              <Link href={`/historico/${requisicao.id}`} className="text-blue-600 hover:underline">
                &larr; Voltar para Requisição
              </Link>
            </div>
          </div>

          {message && (
            <p className="mb-4 text-sm text-center text-gray-700 bg-gray-100 p-2 rounded-md">
              {message}
            </p>
          )}

          <div className="mb-8 p-6 bg-gray-50 border border-gray-200 rounded-lg">
            <h3 className="font-bold text-lg mb-4 text-gray-700">Preencher Relatório</h3>
            <div className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  1. Descrição da Não Conformidade
                </label>
                <textarea
                  maxLength={10000}
                  value={descricao}
                  disabled={!canManageRnc}
                  onChange={(e) => setDescricao(e.target.value)}
                  rows={6}
                  className="w-full p-3 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500 text-gray-900 bg-white disabled:bg-gray-100"
                  placeholder="Descreva detalhadamente qual foi o problema encontrado na análise..."
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  2. Ações Corretivas / Preventivas Recomendadas
                </label>
                <textarea
                  maxLength={10000}
                  value={acoes}
                  disabled={!canManageRnc}
                  onChange={(e) => setAcoes(e.target.value)}
                  rows={6}
                  className="w-full p-3 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500 text-gray-900 bg-white disabled:bg-gray-100"
                  placeholder="Quais medidas devem ser tomadas pelo estabelecimento para corrigir e evitar que o problema se repita?"
                />
              </div>
            </div>
          </div>
        </div>

        {/* LAYOUT DE IMPRESSÃO */}
        <div className="hidden print:block w-full text-black">
          <div className="border-2 border-gray-400 p-2 flex justify-between items-center mb-4">
            <img src={brasaoCamaquaUrl} alt="Brasão" width={70} height={70} style={{ objectFit: 'contain' }} />
            <div className="text-center text-sm">
              <p>ESTADO DO RIO GRANDE DO SUL</p>
              <p>PREFEITURA MUNICIPAL DE CAMAQUA</p>
              <p>SECRETARIA MUNICIPAL DE DESENVOLVIMENTO RURAL</p>
              <p className="font-bold">SERVIÇO DE INSPEÇÃO MUNICIPAL</p>
            </div>
            <img src={brasaoSimUrl} alt="SIM" width={70} height={70} style={{ objectFit: 'contain' }} />
          </div>

          <h2 className="text-center font-bold text-xl mb-2">RELATÓRIO DE NÃO CONFORMIDADE (RNC)</h2>
          <p className="text-center font-mono mb-6 text-lg">Nº {rncNumero}/{extractYearFromFirestoreDate(rnc.created_at)}</p>

          <div className="space-y-2 print:pb-20">
            <table className="w-full border-collapse border-2 border-gray-400 text-sm">
              <thead><SectionTitle title="1. IDENTIFICAÇÃO" /></thead>
              <tbody>
                <tr>
                  <td className="p-2 border-r-2 border-gray-400 w-1/3 font-bold bg-gray-50 print:bg-gray-100">Requisição de Origem:</td>
                  <td className="p-2 border-b border-gray-400">
                    Nº {reqNumero} - Data da Coleta: {formatFirestoreDate(requisicao.data_coleta)}
                  </td>
                </tr>
                <tr>
                  <td className="p-2 border-r-2 border-gray-400 font-bold bg-gray-50 print:bg-gray-100">Estabelecimento:</td>
                  <td className="p-2 border-b border-gray-400">
                    {requisicao.estabelecimento_nome} (SIM: {requisicao.estabelecimento_numero_sim})
                  </td>
                </tr>
                <tr>
                  <td className="p-2 border-r-2 border-gray-400 font-bold bg-gray-50 print:bg-gray-100">Produto / Amostra:</td>
                  <td className="p-2">
                    {requisicao.produto_nome} {requisicao.data_producao_lote ? `- Lote: ${requisicao.data_producao_lote}` : ''}
                  </td>
                </tr>
              </tbody>
            </table>

            <table className="w-full border-collapse border-2 border-gray-400 text-sm">
              <thead><SectionTitle title="2. DESCRIÇÃO DA NÃO CONFORMIDADE" /></thead>
              <tbody>
                <tr>
                  <td className="p-3 min-h-32 align-top whitespace-pre-wrap">
                    {descricao || 'Nenhuma descrição informada.'}
                  </td>
                </tr>
              </tbody>
            </table>

            <table className="w-full border-collapse border-2 border-gray-400 text-sm">
              <thead><SectionTitle title="3. AÇÕES CORRETIVAS / PREVENTIVAS RECOMENDADAS" /></thead>
              <tbody>
                <tr>
                  <td className="p-3 min-h-32 align-top whitespace-pre-wrap">
                    {acoes || 'Nenhuma ação registrada.'}
                  </td>
                </tr>
              </tbody>
            </table>

            <table className="w-full border-collapse border-2 border-gray-400 text-sm">
              <thead><SectionTitle title="4. ASSINATURAS" /></thead>
              <tbody>
                <tr>
                  <td className="p-2 w-1/2 h-32 align-bottom text-center border-r border-gray-400">
                    <hr className="border-gray-400 w-3/4 mx-auto" />
                    <p className="text-sm font-bold mt-1">MÉDICO VETERINÁRIO OFICIAL</p>
                    <p className="text-xs">Carimbo/Assinatura</p>
                  </td>
                  <td className="p-2 w-1/2 h-32 align-bottom text-center">
                    <hr className="border-gray-400 w-3/4 mx-auto" />
                    <p className="text-sm font-bold mt-1">CIENTE DO ESTABELECIMENTO</p>
                    <p className="text-xs">Data: ____/____/______</p>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="text-center text-xs border-t border-black pt-2 print:absolute print:bottom-8 print:left-8 print:right-8">
            <p className="font-bold">SECRETARIA MUNICIPAL DE AGRICULTURA E ABASTECIMENTO</p>
            <p>Av. Cônego Luíz Walter Hanquet, 151 Jardim, Camaquâ - RS, 96180-000</p>
            <p>Email: sim.agricultura.camaqua@gmail.com - Tel/Watts: (51) 99544-2158</p>
          </div>
        </div>
      </div>
    </div>
  );
}