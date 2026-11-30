// app/(app)/requisicoes/nova/FormularioRequisicao.tsx

'use client';

import { useState, useEffect } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import {
  db,
  getNextSequenceNumber,
  handleFirestoreError,
  isUserAdmin,
  OperationType,
  sanitizeRequiredText,
  sanitizeText,
} from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';
import type { EstabelecimentoCompleto } from './page';

type ProdutoComParametros = {
  id: string;
  estabelecimento_id: string;
  nome: string;
  numero_registro: string;
  parametros?: { [key: string]: boolean };
};

interface FormularioProps {
  estabelecimentos: EstabelecimentoCompleto[];
}

const TODOS_PARAMETROS_PRODUTO: { [key: string]: { nome: string; grupo: 'micro' | 'fisico' } } = {
  analise_acidez: { nome: 'ACIDEZ', grupo: 'fisico' },
  analise_acido_sorbico: { nome: 'ÁCIDO SÓRBICO E/OU SORBATOS', grupo: 'fisico' },
  analise_aerobios_mesofilos: { nome: 'AERÓBIOS MESÓFILOS', grupo: 'micro' },
  analise_bolores_e_leveduras: { nome: 'BOLORES E LEVEDURAS', grupo: 'micro' },
  analise_cloretos: { nome: 'CLORETOS (TEOR de SAL)', grupo: 'fisico' },
  analise_clostridium_perfringens: { nome: 'CLOSTRIDIUM PERFRINGENS', grupo: 'micro' },
  analise_enterobacteriaceae: { nome: 'ENTEROBACTERIACEAE', grupo: 'micro' },
  analise_escherichia_coli: { nome: 'ESCHERICHIA COLI', grupo: 'micro' },
  analise_estafilococos_coagulase: { nome: 'ESTAFILOCOCOS COAGULASE POSITIVA', grupo: 'micro' },
  analise_gordura: { nome: 'GORDURA', grupo: 'fisico' },
  analise_listeria_monocytogenes: { nome: 'LISTERIA MONOCYTOGENES', grupo: 'micro' },
  analise_nitratos: { nome: 'NITRATOS', grupo: 'fisico' },
  analise_nitritos: { nome: 'NITRITOS', grupo: 'fisico' },
  analise_proteinas: { nome: 'PROTEÍNAS', grupo: 'fisico' },
  analise_reacao_amido: { nome: 'REAÇÃO DE AMIDO (QUALITATIVO)', grupo: 'fisico' },
  analise_relacao_umidade_proteina: { nome: 'RELAÇÃO UMIDADE/PROTEÍNA', grupo: 'fisico' },
  analise_salmonella_sp_25g: { nome: 'SALMONELLA SP/25g', grupo: 'micro' },
  analise_salmonella_spp: { nome: 'SALMONELLA SPP.', grupo: 'micro' },
  analise_teor_de_calcio: { nome: 'TEOR DE CÁLCIO (BASE SECA)', grupo: 'fisico' },
  analise_umidade: { nome: 'UMIDADE', grupo: 'fisico' },
};

const TODOS_PARAMETROS_AGUA: { [key: string]: { nome: string; grupo: 'micro' | 'fisico' } } = {
  analise_coliformes_totais: { nome: 'Coliformes totais', grupo: 'micro' },
  analise_escherichia_coli: { nome: 'Escherichia coli', grupo: 'micro' },
  analise_cor_aparente: { nome: 'Cor aparente', grupo: 'fisico' },
  analise_dureza_total: { nome: 'Dureza total', grupo: 'fisico' },
  analise_ferro: { nome: 'Ferro', grupo: 'fisico' },
  analise_solidos_dissolvidos_totais: { nome: 'Sólidos dissolvidos totais', grupo: 'fisico' },
  analise_turbidez: { nome: 'Turbidez', grupo: 'fisico' },
  analise_ph: { nome: 'pH', grupo: 'fisico' },
};

const allParametroKeys = { ...TODOS_PARAMETROS_PRODUTO, ...TODOS_PARAMETROS_AGUA };
const defaultParametrosState = Object.keys(allParametroKeys).reduce((acc, key) => {
  acc[key] = false;
  return acc;
}, {} as { [key: string]: boolean });

