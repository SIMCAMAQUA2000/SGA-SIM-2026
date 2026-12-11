// app/(app)/requisicoes/nova/FormularioRequisicao.tsx

'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  ensureUserProfile,
  formatFirestoreDate,
  getFriendlyFirestoreErrorMessage,
  getNextSequenceNumber,
  getUtf8ByteLength,
  handleFirestoreError,
  isQuotaExceededError,
  OperationType,
  sanitizeRequiredText,
  sanitizeText,
} from '@/lib/firebase';
import {
  DEFAULT_DRIVE_ROOT_FOLDER_ID,
  DriveApiError,
  ensureEstablishmentDriveStructure,
  ensureRequisicaoDriveFolders,
  extractDriveFolderId,
  isSafeDriveUrl,
  resolveDriveFileUrl,
  uploadBlobToDriveFolder,
} from '@/lib/googleDrive';
import { generateRequisicaoPdfBlob } from '@/lib/pdfGenerator';
import { useAuth } from '@/components/FirebaseProvider';
import GoogleDriveButton from '@/components/GoogleDriveButton';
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
  const {
    user,
    isAuthReady,
    canGlobalRead,
    driveAccessToken,
    isDriveConnected,
    connectGoogleDrive,
    clearDriveToken,
  } = useAuth();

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
  const [syncDriveAfterSave, setSyncDriveAfterSave] = useState(true);
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [lastSavedLinks, setLastSavedLinks] = useState<{
    reqId: string;
    numero: number;
    pdfUrl?: string | null;
    reqFolderUrl?: string | null;
    analiseFolderUrl?: string | null;
  } | null>(null);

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
          const q = canGlobalRead
            ? query(
                collection(db, 'produtos'),
                where('estabelecimento_id', '==', selectedEstabelecimentoId),
                limit(200)
              )
            : query(
                collection(db, 'produtos'),
                where('ownerId', '==', user.uid),
                limit(200)
              );

          const snap = await getDocs(q);
          if (!active) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ProdutoComParametros, 'id'>) }))
            .filter((p) => p.estabelecimento_id === selectedEstabelecimentoId)
            .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
          setProdutos(list);
        } catch (error) {
          if (isQuotaExceededError(error)) {
            if (active) setFeedback({ type: 'error', text: getFriendlyFirestoreErrorMessage(error) });
            return;
          }
          try {
            handleFirestoreError(error, OperationType.LIST, 'produtos');
          } catch (wrapped) {
            if (active) {
              setFeedback({
                type: 'error',
                text: getFriendlyFirestoreErrorMessage(wrapped),
              });
            }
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
  }, [isAuthReady, user, tipoAnalise, selectedEstabelecimentoId, canGlobalRead]);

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
        if (isQuotaExceededError(error)) {
          if (active) setFeedback({ type: 'error', text: getFriendlyFirestoreErrorMessage(error) });
          return;
        }
        try {
          handleFirestoreError(error, OperationType.GET, `parametros_padrao/${docId}`);
        } catch (wrapped) {
          if (active) {
            setFeedback({
              type: 'error',
              text: getFriendlyFirestoreErrorMessage(wrapped),
            });
          }
        }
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
    if (user.emailVerified === false) {
      setFeedback({
        type: 'error',
        text: 'Sua conta precisa estar com e-mail verificado no Google para enviar requisições.',
      });
      return;
    }
    if (tipoAnalise !== 'PRODUTO' && tipoAnalise !== 'AGUA') {
      setFeedback({ type: 'error', text: 'Selecione o tipo de análise.' });
      return;
    }

    const estabelecimento = estabelecimentos.find((est) => est.id === selectedEstabelecimentoId);
    if (!estabelecimento) {
      setFeedback({ type: 'error', text: 'Selecione um estabelecimento válido.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    setLastSavedLinks(null);

    let activeDriveToken = driveAccessToken;
    if (syncDriveAfterSave && !activeDriveToken) {
      try {
        activeDriveToken = await connectGoogleDrive();
      } catch {
        // Se o usuário cancelar ou o popup for bloqueado, ainda salvamos a requisição no banco
      }
    }

    // Garante o documento pai users/{uid} com merge antes da operação (não bloqueante em caso de cota)
    const profileRes = await ensureUserProfile(user);

    const paramSet = tipoAnalise === 'AGUA' ? TODOS_PARAMETROS_AGUA : TODOS_PARAMETROS_PRODUTO;
    const sanitizedParams: { [key: string]: boolean } = {};
    Object.keys(paramSet).forEach((key) => {
      sanitizedParams[key] = Boolean(parametrosSelecionados[key]);
    });

    const produtoIdVal = tipoAnalise === 'PRODUTO' && selectedProdutoId ? selectedProdutoId : null;
    const produtoNomeVal =
      tipoAnalise === 'PRODUTO' && produtoSelecionadoInfo
        ? sanitizeText(produtoSelecionadoInfo.nome, 200)
        : null;

    const draftFields = {
      tipo_analise: tipoAnalise as 'PRODUTO' | 'AGUA',
      estabelecimento_id: selectedEstabelecimentoId,
      estabelecimento_nome: sanitizeRequiredText(estabelecimento.nome, 200) || 'Estabelecimento',
      estabelecimento_numero_sim: sanitizeText(estabelecimento.numero_sim, 50),
      estabelecimento_cnpj_cpf: sanitizeText(estabelecimento.cnpj_cpf, 30),
      estabelecimento_endereco: sanitizeText(estabelecimento.endereco, 300),
      produto_id: produtoIdVal,
      produto_nome: produtoNomeVal,
      status: 'Pendente' as const,
      laudo_url: null as string | null,
      laudo_nome: null as string | null,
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
    };

    const validateFields = (num: number): string[] => {
      const idRe = /^[a-zA-Z0-9_\-]+$/;
      const bad: string[] = [];
      if (!Number.isInteger(num) || num < 1) bad.push('numero');
      if (draftFields.tipo_analise !== 'PRODUTO' && draftFields.tipo_analise !== 'AGUA') {
        bad.push('tipo_analise');
      }
      if (!idRe.test(draftFields.estabelecimento_id)) bad.push('estabelecimento_id');
      if (
        !draftFields.estabelecimento_nome ||
        getUtf8ByteLength(draftFields.estabelecimento_nome) > 200
      ) {
        bad.push('estabelecimento_nome');
      }
      const optionalStringLimits: Array<[keyof typeof draftFields, number]> = [
        ['estabelecimento_numero_sim', 50],
        ['estabelecimento_cnpj_cpf', 30],
        ['estabelecimento_endereco', 300],
        ['produto_id', 128],
        ['produto_nome', 200],
        ['laudo_url', 2000],
        ['laudo_nome', 255],
        ['data_coleta', 30],
        ['hora_coleta', 20],
        ['mes_referencia', 50],
        ['numero_lacre', 50],
        ['observacoes', 2000],
        ['data_producao_lote', 100],
        ['tipo_produto_temperatura', 50],
        ['email_envio_laudo', 200],
        ['data_validade', 30],
        ['temp_produto', 30],
        ['temp_ambiente', 30],
      ];
      for (const [field, maxLen] of optionalStringLimits) {
        const val = draftFields[field];
        if (val !== null && (typeof val !== 'string' || getUtf8ByteLength(val) > maxLen)) {
          bad.push(String(field));
        }
      }
      if (draftFields.produto_id && !idRe.test(draftFields.produto_id)) {
        bad.push('produto_id:regex');
      }
      if (draftFields.status !== 'Pendente') bad.push('status');
      if (typeof draftFields.has_laudo_arquivo !== 'boolean') bad.push('has_laudo_arquivo');
      if (!idRe.test(draftFields.ownerId)) bad.push('ownerId');
      for (const [pk, pv] of Object.entries(draftFields.parametros)) {
        if (!(pk in allParametroKeys) || typeof pv !== 'boolean') {
          bad.push(`param:${pk}`);
        }
      }
      return bad;
    };

    const preflightBad = validateFields(1);
    if (preflightBad.length > 0) {
      setSubmitting(false);
      setFeedback({
        type: 'error',
        text: `Verifique os campos antes do envio: ${preflightBad.join(', ')}`,
      });
      return;
    }

    try {
      const rawNumero = await getNextSequenceNumber(user.uid, 'requisicoes');
      const numero = Math.max(1, Math.floor(rawNumero));

      const payload = {
        numero,
        ...draftFields,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };

      let createdReqId = '';
      try {
        const createdRef = await addDoc(collection(db, 'requisicoes'), payload);
        createdReqId = createdRef.id;
      } catch (writeErr: unknown) {
        if (isQuotaExceededError(writeErr)) {
          setFeedback({ type: 'error', text: getFriendlyFirestoreErrorMessage(writeErr) });
          return;
        }
        let diagSummary = '';
        try {
          const badFields = validateFields(numero);
          const [estSnapCheck, prodSnapCheck, userSnapCheck] = await Promise.all([
            getDoc(doc(db, 'estabelecimentos', selectedEstabelecimentoId)).catch(() => null),
            produtoIdVal
              ? getDoc(doc(db, 'produtos', produtoIdVal)).catch(() => null)
              : Promise.resolve(null),
            getDoc(doc(db, 'users', user.uid)).catch(() => null),
          ]);
          const estOwnerOk = estSnapCheck?.exists()
            ? estSnapCheck.data()?.ownerId === user.uid
            : false;
          diagSummary = ` (Diagnóstico: num=${numero}, perfilSync=${profileRes.ok ? 'ok' : profileRes.error || 'falha'}, userDoc=${userSnapCheck ? userSnapCheck.exists() : '?'}, est=${estSnapCheck ? estSnapCheck.exists() : '?'}, dono=${estOwnerOk}, prod=${produtoIdVal ? (prodSnapCheck ? prodSnapCheck.exists() : '?') : 'n/a'}, bad=${badFields.join('|') || 'none'})`;
          console.warn(`[requisicao/create diag]${diagSummary}`);
        } catch {
          // ignore diagnostic failure
        }
        try {
          handleFirestoreError(writeErr, OperationType.CREATE, 'requisicoes');
        } catch (wrapped) {
          setFeedback({
            type: 'error',
            text: `${getFriendlyFirestoreErrorMessage(wrapped)}${diagSummary}`,
          });
        }
        return;
      }

      let driveStatusNote = '';
      let savedDriveLinks: {
        pdfUrl?: string | null;
        reqFolderUrl?: string | null;
        analiseFolderUrl?: string | null;
      } = {};
      if (syncDriveAfterSave && createdReqId && activeDriveToken) {
        try {
          let rootFolderId = DEFAULT_DRIVE_ROOT_FOLDER_ID;
          const cfgSnap = await getDoc(doc(db, 'configuracoes', 'drive')).catch(() => null);
          const cfgId = cfgSnap?.exists()
            ? (cfgSnap.data()?.root_folder_id as string | undefined)
            : undefined;
          if (cfgId && extractDriveFolderId(cfgId)) {
            rootFolderId = cfgId;
          }

          const estFolders = await ensureEstablishmentDriveStructure(
            activeDriveToken,
            estabelecimento,
            rootFolderId
          );

          if (
            estabelecimento.drive_folder_id !== estFolders.drive_folder_id ||
            estabelecimento.drive_req_folder_id !== estFolders.drive_req_folder_id ||
            estabelecimento.drive_analises_folder_id !== estFolders.drive_analises_folder_id
          ) {
            await updateDoc(doc(db, 'estabelecimentos', estabelecimento.id), {
              drive_folder_id: estFolders.drive_folder_id,
              drive_folder_url: estFolders.drive_folder_url,
              drive_req_folder_id: estFolders.drive_req_folder_id,
              drive_req_folder_url: estFolders.drive_req_folder_url,
              drive_analises_folder_id: estFolders.drive_analises_folder_id,
              drive_analises_folder_url: estFolders.drive_analises_folder_url,
              updated_at: serverTimestamp(),
            }).catch(() => {});
          }

          const reqFolders = await ensureRequisicaoDriveFolders(activeDriveToken, estFolders, {
            numero,
            tipo_analise: draftFields.tipo_analise,
            produto_nome: draftFields.produto_nome,
          });

          const keys = Object.keys(paramSet);
          const microList = keys
            .filter((k) => paramSet[k].grupo === 'micro' && Boolean(sanitizedParams[k]))
            .map((k) => paramSet[k].nome);
          const fisicoList = keys
            .filter((k) => paramSet[k].grupo === 'fisico' && Boolean(sanitizedParams[k]))
            .map((k) => paramSet[k].nome);

          const { blob, filename } = await generateRequisicaoPdfBlob({
            numero,
            tipo_analise: draftFields.tipo_analise,
            estabelecimento_nome: draftFields.estabelecimento_nome,
            estabelecimento_numero_sim: draftFields.estabelecimento_numero_sim,
            estabelecimento_cnpj_cpf: draftFields.estabelecimento_cnpj_cpf,
            estabelecimento_endereco: draftFields.estabelecimento_endereco,
            produto_nome: draftFields.produto_nome,
            data_producao_lote: draftFields.data_producao_lote,
            data_validade_formatada: formatFirestoreDate(draftFields.data_validade),
            data_coleta_formatada: formatFirestoreDate(draftFields.data_coleta),
            hora_coleta: draftFields.hora_coleta,
            temp_produto: draftFields.temp_produto,
            temp_ambiente: draftFields.temp_ambiente,
            mes_referencia: draftFields.mes_referencia,
            numero_lacre: draftFields.numero_lacre,
            observacoes: draftFields.observacoes,
            medicoesMicro: microList,
            medicoesFisico: fisicoList,
          });

          const uploadedPdf = await uploadBlobToDriveFolder(
            activeDriveToken,
            reqFolders.drive_req_folder_id,
            filename,
            blob,
            'application/pdf'
          );
          const pdfDriveUrl = resolveDriveFileUrl(uploadedPdf);

          await updateDoc(doc(db, 'requisicoes', createdReqId), {
            drive_req_folder_id: reqFolders.drive_req_folder_id,
            drive_req_folder_url: reqFolders.drive_req_folder_url,
            drive_req_pdf_id: uploadedPdf.id,
            drive_req_pdf_url: pdfDriveUrl,
            drive_req_pdf_nome: sanitizeText(uploadedPdf.name || filename, 255),
            drive_analise_folder_id: reqFolders.drive_analise_folder_id,
            drive_analise_folder_url: reqFolders.drive_analise_folder_url,
            updated_at: serverTimestamp(),
          });

          savedDriveLinks = {
            pdfUrl: pdfDriveUrl,
            reqFolderUrl: reqFolders.drive_req_folder_url,
            analiseFolderUrl: reqFolders.drive_analise_folder_url,
          };

          driveStatusNote = ` Pastas no Google Drive criadas e PDF "${filename}" salvo na pasta Requerimentos.`;
        } catch (driveErr: unknown) {
          if (driveErr instanceof DriveApiError && driveErr.code === 'TOKEN_EXPIRED') {
            clearDriveToken();
          }
          driveStatusNote =
            ' (Aviso: o envio automático para o Google Drive não pôde ser concluído agora; abra os Detalhes da requisição para salvar o PDF no Drive.)';
        }
      } else if (syncDriveAfterSave && !activeDriveToken) {
        driveStatusNote =
          ' (Google Drive não conectado nesta sessão; abra os Detalhes da requisição ou o menu Google Drive para salvar o PDF na pasta.)';
      }

      if (createdReqId) {
        setLastSavedLinks({
          reqId: createdReqId,
          numero,
          ...savedDriveLinks,
        });
      }

      setFeedback({
        type: 'success',
        text: `Requisição Nº ${numero} enviada com sucesso!${driveStatusNote}`,
      });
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
      if (isQuotaExceededError(error)) {
        setFeedback({ type: 'error', text: getFriendlyFirestoreErrorMessage(error) });
        return;
      }
      try {
        handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/counters/requisicoes`);
      } catch (wrapped) {
        setFeedback({
          type: 'error',
          text: getFriendlyFirestoreErrorMessage(wrapped),
        });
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

      <div className="border rounded-lg p-5 bg-slate-50 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Google Drive — Pastas de Requerimentos e Análises
            </h3>
            <p className="text-xs text-slate-600">
              Cria subpastas desta requisição dentro das pastas <strong>Requerimentos</strong> e{' '}
              <strong>Análises</strong> do estabelecimento e envia o PDF automaticamente.
            </p>
          </div>
          {!isDriveConnected ? (
            <GoogleDriveButton
              compact
              disabled={connectingDrive}
              label={connectingDrive ? 'Conectando...' : 'Conectar Google Drive'}
              onClick={async () => {
                setConnectingDrive(true);
                try {
                  await connectGoogleDrive();
                } catch (err) {
                  setFeedback({
                    type: 'error',
                    text: err instanceof Error ? err.message : 'Erro ao conectar Google Drive.',
                  });
                } finally {
                  setConnectingDrive(false);
                }
              }}
            />
          ) : (
            <span className="px-2.5 py-1 text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md self-start">
              Drive Conectado
            </span>
          )}
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-800">
          <input
            type="checkbox"
            checked={syncDriveAfterSave}
            onChange={(e) => setSyncDriveAfterSave(e.target.checked)}
            className="rounded text-blue-600"
          />
          Criar pastas no Google Drive e enviar PDF após salvar requisição
        </label>

        {selectedEstabelecimento && (
          <div className="flex flex-wrap gap-2 text-xs">
            {isSafeDriveUrl(selectedEstabelecimento.drive_folder_url) && (
              <a
                href={selectedEstabelecimento.drive_folder_url!}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 bg-white border border-slate-300 rounded text-slate-700 hover:bg-slate-100"
              >
                Abrir Pasta do Estabelecimento
              </a>
            )}
            {isSafeDriveUrl(selectedEstabelecimento.drive_req_folder_url) && (
              <a
                href={selectedEstabelecimento.drive_req_folder_url!}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 bg-blue-50 border border-blue-200 rounded text-blue-700 hover:bg-blue-100"
              >
                Abrir Pasta Requerimentos
              </a>
            )}
            {isSafeDriveUrl(selectedEstabelecimento.drive_analises_folder_url) && (
              <a
                href={selectedEstabelecimento.drive_analises_folder_url!}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded text-emerald-700 hover:bg-emerald-100"
              >
                Abrir Pasta Análises
              </a>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-end pt-4">
        <button type="submit" disabled={submitting} className="px-8 py-3 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400">
          {submitting ? 'Enviando...' : 'Enviar Requisição'}
        </button>
      </div>
      {feedback && (
        <div
          role="alert"
          className={`mt-4 rounded-md border p-4 text-sm space-y-3 ${
            feedback.type === 'success'
              ? 'border-green-200 bg-green-50 text-green-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <p>{feedback.text}</p>
          {feedback.type === 'success' && lastSavedLinks && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                href={`/historico/${lastSavedLinks.reqId}`}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800"
              >
                Abrir Requisição Nº {lastSavedLinks.numero}
              </Link>
              {isSafeDriveUrl(lastSavedLinks.pdfUrl) && (
                <a
                  href={lastSavedLinks.pdfUrl!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded hover:bg-blue-700"
                >
                  Abrir PDF Salvo (Drive)
                </a>
              )}
              {isSafeDriveUrl(lastSavedLinks.reqFolderUrl) && (
                <a
                  href={lastSavedLinks.reqFolderUrl!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 text-xs font-semibold bg-white text-blue-700 border border-blue-300 rounded hover:bg-blue-50"
                >
                  Pasta Requerimentos
                </a>
              )}
              {isSafeDriveUrl(lastSavedLinks.analiseFolderUrl) && (
                <a
                  href={lastSavedLinks.analiseFolderUrl!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 text-xs font-semibold bg-white text-emerald-700 border border-emerald-300 rounded hover:bg-emerald-50"
                >
                  Pasta Análises
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </form>
  );
}