export default function FormularioRequisicao({ estabelecimentos }: FormularioProps) {
  const { user, isAuthReady } = useAuth();

  const [tipoAnalise, setTipoAnalise] = useState('');
  const [selectedEstabelecimentoId, setSelectedEstabelecimentoId] = useState('');
  const [selectedProdutoId, setSelectedProdutoId] = useState('');

  const selectedEstabelecimento = estabelecimentos.find((e) => e.id === selectedEstabelecimentoId);
  const cnpjCpf = selectedEstabelecimento?.cnpj_cpf || '';
  const endereco = selectedEstabelecimento?.endereco || '';
  const [emailLaudoOverride, setEmailLaudoOverride] = useState<string | null>(null);
  const emailLaudo = emailLaudoOverride !== null ? emailLaudoOverride : (selectedEstabelecimento?.email_laudo || '');

  const [dataColeta, setDataColeta] = useState('');
  const [horaColeta, setHoraColeta] = useState('');
  const [mesReferencia, setMesReferencia] = useState('');
  const [numeroLacre, setNumeroLacre] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [dataProducaoLote, setDataProducaoLote] = useState('');
  const [tipoProdutoTemperatura, setTipoProdutoTemperatura] = useState('');
  const [dataValidade, setDataValidade] = useState('');
  const [tempProduto, setTempProduto] = useState('');
  const [tempAmbiente, setTempAmbiente] = useState('');

  const [produtos, setProdutos] = useState<ProdutoComParametros[]>([]);
  const [loadingProdutos, setLoadingProdutos] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');

  const [grupoAnalise, setGrupoAnalise] = useState('ambas');
  const [parametrosSelecionados, setParametrosSelecionados] = useState(defaultParametrosState);

  const produtoSelecionadoInfo =
    produtos.find((p) => p.id === selectedProdutoId) || null;

  useEffect(() => {
    let active = true;
    const fetchProdutos = async () => {
      if (!isAuthReady || !user) return;
      if (tipoAnalise === 'PRODUTO' && selectedEstabelecimentoId) {
        try {
          const q = isUserAdmin(user.email)
            ? query(collection(db, 'produtos'), where('estabelecimento_id', '==', selectedEstabelecimentoId))
            : query(collection(db, 'produtos'), where('ownerId', '==', user.uid));

          const snap = await getDocs(q);
          if (!active) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ProdutoComParametros, 'id'>) }))
            .filter((p) => p.estabelecimento_id === selectedEstabelecimentoId)
            .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
          setProdutos(list);
        } catch (error) {
          try {
            handleFirestoreError(error, OperationType.LIST, 'produtos');
          } catch {
            if (active) setMessage('Falha ao carregar produtos.');
          }
        } finally {
          if (active) setLoadingProdutos(false);
        }
      }
    };
    fetchProdutos();
    return () => {
      active = false;
    };
  }, [isAuthReady, user, tipoAnalise, selectedEstabelecimentoId]);

  useEffect(() => {
    let active = true;
    async function fetchParametrosAgua() {
      if (!isAuthReady || !user || tipoAnalise !== 'AGUA') return;

      const docId = `${user.uid}_AGUA`;
      try {
        const snap = await getDoc(doc(db, 'parametros_padrao', docId));
        if (!active) return;
        if (snap.exists() && snap.data().parametros) {
          const parametrosFromDb = snap.data().parametros as Record<string, unknown>;
          const novos: { [key: string]: boolean } = {};
          Object.keys(TODOS_PARAMETROS_AGUA).forEach((key) => {
            novos[key] = Boolean(parametrosFromDb[key]);
          });
          setParametrosSelecionados({ ...defaultParametrosState, ...novos });
        } else {
          setParametrosSelecionados(defaultParametrosState);
        }
      } catch (error) {
        console.error('Erro ao buscar parâmetros padrão (ÁGUA):', error);
      }
    }

    fetchParametrosAgua();
    return () => {
      active = false;
    };
  }, [isAuthReady, user, tipoAnalise]);

  const handleEstabelecimentoChange = (newEstId: string) => {
    setSelectedEstabelecimentoId(newEstId);
    setEmailLaudoOverride(null);
    setSelectedProdutoId('');
    setProdutos([]);
    if (tipoAnalise === 'PRODUTO' && newEstId) {
      setLoadingProdutos(true);
    }
  };

  const handleTipoAnaliseChange = (newTipo: string) => {
    setTipoAnalise(newTipo);
    setSelectedProdutoId('');
    setGrupoAnalise('ambas');
    setParametrosSelecionados(defaultParametrosState);
    if (newTipo === 'PRODUTO' && selectedEstabelecimentoId) {
      setLoadingProdutos(true);
    } else {
      setProdutos([]);
      setLoadingProdutos(false);
    }
  };

  const handleProdutoChange = (newProdId: string) => {
    setSelectedProdutoId(newProdId);
    setGrupoAnalise('ambas');
    if (newProdId) {
      const produto = produtos.find((p) => p.id === newProdId) || null;
      const parametrosIniciais: { [key: string]: boolean } = {};
      Object.keys(TODOS_PARAMETROS_PRODUTO).forEach((key) => {
        parametrosIniciais[key] = Boolean(produto?.parametros?.[key]);
      });
      setParametrosSelecionados({ ...defaultParametrosState, ...parametrosIniciais });
    } else {
      setParametrosSelecionados(defaultParametrosState);
    }
  };

  const handleParametroChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, checked } = e.target;
    setParametrosSelecionados((prevState) => ({
      ...prevState,
      [name]: checked,
    }));
  };

  const handleGrupoChange = (novoGrupo: string) => {
    setGrupoAnalise(novoGrupo);

    if (tipoAnalise === 'AGUA') {
      const currentState = { ...parametrosSelecionados };
      Object.keys(TODOS_PARAMETROS_AGUA).forEach((key) => {
        const paramInfo = TODOS_PARAMETROS_AGUA[key];
        if (novoGrupo === 'micro' && paramInfo.grupo !== 'micro') {
          currentState[key] = false;
        } else if (novoGrupo === 'fisico' && paramInfo.grupo !== 'fisico') {
          currentState[key] = false;
        }
      });
      setParametrosSelecionados(currentState);
      return;
    }

    if (!produtoSelecionadoInfo) return;

    const defaultsDoProduto: { [key: string]: boolean } = {};
    Object.keys(TODOS_PARAMETROS_PRODUTO).forEach((key) => {
      defaultsDoProduto[key] = Boolean(produtoSelecionadoInfo.parametros?.[key]);
    });

    const currentState = { ...parametrosSelecionados };
    Object.keys(TODOS_PARAMETROS_PRODUTO).forEach((key) => {
      const paramInfo = TODOS_PARAMETROS_PRODUTO[key];
      if (novoGrupo === 'micro') {
        currentState[key] = paramInfo.grupo === 'micro' ? defaultsDoProduto[key] : false;
      } else if (novoGrupo === 'fisico') {
        currentState[key] = paramInfo.grupo === 'fisico' ? defaultsDoProduto[key] : false;
      } else {
        currentState[key] = defaultsDoProduto[key];
      }
    });

    setParametrosSelecionados(currentState);
  };

  const renderParametros = (grupo: 'micro' | 'fisico') => {
    const paramSet = tipoAnalise === 'AGUA' ? TODOS_PARAMETROS_AGUA : TODOS_PARAMETROS_PRODUTO;
    const parametrosDoGrupo = Object.keys(paramSet).filter((key) => {
      if (paramSet[key].grupo !== grupo) return false;
      if (produtoSelecionadoInfo) return Boolean(produtoSelecionadoInfo.parametros?.[key]);
      return true;
    });

    if (parametrosDoGrupo.length === 0) {
      return (
        <p className="text-gray-500 text-sm">
          Nenhum parâmetro {grupo === 'micro' ? 'microbiológico' : 'físico-químico'} disponível.
        </p>
      );
    }

    return (
      <div className="space-y-2">
        {parametrosDoGrupo.map((key) => (
          <label key={key} className="flex items-center space-x-2">
            <input
              type="checkbox"
              name={key}
              checked={Boolean(parametrosSelecionados[key])}
              onChange={handleParametroChange}
              className="rounded text-blue-600"
            />
            <span className="text-gray-700">{paramSet[key].nome}</span>
          </label>
        ))}
      </div>
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);
    setMessage('');

    const estabelecimento = estabelecimentos.find((est) => est.id === selectedEstabelecimentoId);
    if (!estabelecimento) {
      setMessage('Selecione um estabelecimento válido.');
      setSubmitting(false);
      return;
    }

    try {
      const numero = await getNextSequenceNumber(user.uid, 'requisicoes');

      const paramSet = tipoAnalise === 'AGUA' ? TODOS_PARAMETROS_AGUA : TODOS_PARAMETROS_PRODUTO;
      const sanitizedParams: { [key: string]: boolean } = {};
      Object.keys(paramSet).forEach((key) => {
        sanitizedParams[key] = Boolean(parametrosSelecionados[key]);
      });

      await addDoc(collection(db, 'requisicoes'), {
        numero,
        tipo_analise: tipoAnalise,
        estabelecimento_id: selectedEstabelecimentoId,
        estabelecimento_nome: sanitizeRequiredText(estabelecimento.nome, 200),
        estabelecimento_numero_sim: sanitizeText(estabelecimento.numero_sim, 50),
        estabelecimento_cnpj_cpf: sanitizeText(estabelecimento.cnpj_cpf, 30),
        estabelecimento_endereco: sanitizeText(estabelecimento.endereco, 300),
        produto_id: selectedProdutoId || null,
        produto_nome: produtoSelecionadoInfo ? sanitizeText(produtoSelecionadoInfo.nome, 200) : null,
        status: 'Pendente',
        laudo_url: null,
        laudo_nome: null,
        has_laudo_arquivo: false,
        data_coleta: sanitizeText(dataColeta, 30),
        hora_coleta: sanitizeText(horaColeta, 20),
        mes_referencia: sanitizeText(mesReferencia, 50),
        numero_lacre: sanitizeText(numeroLacre, 50),
        observacoes: sanitizeText(observacoes, 2000),
        data_producao_lote: sanitizeText(dataProducaoLote, 100),
        tipo_produto_temperatura: sanitizeText(tipoProdutoTemperatura, 50),
        email_envio_laudo: sanitizeText(emailLaudo, 200),
        data_validade: sanitizeText(dataValidade, 30),
        temp_produto: sanitizeText(tempProduto, 30),
        temp_ambiente: sanitizeText(tempAmbiente, 30),
        parametros: sanitizedParams,
        ownerId: user.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      setMessage(`Requisição Nº ${numero} enviada com sucesso!`);
      setTipoAnalise('');
      setSelectedEstabelecimentoId('');
      setEmailLaudoOverride(null);
      setSelectedProdutoId('');
      setProdutos([]);
      setDataColeta('');
      setHoraColeta('');
      setMesReferencia('');
      setNumeroLacre('');
      setObservacoes('');
      setDataProducaoLote('');
      setTipoProdutoTemperatura('');
      setGrupoAnalise('ambas');
      setParametrosSelecionados(defaultParametrosState);
      setDataValidade('');
      setTempProduto('');
      setTempAmbiente('');
    } catch (error: unknown) {
      try {
        handleFirestoreError(error, OperationType.CREATE, 'requisicoes');
      } catch (wrapped) {
        setMessage(`Erro ao enviar requisição: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="border rounded-lg p-6">
        <h3 className="text-xl font-semibold text-gray-800 mb-4">Dados da Requisição</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-sm font-medium text-gray-700">Tipo de Análise</label>
            <select value={tipoAnalise} onChange={(e) => handleTipoAnaliseChange(e.target.value)} required className="w-full mt-1 p-2 bg-white border border-gray-300 rounded-md text-gray-800">
              <option value="">-- Selecione --</option>
              <option value="PRODUTO">Produto</option>
              <option value="AGUA">Água</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Estabelecimento</label>
            <select value={selectedEstabelecimentoId} onChange={(e) => handleEstabelecimentoChange(e.target.value)} required className="w-full mt-1 p-2 bg-white border border-gray-300 rounded-md text-gray-800">
              <option value="">-- Selecione --</option>
              {estabelecimentos.map((est) => (
                <option key={est.id} value={est.id}>{est.nome}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4">
          <label className="block text-sm font-medium text-gray-700">CNPJ/CPF</label>
          <input type="text" value={cnpjCpf} disabled className="w-full mt-1 p-2 bg-gray-100 border border-gray-300 rounded-md text-gray-800" />
        </div>
        <div className="mt-4">
          <label className="block text-sm font-medium text-gray-700">Endereço</label>
          <input type="text" value={endereco} disabled className="w-full mt-1 p-2 bg-gray-100 border border-gray-300 rounded-md text-gray-800" />
        </div>
        <div className="mt-4">
          <label className="block text-sm font-medium text-gray-700">Email para Envio do Laudo</label>
          <input type="email" maxLength={200} value={emailLaudo} onChange={(e) => setEmailLaudoOverride(e.target.value)} className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800" />
        </div>
      </div>

      {tipoAnalise === 'PRODUTO' && (
        <div className="border rounded-lg p-6">
          <h3 className="text-xl font-semibold text-gray-800 mb-4">Dados da Amostra (Produto)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700">Produto</label>
              <select value={selectedProdutoId} onChange={(e) => handleProdutoChange(e.target.value)} required disabled={loadingProdutos} className="w-full mt-1 p-2 bg-white border border-gray-300 rounded-md text-gray-800">
                <option value="">{loadingProdutos ? 'Carregando...' : '-- Selecione o produto --'}</option>
                {produtos.map((prod) => (
                  <option key={prod.id} value={prod.id}>{`${prod.numero_registro} - ${prod.nome}`}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Tipo de Produto (Temperatura)</label>
              <select value={tipoProdutoTemperatura} onChange={(e) => setTipoProdutoTemperatura(e.target.value)} className="w-full mt-1 p-2 bg-white border border-gray-300 rounded-md text-gray-800">
                <option value="">-- Selecione --</option>
                <option value="CONGELADO">Congelado</option>
                <option value="RESFRIADO">Resfriado</option>
                <option value="TEMPERATURA AMBIENTE">Temperatura Ambiente</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Data de Produção / Lote</label>
              <input type="text" maxLength={100} value={dataProducaoLote} onChange={(e) => setDataProducaoLote(e.target.value)} className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Data de Validade</label>
              <input type="text" maxLength={30} value={dataValidade} onChange={(e) => setDataValidade(e.target.value)} placeholder="dd/mm/aaaa" className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800" />
            </div>
          </div>
        </div>
      )}

      {tipoAnalise === 'AGUA' && (
        <div className="border rounded-lg p-6">
          <h3 className="text-xl font-semibold text-gray-800 mb-4">Análises Solicitadas (Água)</h3>
          <div>
            <label className="block text-sm font-medium text-gray-700">Filtrar Parâmetros</label>
            <select value={grupoAnalise} onChange={(e) => handleGrupoChange(e.target.value)} className="w-full md:w-1/3 mt-1 p-2 bg-white border border-gray-300 rounded-md text-gray-800">
              <option value="ambas">Ambas</option>
              <option value="micro">Microbiológicas</option>
              <option value="fisico">Físico-Químicas</option>
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 mt-4">
            {(grupoAnalise === 'ambas' || grupoAnalise === 'micro') && (
              <div>
                <h4 className="font-semibold text-gray-700 mb-2">Microbiológicas</h4>
                {renderParametros('micro')}
              </div>
            )}
            {(grupoAnalise === 'ambas' || grupoAnalise === 'fisico') && (
              <div>
                <h4 className="font-semibold text-gray-700 mb-2">Físico-Químicas</h4>
                {renderParametros('fisico')}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="border rounded-lg p-6">
        <h3 className="text-xl font-semibold text-gray-800 mb-4">Dados da Coleta</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-sm font-medium text-gray-700">Data da Coleta</label>
            <input type="date" value={dataColeta} onChange={(e) => setDataColeta(e.target.value)} className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Hora da Coleta</label>
            <input type="time" value={horaColeta} onChange={(e) => setHoraColeta(e.target.value)} className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Temp. Produto (°C)</label>
            <input type="text" maxLength={30} value={tempProduto} onChange={(e) => setTempProduto(e.target.value)} className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Temp. Ambiente (°C)</label>
            <input type="text" maxLength={30} value={tempAmbiente} onChange={(e) => setTempAmbiente(e.target.value)} className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Mês de Referência</label>
            <input type="text" maxLength={50} value={mesReferencia} onChange={(e) => setMesReferencia(e.target.value)} className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Nº do Lacre</label>
            <input type="text" maxLength={50} value={numeroLacre} onChange={(e) => setNumeroLacre(e.target.value)} className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800" />
          </div>
        </div>
      </div>

      {tipoAnalise === 'PRODUTO' && produtoSelecionadoInfo && (
        <div className="border rounded-lg p-6">
          <h3 className="text-xl font-semibold text-gray-800 mb-4">Análises Solicitadas</h3>
          <div>
            <label className="block text-sm font-medium text-gray-700">Filtrar Parâmetros</label>
            <select value={grupoAnalise} onChange={(e) => handleGrupoChange(e.target.value)} className="w-full md:w-1/3 mt-1 p-2 bg-white border border-gray-300 rounded-md text-gray-800">
              <option value="ambas">Ambas</option>
              <option value="micro">Microbiológicas</option>
              <option value="fisico">Físico-Químicas</option>
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 mt-4">
            {(grupoAnalise === 'ambas' || grupoAnalise === 'micro') && (
              <div>
                <h4 className="font-semibold text-gray-700 mb-2">Microbiológicas</h4>
                {renderParametros('micro')}
              </div>
            )}
            {(grupoAnalise === 'ambas' || grupoAnalise === 'fisico') && (
              <div>
                <h4 className="font-semibold text-gray-700 mb-2">Físico-Químicas</h4>
                {renderParametros('fisico')}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="border rounded-lg p-6">
        <h3 className="text-xl font-semibold text-gray-800 mb-4">Observações</h3>
        <textarea maxLength={2000} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={4} className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800"></textarea>
      </div>

      <div className="flex justify-end pt-4">
        <button type="submit" disabled={submitting} className="px-8 py-3 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400">
          {submitting ? 'Enviando...' : 'Enviar Requisição'}
        </button>
      </div>
      {message && <p className="text-center text-sm text-gray-600 mt-4">{message}</p>}
    </form>
  );
}