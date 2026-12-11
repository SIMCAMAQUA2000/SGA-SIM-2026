// app/(app)/historico/[id]/DetalhesRequisicao.tsx

'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  formatFirestoreDate,
  getFriendlyFirestoreErrorMessage,
  getNextSequenceNumber,
  handleFirestoreError,
  OperationType,
  sanitizeText,
} from '@/lib/firebase';
import {
  DEFAULT_DRIVE_ROOT_FOLDER_ID,
  DriveApiError,
  ensureEstablishmentDriveStructure,
  ensureRequisicaoDriveFolders,
  extractDriveFolderId,
  fetchLegacyStorageFileBlob,
  isSafeDriveUrl,
  isSupabaseStorageUrl,
  listDriveFilesInFolder,
  resolveDriveFileUrl,
  uploadBlobToDriveFolder,
  type DriveFileItem,
} from '@/lib/googleDrive';
import {
  downloadLaudoFileFromFirestore,
  formatFileSizeLabel,
  MAX_LAUDO_DRIVE_BYTES,
} from '@/lib/laudoStorage';
import { generateRequisicaoPdf, generateRequisicaoPdfBlob } from '@/lib/pdfGenerator';
import { useAuth } from '@/components/FirebaseProvider';
import GoogleDriveButton from '@/components/GoogleDriveButton';

const brasaoCamaquaUrl = '/images/brasao_camaqua_final.png';
const brasaoSimUrl = '/images/brasao-sim.png';

const TODOS_PARAMETROS_PRODUTO: { [key: string]: { nome: string; grupo: 'micro' | 'fisico' } } = {
  analise_salmonella_sp_25g: { nome: 'SALMONELLA SP/25g', grupo: 'micro' },
  analise_clostridium_perfringens: { nome: 'CLOSTRIDIUM PERFINGENS/g', grupo: 'micro' },
  analise_estafilococos_coagulase: { nome: 'ESTAFILOCOCOS COAGULASE POSITIVA/g', grupo: 'micro' },
  analise_escherichia_coli: { nome: 'ESCHERICHIA COLI/g', grupo: 'micro' },
  analise_aerobios_mesofilos: { nome: 'AERÓBIOS MESÓFILOS', grupo: 'micro' },
  analise_bolores_e_leveduras: { nome: 'BOLORES E LEVEDURAS', grupo: 'micro' },
  analise_enterobacteriaceae: { nome: 'ENTEROBACTERIACEAE', grupo: 'micro' },
  analise_listeria_monocytogenes: { nome: 'LISTERIA MONOCYTOGENES', grupo: 'micro' },
  analise_salmonella_spp: { nome: 'SALMONELLA SPP.', grupo: 'micro' },
  analise_teor_de_calcio: { nome: 'TEOR DE CÁLCIO (BASE SECA)', grupo: 'fisico' },
  analise_gordura: { nome: 'GORDURA', grupo: 'fisico' },
  analise_umidade: { nome: 'UMIDADE', grupo: 'fisico' },
  analise_nitratos: { nome: 'NITRATOS', grupo: 'fisico' },
  analise_nitritos: { nome: 'NITRITOS', grupo: 'fisico' },
  analise_relacao_umidade_proteina: { nome: 'RELAÇÃO UMIDADE/PROTEÍNA', grupo: 'fisico' },
  analise_acidez: { nome: 'ACIDEZ', grupo: 'fisico' },
  analise_acido_sorbico: { nome: 'ÁCIDO SÓRBICO E/OU SORBATOS', grupo: 'fisico' },
  analise_cloretos: { nome: 'CLORETOS (TEOR de SAL)', grupo: 'fisico' },
  analise_proteinas: { nome: 'PROTEÍNAS', grupo: 'fisico' },
  analise_reacao_amido: { nome: 'REAÇÃO DE AMIDO (QUALITATIVO)', grupo: 'fisico' },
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

function AnaliseItemImpressao({ label, checked }: { label: string; checked: boolean }) {
  if (!checked) return null;
  return <p className="text-sm">(X) {label}</p>;
}

function AnaliseItemTela({ label, checked }: { label: string; checked: boolean }) {
  if (!checked) return null;
  return <p className="text-sm text-gray-800">(X) {label}</p>;
}

function SectionTitle({ title }: { title: string }) {
  return (
    <tr className="bg-gray-100 print:bg-gray-100">
      <th colSpan={4} className="p-1 text-left font-bold border-b border-gray-400">
        {title}
      </th>
    </tr>
  );
}

function InfoCampoTela({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="py-2">
      <p className="text-sm font-medium text-gray-500">{label}</p>
      <p className="text-lg text-gray-800">{value || 'Não informado'}</p>
    </div>
  );
}

function formatPrintInLoco(value: string | null | undefined, placeholder: string): string {
  const trimmed = value ? String(value).trim() : '';
  if (!trimmed || trimmed.toLowerCase() === 'não informado') {
    return placeholder;
  }
  return trimmed;
}

interface RequisicaoDetalhes {
  id: string;
  numero: number;
  tipo_analise: string;
  estabelecimento_id: string;
  estabelecimento_nome: string;
  estabelecimento_numero_sim?: string | null;
  estabelecimento_cnpj_cpf?: string | null;
  estabelecimento_endereco?: string | null;
  produto_id?: string | null;
  produto_nome?: string | null;
  status: string;
  laudo_url?: string | null;
  laudo_nome?: string | null;
  has_laudo_arquivo?: boolean;
  data_coleta?: string | null;
  hora_coleta?: string | null;
  mes_referencia?: string | null;
  numero_lacre?: string | null;
  observacoes?: string | null;
  data_producao_lote?: string | null;
  tipo_produto_temperatura?: string | null;
  email_envio_laudo?: string | null;
  data_validade?: string | null;
  temp_produto?: string | null;
  temp_ambiente?: string | null;
  drive_req_folder_id?: string | null;
  drive_req_folder_url?: string | null;
  drive_req_pdf_id?: string | null;
  drive_req_pdf_url?: string | null;
  drive_req_pdf_nome?: string | null;
  drive_analise_folder_id?: string | null;
  drive_analise_folder_url?: string | null;
  drive_laudo_file_id?: string | null;
  parametros?: { [key: string]: boolean };
  ownerId: string;
}

export default function DetalhesRequisicao() {
  const params = useParams();
  const id = params.id as string;
  const router = useRouter();
  const {
    user,
    isAuthReady,
    isAdmin,
    canGlobalRead,
    permissions,
    driveAccessToken,
    isDriveConnected,
    connectGoogleDrive,
    clearDriveToken,
  } = useAuth();
  const canEditLaudo = isAdmin || permissions.editar_laudos_status;
  const canManageRnc = isAdmin || permissions.gerenciar_rnc;
  const canSyncDrive =
    isAdmin || permissions.criar_requisicoes || permissions.editar_laudos_status || permissions.gerenciar_cadastros;

  const [requisicao, setRequisicao] = useState<RequisicaoDetalhes | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [novoStatus, setNovoStatus] = useState('');
  const [laudoUrlInput, setLaudoUrlInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState('');
  const [rncId, setRncId] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveFeedback, setDriveFeedback] = useState('');
  const [driveReqFiles, setDriveReqFiles] = useState<DriveFileItem[]>([]);
  const [driveAnaliseFiles, setDriveAnaliseFiles] = useState<DriveFileItem[]>([]);
  const [loadingDriveFiles, setLoadingDriveFiles] = useState(false);
  const [driveConfirm, setDriveConfirm] = useState<{
    title: string;
    description: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const handlePrint = async () => {
    if (!requisicao || printing) return;
    setPrinting(true);
    setMessage('');
    try {
      const pSet =
        requisicao.tipo_analise === 'AGUA' ? TODOS_PARAMETROS_AGUA : TODOS_PARAMETROS_PRODUTO;
      const keys = Object.keys(pSet);
      const microList = keys
        .filter((k) => pSet[k].grupo === 'micro' && Boolean(requisicao.parametros?.[k]))
        .map((k) => pSet[k].nome);
      const fisicoList = keys
        .filter((k) => pSet[k].grupo === 'fisico' && Boolean(requisicao.parametros?.[k]))
        .map((k) => pSet[k].nome);

      await generateRequisicaoPdf({
        numero: requisicao.numero ?? requisicao.id,
        tipo_analise: requisicao.tipo_analise,
        estabelecimento_nome: requisicao.estabelecimento_nome,
        estabelecimento_numero_sim: requisicao.estabelecimento_numero_sim,
        estabelecimento_cnpj_cpf: requisicao.estabelecimento_cnpj_cpf,
        estabelecimento_endereco: requisicao.estabelecimento_endereco,
        produto_nome: requisicao.produto_nome,
        data_producao_lote: requisicao.data_producao_lote,
        data_validade_formatada: formatFirestoreDate(requisicao.data_validade),
        data_coleta_formatada: formatFirestoreDate(requisicao.data_coleta),
        hora_coleta: requisicao.hora_coleta,
        temp_produto: requisicao.temp_produto,
        temp_ambiente: requisicao.temp_ambiente,
        mes_referencia: requisicao.mes_referencia,
        numero_lacre: requisicao.numero_lacre,
        observacoes: requisicao.observacoes,
        medicoesMicro: microList,
        medicoesFisico: fisicoList,
      });
      setMessage('PDF gerado e baixado com sucesso!');
    } catch (err) {
      setMessage(`Erro ao gerar PDF: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPrinting(false);
    }
  };

  useEffect(() => {
    async function fetchDetalhes() {
      if (!isAuthReady || !user || !id) return;

      try {
        const snap = await getDoc(doc(db, 'requisicoes', id));
        if (!snap.exists()) {
          setError('Requisição não encontrada.');
          setLoading(false);
          return;
        }

        const data = { id: snap.id, ...(snap.data() as Omit<RequisicaoDetalhes, 'id'>) };
        setRequisicao(data);
        setNovoStatus(data.status || 'Pendente');
        setLaudoUrlInput(data.laudo_url || '');
        document.title = `Req Nº ${data.numero ?? data.id} - ${data.estabelecimento_nome || 'Detalhes'}`;

        const rncQuery = canGlobalRead
          ? query(collection(db, 'rnc'), where('requisicao_id', '==', id))
          : query(collection(db, 'rnc'), where('ownerId', '==', user.uid));

        const rncSnap = await getDocs(rncQuery);
        const matchingRnc = rncSnap.docs.find((d) => d.data().requisicao_id === id);
        setRncId(matchingRnc ? matchingRnc.id : null);
      } catch (err: unknown) {
        try {
          handleFirestoreError(err, OperationType.GET, `requisicoes/${id}`);
        } catch (wrapped) {
          setError(wrapped instanceof Error ? wrapped.message : String(wrapped));
        }
      } finally {
        setLoading(false);
      }
    }

    fetchDetalhes();

    return () => {
      document.title = 'SGA-SIM Camaquã';
    };
  }, [isAuthReady, user, id, canGlobalRead]);

  const handleDownloadLaudo = async () => {
    if (!requisicao?.has_laudo_arquivo || !user) return;
    try {
      const ok = await downloadLaudoFileFromFirestore({
        requisicaoId: requisicao.id,
        canGlobalRead,
        currentUid: user.uid,
        fallbackNumero: requisicao.numero,
      });
      if (!ok) {
        setMessage('Arquivo do laudo não encontrado no banco.');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `laudos/${requisicao.id}`);
    }
  };

  const handleSaveLaudo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requisicao || !user) return;

    setUploading(true);
    setMessage('');

    try {
      const hasArquivo = Boolean(requisicao.has_laudo_arquivo);
      let laudoNome = requisicao.laudo_nome || null;
      let finalUrl = sanitizeText(laudoUrlInput, 2000);
      let driveLaudoFileId = requisicao.drive_laudo_file_id || null;
      let folderPatch: {
        drive_req_folder_id?: string;
        drive_req_folder_url?: string;
        drive_analise_folder_id?: string;
        drive_analise_folder_url?: string;
      } = {};

      if (selectedFile) {
        if (selectedFile.size > MAX_LAUDO_DRIVE_BYTES) {
          setMessage(
            `Arquivo muito grande (${formatFileSizeLabel(
              selectedFile.size
            )}). O limite máximo é 25 MB para envio ao Google Drive.`
          );
          setUploading(false);
          return;
        }

        const driveRes = await ensureDriveFoldersForThisReq();
        if (!driveRes) {
          setMessage('Conecte sua conta Google Drive para salvar o laudo na pasta Análises.');
          setUploading(false);
          return;
        }

        const uploaded = await uploadBlobToDriveFolder(
          driveRes.token,
          driveRes.reqFolders.drive_analise_folder_id,
          selectedFile.name,
          selectedFile,
          selectedFile.type
        );
        const driveFileUrl = resolveDriveFileUrl(uploaded);
        laudoNome = sanitizeText(uploaded.name, 255);
        finalUrl = sanitizeText(driveFileUrl, 2000);
        driveLaudoFileId = uploaded.id;
        folderPatch = driveRes.reqFolders;
        setLaudoUrlInput(driveFileUrl);
      } else if (finalUrl && isSupabaseStorageUrl(finalUrl)) {
        setMessage(
          'Links do Storage do Supabase não devem permanecer como destino final. Use o botão "Transferir Laudo do Supabase para o Drive" ou anexe um arquivo para salvá-lo no Google Drive.'
        );
        setUploading(false);
        return;
      }

      const isTerminalLocked =
        !isAdmin &&
        (requisicao.status === 'Conforme' || requisicao.status === 'Não Conforme');

      const finalStatus = isTerminalLocked ? requisicao.status : novoStatus;

      await updateDoc(doc(db, 'requisicoes', requisicao.id), {
        status: finalStatus,
        laudo_url: finalUrl,
        laudo_nome: laudoNome,
        has_laudo_arquivo: hasArquivo,
        drive_laudo_file_id: driveLaudoFileId,
        ...folderPatch,
        updated_at: serverTimestamp(),
      });

      setRequisicao({
        ...requisicao,
        status: finalStatus,
        laudo_url: finalUrl,
        laudo_nome: laudoNome,
        has_laudo_arquivo: hasArquivo,
        drive_laudo_file_id: driveLaudoFileId,
        ...folderPatch,
      });
      setMessage('Laudo salvo na pasta Análises do Google Drive com sucesso!');
      setSelectedFile(null);
    } catch (err: unknown) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        clearDriveToken();
      }
      if (err instanceof DriveApiError) {
        setMessage(`Erro no Google Drive: ${err.message}`);
      } else {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `requisicoes/${requisicao.id}`);
        } catch (wrapped) {
          setMessage(`Erro ao salvar: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
        }
      }
    } finally {
      setUploading(false);
    }
  };

  const handleGerarRNC = async () => {
    if (!requisicao || !user) return;

    try {
      const numero = await getNextSequenceNumber(user.uid, 'rnc');
      const newRncRef = await addDoc(collection(db, 'rnc'), {
        requisicao_id: requisicao.id,
        numero,
        descricao_nao_conformidade: '',
        acoes_corretivas: '',
        ownerId: user.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      router.push(`/rnc/${newRncRef.id}`);
    } catch (err: unknown) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'rnc');
      } catch (wrapped) {
        setMessage(`Erro ao gerar RNC: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
      }
    }
  };

  const ensureDriveFoldersForThisReq = async () => {
    if (!requisicao) return null;
    const token = driveAccessToken || (await connectGoogleDrive());

    let rootFolderId = DEFAULT_DRIVE_ROOT_FOLDER_ID;
    try {
      const cfgSnap = await getDoc(doc(db, 'configuracoes', 'drive'));
      const cfgId = cfgSnap.exists() ? (cfgSnap.data()?.root_folder_id as string | undefined) : undefined;
      if (cfgId && extractDriveFolderId(cfgId)) {
        rootFolderId = cfgId;
      }
    } catch {
      // fallback to default root folder
    }

    const estSnap = await getDoc(doc(db, 'estabelecimentos', requisicao.estabelecimento_id)).catch(() => null);
    const estData = estSnap?.exists() ? estSnap.data() : null;

    const estFolders = await ensureEstablishmentDriveStructure(
      token,
      {
        id: requisicao.estabelecimento_id,
        nome: requisicao.estabelecimento_nome,
        numero_sim: requisicao.estabelecimento_numero_sim,
        drive_folder_id: (estData?.drive_folder_id as string | null) || null,
        drive_folder_url: (estData?.drive_folder_url as string | null) || null,
      },
      rootFolderId
    );

    if (
      estSnap?.exists() &&
      (estData?.drive_folder_id !== estFolders.drive_folder_id ||
        estData?.drive_req_folder_id !== estFolders.drive_req_folder_id ||
        estData?.drive_analises_folder_id !== estFolders.drive_analises_folder_id)
    ) {
      await updateDoc(doc(db, 'estabelecimentos', requisicao.estabelecimento_id), {
        drive_folder_id: estFolders.drive_folder_id,
        drive_folder_url: estFolders.drive_folder_url,
        drive_req_folder_id: estFolders.drive_req_folder_id,
        drive_req_folder_url: estFolders.drive_req_folder_url,
        drive_analises_folder_id: estFolders.drive_analises_folder_id,
        drive_analises_folder_url: estFolders.drive_analises_folder_url,
        updated_at: serverTimestamp(),
      }).catch(() => {});
    }

    const reqFolders = await ensureRequisicaoDriveFolders(token, estFolders, {
      numero: requisicao.numero ?? requisicao.id,
      tipo_analise: requisicao.tipo_analise,
      produto_nome: requisicao.produto_nome,
    });

    await updateDoc(doc(db, 'requisicoes', requisicao.id), {
      drive_req_folder_id: reqFolders.drive_req_folder_id,
      drive_req_folder_url: reqFolders.drive_req_folder_url,
      drive_analise_folder_id: reqFolders.drive_analise_folder_id,
      drive_analise_folder_url: reqFolders.drive_analise_folder_url,
      updated_at: serverTimestamp(),
    });

    setRequisicao((prev) => (prev ? { ...prev, ...reqFolders } : prev));
    return { token, reqFolders };
  };

  const handleLoadDriveFolderFiles = async () => {
    if (!requisicao) return;
    setLoadingDriveFiles(true);
    setDriveFeedback('');
    try {
      const token = driveAccessToken || (await connectGoogleDrive());
      const reqId = requisicao.drive_req_folder_id;
      const analiseId = requisicao.drive_analise_folder_id;

      const [reqList, analiseList] = await Promise.all([
        reqId ? listDriveFilesInFolder(token, reqId) : Promise.resolve([]),
        analiseId ? listDriveFilesInFolder(token, analiseId) : Promise.resolve([]),
      ]);
      setDriveReqFiles(reqList);
      setDriveAnaliseFiles(analiseList);
    } catch (err: unknown) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        clearDriveToken();
      }
      setDriveFeedback(
        `Erro ao listar arquivos no Drive: ${
          err instanceof DriveApiError ? err.message : getFriendlyFirestoreErrorMessage(err)
        }`
      );
    } finally {
      setLoadingDriveFiles(false);
    }
  };

  const handleMigrateSupabaseLaudoToDrive = async () => {
    if (!requisicao || !isSupabaseStorageUrl(requisicao.laudo_url)) return;
    setDriveBusy(true);
    setMessage('');
    setDriveFeedback('');
    try {
      const { blob, filename, contentType } = await fetchLegacyStorageFileBlob(
        requisicao.laudo_url!,
        `laudo_req_${requisicao.numero ?? requisicao.id}`
      );
      const res = await ensureDriveFoldersForThisReq();
      if (!res) return;

      const uploaded = await uploadBlobToDriveFolder(
        res.token,
        res.reqFolders.drive_analise_folder_id,
        filename,
        blob,
        contentType
      );
      const driveFileUrl = resolveDriveFileUrl(uploaded);
      const laudoNome = sanitizeText(uploaded.name, 255);

      await updateDoc(doc(db, 'requisicoes', requisicao.id), {
        laudo_url: driveFileUrl,
        laudo_nome: laudoNome,
        drive_laudo_file_id: uploaded.id,
        drive_req_folder_id: res.reqFolders.drive_req_folder_id,
        drive_req_folder_url: res.reqFolders.drive_req_folder_url,
        drive_analise_folder_id: res.reqFolders.drive_analise_folder_id,
        drive_analise_folder_url: res.reqFolders.drive_analise_folder_url,
        updated_at: serverTimestamp(),
      });

      setLaudoUrlInput(driveFileUrl);
      setRequisicao((prev) =>
        prev
          ? {
              ...prev,
              laudo_url: driveFileUrl,
              laudo_nome: laudoNome,
              drive_laudo_file_id: uploaded.id,
              ...res.reqFolders,
            }
          : prev
      );
      setMessage('Laudo transferido do Supabase Storage para a pasta Análises do Google Drive!');
      setDriveFeedback(`Arquivo "${uploaded.name}" salvo na pasta Análises e link atualizado para o Google Drive.`);
    } catch (err: unknown) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        clearDriveToken();
      }
      const msg =
        err instanceof DriveApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : getFriendlyFirestoreErrorMessage(err);
      setMessage(`Erro na transferência: ${msg}`);
      setDriveFeedback(`Erro na transferência: ${msg}`);
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSyncDriveFolders = async () => {
    setDriveBusy(true);
    setDriveFeedback('');
    try {
      await ensureDriveFoldersForThisReq();
      setDriveFeedback('Pastas de Requerimentos e Análises criadas/sincronizadas no Google Drive!');
    } catch (err: unknown) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        clearDriveToken();
      }
      setDriveFeedback(
        `Erro ao sincronizar Drive: ${
          err instanceof DriveApiError ? err.message : getFriendlyFirestoreErrorMessage(err)
        }`
      );
    } finally {
      setDriveBusy(false);
    }
  };

  const handleUploadReqPdfToDrive = async () => {
    if (!requisicao) return;
    setDriveBusy(true);
    setDriveFeedback('');
    try {
      const res = await ensureDriveFoldersForThisReq();
      if (!res) return;

      const pSetLocal =
        requisicao.tipo_analise === 'AGUA' ? TODOS_PARAMETROS_AGUA : TODOS_PARAMETROS_PRODUTO;
      const keys = Object.keys(pSetLocal);
      const microList = keys
        .filter((k) => pSetLocal[k].grupo === 'micro' && Boolean(requisicao.parametros?.[k]))
        .map((k) => pSetLocal[k].nome);
      const fisicoList = keys
        .filter((k) => pSetLocal[k].grupo === 'fisico' && Boolean(requisicao.parametros?.[k]))
        .map((k) => pSetLocal[k].nome);

      const { blob, filename } = await generateRequisicaoPdfBlob({
        numero: requisicao.numero ?? requisicao.id,
        tipo_analise: requisicao.tipo_analise,
        estabelecimento_nome: requisicao.estabelecimento_nome,
        estabelecimento_numero_sim: requisicao.estabelecimento_numero_sim,
        estabelecimento_cnpj_cpf: requisicao.estabelecimento_cnpj_cpf,
        estabelecimento_endereco: requisicao.estabelecimento_endereco,
        produto_nome: requisicao.produto_nome,
        data_producao_lote: requisicao.data_producao_lote,
        data_validade_formatada: formatFirestoreDate(requisicao.data_validade),
        data_coleta_formatada: formatFirestoreDate(requisicao.data_coleta),
        hora_coleta: requisicao.hora_coleta,
        temp_produto: requisicao.temp_produto,
        temp_ambiente: requisicao.temp_ambiente,
        mes_referencia: requisicao.mes_referencia,
        numero_lacre: requisicao.numero_lacre,
        observacoes: requisicao.observacoes,
        medicoesMicro: microList,
        medicoesFisico: fisicoList,
      });

      const existing = await listDriveFilesInFolder(res.token, res.reqFolders.drive_req_folder_id);
      const duplicate = existing.find((f) => f.name === filename);

      const runUpload = async () => {
        setDriveBusy(true);
        try {
          const uploadedPdf = await uploadBlobToDriveFolder(
            res.token,
            res.reqFolders.drive_req_folder_id,
            filename,
            blob,
            'application/pdf'
          );
          const pdfDriveUrl = resolveDriveFileUrl(uploadedPdf);
          const pdfNome = sanitizeText(uploadedPdf.name || filename, 255);

          await updateDoc(doc(db, 'requisicoes', requisicao.id), {
            drive_req_folder_id: res.reqFolders.drive_req_folder_id,
            drive_req_folder_url: res.reqFolders.drive_req_folder_url,
            drive_req_pdf_id: uploadedPdf.id,
            drive_req_pdf_url: pdfDriveUrl,
            drive_req_pdf_nome: pdfNome,
            drive_analise_folder_id: res.reqFolders.drive_analise_folder_id,
            drive_analise_folder_url: res.reqFolders.drive_analise_folder_url,
            updated_at: serverTimestamp(),
          });

          setRequisicao((prev) =>
            prev
              ? {
                  ...prev,
                  ...res.reqFolders,
                  drive_req_pdf_id: uploadedPdf.id,
                  drive_req_pdf_url: pdfDriveUrl,
                  drive_req_pdf_nome: pdfNome,
                }
              : prev
          );
          setDriveFeedback(`PDF "${filename}" salvo na pasta Requerimentos e vinculado à requisição!`);
        } catch (err: unknown) {
          if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') clearDriveToken();
          setDriveFeedback(
            `Erro ao enviar PDF: ${
              err instanceof DriveApiError ? err.message : getFriendlyFirestoreErrorMessage(err)
            }`
          );
        } finally {
          setDriveBusy(false);
        }
      };

      if (duplicate) {
        setDriveBusy(false);
        setDriveConfirm({
          title: 'PDF já existe na pasta do Drive',
          description: `O arquivo "${filename}" já está presente na pasta Requerimentos desta requisição. Deseja enviar uma nova cópia?`,
          onConfirm: runUpload,
        });
        return;
      }

      await runUpload();
    } catch (err: unknown) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        clearDriveToken();
      }
      setDriveFeedback(
        `Erro ao enviar PDF: ${
          err instanceof DriveApiError ? err.message : getFriendlyFirestoreErrorMessage(err)
        }`
      );
      setDriveBusy(false);
    }
  };

  const handleUploadLaudoToDrive = async (fileToUpload: File) => {
    if (!requisicao) return;
    if (fileToUpload.size > MAX_LAUDO_DRIVE_BYTES) {
      setDriveFeedback(
        `Arquivo muito grande (${formatFileSizeLabel(
          fileToUpload.size
        )}). O limite máximo para envio ao Google Drive é 25 MB.`
      );
      return;
    }
    setDriveBusy(true);
    setDriveFeedback('');
    try {
      const res = await ensureDriveFoldersForThisReq();
      if (!res) return;

      const existing = await listDriveFilesInFolder(res.token, res.reqFolders.drive_analise_folder_id);
      const duplicate = existing.find((f) => f.name === fileToUpload.name);

      const runUpload = async () => {
        setDriveBusy(true);
        try {
          const uploaded = await uploadBlobToDriveFolder(
            res.token,
            res.reqFolders.drive_analise_folder_id,
            fileToUpload.name,
            fileToUpload,
            fileToUpload.type
          );
          const driveFileUrl = resolveDriveFileUrl(uploaded);
          const laudoNome = sanitizeText(uploaded.name, 255);

          await updateDoc(doc(db, 'requisicoes', requisicao.id), {
            laudo_url: driveFileUrl,
            laudo_nome: laudoNome,
            drive_laudo_file_id: uploaded.id,
            drive_req_folder_id: res.reqFolders.drive_req_folder_id,
            drive_req_folder_url: res.reqFolders.drive_req_folder_url,
            drive_analise_folder_id: res.reqFolders.drive_analise_folder_id,
            drive_analise_folder_url: res.reqFolders.drive_analise_folder_url,
            updated_at: serverTimestamp(),
          });

          setLaudoUrlInput(driveFileUrl);
          setRequisicao((prev) =>
            prev
              ? {
                  ...prev,
                  laudo_url: driveFileUrl,
                  laudo_nome: laudoNome,
                  drive_laudo_file_id: uploaded.id,
                  ...res.reqFolders,
                }
              : prev
          );
          setDriveFeedback(
            `Arquivo "${uploaded.name}" salvo na pasta Análises e link do Google Drive atualizado na requisição!`
          );
        } catch (err: unknown) {
          if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') clearDriveToken();
          setDriveFeedback(
            `Erro ao enviar laudo: ${
              err instanceof DriveApiError ? err.message : getFriendlyFirestoreErrorMessage(err)
            }`
          );
        } finally {
          setDriveBusy(false);
        }
      };

      if (duplicate) {
        setDriveBusy(false);
        setDriveConfirm({
          title: 'Arquivo já existe na pasta Análises',
          description: `O arquivo "${fileToUpload.name}" já existe na pasta Análises desta requisição no Drive. Deseja enviar uma nova cópia?`,
          onConfirm: runUpload,
        });
        return;
      }

      await runUpload();
    } catch (err: unknown) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        clearDriveToken();
      }
      setDriveFeedback(
        `Erro ao enviar laudo para o Drive: ${
          err instanceof DriveApiError ? err.message : getFriendlyFirestoreErrorMessage(err)
        }`
      );
      setDriveBusy(false);
    }
  };

  if (loading) {
    return <div className="w-full max-w-4xl p-8 text-center">Carregando detalhes...</div>;
  }

  if (error || !requisicao) {
    return (
      <div className="w-full max-w-4xl p-8">
        <div className="text-center p-8 bg-white shadow-md rounded-lg">
          <h1 className="text-2xl font-bold text-red-600">Requisição não encontrada</h1>
          <p className="mt-2 text-gray-600">Ocorreu um erro: {error}</p>
          <Link href="/historico" className="text-blue-600 hover:underline mt-6 inline-block">
            &larr; Voltar para o Histórico
          </Link>
        </div>
      </div>
    );
  }

  const tituloOficial =
    requisicao.tipo_analise === 'AGUA'
      ? 'REQUISIÇÃO PARA ANÁLISE OFICIAL DE ÁGUA'
      : 'REQUISIÇÃO PARA ANÁLISE OFICIAL DE PRODUTOS';

  const paramSet =
    requisicao.tipo_analise === 'AGUA' ? TODOS_PARAMETROS_AGUA : TODOS_PARAMETROS_PRODUTO;

  const chavesParametros = Object.keys(paramSet);

  const medicoesMicro = chavesParametros
    .filter((key) => paramSet[key].grupo === 'micro' && Boolean(requisicao.parametros?.[key]))
    .map((key) => ({ ...paramSet[key], key }));

  const medicoesFisico = chavesParametros
    .filter((key) => paramSet[key].grupo === 'fisico' && Boolean(requisicao.parametros?.[key]))
    .map((key) => ({ ...paramSet[key], key }));

  const hasMicroAnalyses = medicoesMicro.length > 0;
  const hasFisicoAnalyses = medicoesFisico.length > 0;

  const canChangeStatus =
    isAdmin || requisicao.status === 'Pendente';

  return (
    <>
      <div className="w-full max-w-4xl p-8 bg-white shadow-md rounded-lg print:hidden">
        <div className="flex justify-between items-center border-b pb-4 mb-6">
          <h1 className="text-3xl font-bold text-gray-800">
            Detalhes da Requisição Nº {requisicao.numero ?? requisicao.id}
          </h1>
          <div className="flex items-center space-x-4">
            <button
              type="button"
              onClick={handlePrint}
              disabled={printing}
              className="px-4 py-2 text-sm font-bold text-white bg-green-600 rounded-md hover:bg-green-700 disabled:bg-gray-400"
            >
              {printing ? 'Gerando PDF...' : 'Imprimir / Baixar PDF'}
            </button>
            <Link href="/historico" className="text-blue-600 hover:underline">
              &larr; Voltar para o Histórico
            </Link>
          </div>
        </div>

        <div className="border rounded-lg overflow-hidden bg-gray-50 mb-8">
          <h3 className="text-xl font-semibold text-gray-700 bg-gray-200 p-4">
            Gerenciar Laudo e Resultado
          </h3>
          <div className="p-6 space-y-6">
            {isSupabaseStorageUrl(requisicao.laudo_url) && (
              <div className="p-4 rounded-lg border border-amber-300 bg-amber-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="text-xs text-amber-950 space-y-1">
                  <p className="font-semibold">
                    Link legado do Supabase Storage detectado neste laudo
                  </p>
                  <p>
                    Este link aponta para o antigo Storage do Supabase. Transfira o arquivo para a pasta{' '}
                    <strong>Análises</strong> do Google Drive para substituí-lo por um link do Drive.
                  </p>
                </div>
                {canEditLaudo && (
                  <button
                    type="button"
                    onClick={handleMigrateSupabaseLaudoToDrive}
                    disabled={driveBusy}
                    className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 rounded-md hover:bg-amber-700 disabled:bg-slate-400 whitespace-nowrap"
                  >
                    {driveBusy ? 'Transferindo...' : 'Transferir do Supabase para o Drive'}
                  </button>
                )}
              </div>
            )}

            {canEditLaudo ? (
              <form onSubmit={handleSaveLaudo} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Status da Análise</label>
                    <select
                      id="status"
                      value={novoStatus}
                      disabled={!canChangeStatus}
                      onChange={(e) => setNovoStatus(e.target.value)}
                      className="w-full mt-1 p-2 bg-white border border-gray-300 rounded-md text-gray-800 disabled:bg-gray-100"
                    >
                      <option value="Pendente">Pendente</option>
                      <option value="Conforme">Conforme</option>
                      <option value="Não Conforme">Não Conforme</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700">
                      Anexar/Substituir Laudo na Pasta Análises (PDF, JPG, PNG — até 25 MB no Drive)
                    </label>
                    <input
                      type="file"
                      onChange={(e) => setSelectedFile(e.target.files ? e.target.files[0] : null)}
                      accept=".pdf,.jpg,.jpeg,.png"
                      className="w-full mt-1 text-sm text-gray-700 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border file:border-gray-300 file:bg-white file:text-gray-700 hover:file:bg-gray-100"
                    />
                    {selectedFile && (
                      <p className="text-xs text-emerald-700 mt-1">
                        Selecionado: {selectedFile.name} ({formatFileSizeLabel(selectedFile.size)}) — será salvo na pasta Análises do Google Drive.
                      </p>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700">Link do Laudo no Google Drive</label>
                  <input
                    type="url"
                    maxLength={2000}
                    placeholder="https://drive.google.com/file/d/..."
                    value={laudoUrlInput}
                    onChange={(e) => setLaudoUrlInput(e.target.value)}
                    className="w-full mt-1 p-2 bg-white border border-gray-300 rounded-md text-gray-800"
                  />
                </div>
                <div className="flex flex-wrap justify-between items-center gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    {requisicao.has_laudo_arquivo && !isSafeDriveUrl(requisicao.laudo_url) && (
                      <button
                        type="button"
                        onClick={handleDownloadLaudo}
                        className="text-sm text-blue-600 hover:underline"
                      >
                        Baixar {requisicao.laudo_nome || 'laudo anexado (legado)'}
                      </button>
                    )}
                    {isSafeDriveUrl(requisicao.laudo_url) ? (
                      <a
                        href={requisicao.laudo_url!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-md hover:bg-emerald-700"
                      >
                        Abrir Laudo no Google Drive {requisicao.laudo_nome ? `(${requisicao.laudo_nome})` : ''}
                      </a>
                    ) : requisicao.laudo_url ? (
                      <a
                        href={requisicao.laudo_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-amber-700 hover:underline break-all"
                      >
                        Abrir link legado
                      </a>
                    ) : null}
                    {!requisicao.has_laudo_arquivo && !requisicao.laudo_url && (
                      <span className="text-sm text-gray-500">Nenhum laudo anexado.</span>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={uploading}
                    className="px-4 py-2 text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400"
                  >
                    {uploading ? 'Salvando no Drive...' : 'Salvar Laudo'}
                  </button>
                </div>
                {message && <p className="text-center text-sm text-gray-700">{message}</p>}
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <span className="font-medium text-gray-700">Status atual: {requisicao.status}</span>
                  {requisicao.has_laudo_arquivo && !isSafeDriveUrl(requisicao.laudo_url) && (
                    <button
                      type="button"
                      onClick={handleDownloadLaudo}
                      className="text-blue-600 hover:underline"
                    >
                      Baixar {requisicao.laudo_nome || 'laudo anexado'}
                    </button>
                  )}
                  {isSafeDriveUrl(requisicao.laudo_url) ? (
                    <a
                      href={requisicao.laudo_url!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-md hover:bg-emerald-700"
                    >
                      Abrir Laudo no Google Drive
                    </a>
                  ) : requisicao.laudo_url ? (
                    <a
                      href={requisicao.laudo_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline break-all"
                    >
                      Abrir link do laudo
                    </a>
                  ) : null}
                </div>
                <span className="text-xs text-gray-500">Visualização somente leitura</span>
              </div>
            )}

            {requisicao.status === 'Não Conforme' && (
              <div className="border-t border-gray-300 pt-6 mt-6">
                <h4 className="text-lg font-semibold text-red-700 mb-4">Controle de Não Conformidade</h4>
                {rncId ? (
                  <div className="flex items-center justify-between bg-red-50 p-4 rounded-md border border-red-200">
                    <p className="text-red-800 font-medium">Existe um RNC aberto para esta requisição.</p>
                    <Link href={`/rnc/${rncId}`} className="px-6 py-2 font-bold text-white bg-red-600 rounded-md hover:bg-red-700 transition-colors">
                      {canManageRnc ? 'Ver / Editar RNC' : 'Visualizar RNC'}
                    </Link>
                  </div>
                ) : (
                  <div className="flex items-center justify-between bg-yellow-50 p-4 rounded-md border border-yellow-200">
                    <p className="text-yellow-800 font-medium">Nenhum RNC foi gerado ainda para esta não conformidade.</p>
                    {canManageRnc && (
                      <button onClick={handleGerarRNC} className="px-6 py-2 font-bold text-white bg-red-600 rounded-md hover:bg-red-700 transition-colors">
                        Gerar RNC Agora
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Google Drive Folders for Requerimentos and Analises */}
        <div className="border rounded-lg overflow-hidden bg-slate-50 mb-8">
          <div className="bg-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-slate-800">
              Google Drive — Pastas e Arquivos Salvos (Requerimentos e Análises)
            </h3>
            {canSyncDrive && !isDriveConnected && (
              <GoogleDriveButton
                compact
                disabled={driveBusy}
                label={driveBusy ? 'Conectando...' : 'Conectar Google Drive'}
                onClick={() => connectGoogleDrive().catch((e) => setDriveFeedback(e instanceof Error ? e.message : String(e)))}
              />
            )}
          </div>
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              {isSafeDriveUrl(requisicao.drive_req_pdf_url) && (
                <a
                  href={requisicao.drive_req_pdf_url!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md hover:bg-blue-700"
                >
                  Abrir PDF do Requerimento (Drive)
                </a>
              )}
              {isSafeDriveUrl(requisicao.drive_req_folder_url) && (
                <a
                  href={requisicao.drive_req_folder_url!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded-md hover:bg-blue-100"
                >
                  Abrir Pasta Requerimentos (Drive)
                </a>
              )}
              {isSafeDriveUrl(requisicao.laudo_url) && (
                <a
                  href={requisicao.laudo_url!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-md hover:bg-emerald-700"
                >
                  Abrir Laudo Salvo (Drive)
                </a>
              )}
              {isSafeDriveUrl(requisicao.drive_analise_folder_url) && (
                <a
                  href={requisicao.drive_analise_folder_url!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md hover:bg-emerald-100"
                >
                  Abrir Pasta Análises (Drive)
                </a>
              )}
              {!isSafeDriveUrl(requisicao.drive_req_folder_url) &&
                !isSafeDriveUrl(requisicao.drive_analise_folder_url) && (
                  <span className="text-xs text-slate-500">
                    Pastas desta requisição ainda não vinculadas no Drive.
                  </span>
                )}
            </div>

            {canSyncDrive && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSyncDriveFolders}
                  disabled={driveBusy}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {driveBusy ? 'Processando...' : 'Criar / Sincronizar Pastas no Drive'}
                </button>
                <button
                  type="button"
                  onClick={handleUploadReqPdfToDrive}
                  disabled={driveBusy}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-slate-400"
                >
                  Salvar PDF em &ldquo;Requerimentos&rdquo;
                </button>
                <label className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-md hover:bg-emerald-700 cursor-pointer">
                  Salvar Laudo em &ldquo;Análises&rdquo;
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    disabled={driveBusy}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) handleUploadLaudoToDrive(f);
                    }}
                  />
                </label>
                {(requisicao.drive_req_folder_id || requisicao.drive_analise_folder_id) && (
                  <button
                    type="button"
                    onClick={handleLoadDriveFolderFiles}
                    disabled={loadingDriveFiles}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50"
                  >
                    {loadingDriveFiles ? 'Listando...' : 'Listar Arquivos nas Pastas'}
                  </button>
                )}
              </div>
            )}

            {(driveReqFiles.length > 0 || driveAnaliseFiles.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-blue-800 mb-2">
                    Arquivos em Requerimentos ({driveReqFiles.length})
                  </h4>
                  {driveReqFiles.length === 0 ? (
                    <p className="text-xs text-slate-500">Nenhum arquivo listado.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {driveReqFiles.map((f) => (
                        <li key={f.id}>
                          <a
                            href={resolveDriveFileUrl(f)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-700 hover:underline flex items-center gap-1.5"
                          >
                            <span>📄</span>
                            <span className="truncate">{f.name}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-800 mb-2">
                    Arquivos em Análises ({driveAnaliseFiles.length})
                  </h4>
                  {driveAnaliseFiles.length === 0 ? (
                    <p className="text-xs text-slate-500">Nenhum arquivo listado.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {driveAnaliseFiles.map((f) => (
                        <li key={f.id}>
                          <a
                            href={resolveDriveFileUrl(f)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-emerald-700 hover:underline flex items-center gap-1.5"
                          >
                            <span>📄</span>
                            <span className="truncate">{f.name}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {driveFeedback && <p className="text-xs text-slate-700">{driveFeedback}</p>}
          </div>
        </div>

        <h2 className="text-center font-bold text-2xl my-4 text-gray-800">{tituloOficial}</h2>

        <div className="space-y-4">
          <div className="border rounded-lg overflow-hidden">
            <h3 className="text-xl font-semibold text-gray-700 bg-gray-100 p-4">
              Dados do Estabelecimento
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 p-6">
              <InfoCampoTela label="SIM" value={requisicao.estabelecimento_numero_sim} />
              <InfoCampoTela label="CNPJ/CPF" value={requisicao.estabelecimento_cnpj_cpf} />
              <InfoCampoTela label="Estabelecimento" value={requisicao.estabelecimento_nome} />
              <InfoCampoTela label="Endereço" value={requisicao.estabelecimento_endereco} />
            </div>
          </div>

          {requisicao.tipo_analise !== 'AGUA' && (
            <div className="border rounded-lg overflow-hidden">
              <h3 className="text-xl font-semibold text-gray-700 bg-gray-100 p-4">
                Dados da Amostra (Produto)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 p-6">
                <InfoCampoTela label="Produto Coletado" value={requisicao.produto_nome} />
                <InfoCampoTela label="Lote / Data de Produção" value={requisicao.data_producao_lote} />
                <InfoCampoTela label="Data de Validade" value={formatFirestoreDate(requisicao.data_validade)} />
              </div>
            </div>
          )}

          <div className="border rounded-lg overflow-hidden">
            <h3 className="text-xl font-semibold text-gray-700 bg-gray-100 p-4">
              Dados da Coleta
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 p-6">
              <InfoCampoTela label="Data da Coleta" value={formatFirestoreDate(requisicao.data_coleta)} />
              <InfoCampoTela label="Hora da Coleta" value={requisicao.hora_coleta} />
              <InfoCampoTela label="Temp. Produto (°C)" value={requisicao.temp_produto} />
              <InfoCampoTela label="Temp. Ambiente (°C)" value={requisicao.temp_ambiente} />
              <InfoCampoTela label="Mês de Referência" value={requisicao.mes_referencia} />
              <InfoCampoTela label="Nº do Lacre" value={requisicao.numero_lacre} />
            </div>
          </div>

          {(hasMicroAnalyses || hasFisicoAnalyses) && (
            <div className="border rounded-lg overflow-hidden">
              <h3 className="text-xl font-semibold text-gray-700 bg-gray-100 p-4">
                Análises Solicitadas
              </h3>
              <div className="p-6">
                {hasMicroAnalyses && (
                  <div>
                    <h4 className="font-bold underline text-gray-800">MICROBIOLÓGICAS</h4>
                    <div className="grid grid-cols-2 md:grid-cols-3 mt-2">
                      {medicoesMicro.map((item) => <AnaliseItemTela key={item.key} label={item.nome} checked={true} />)}
                    </div>
                  </div>
                )}
                {hasFisicoAnalyses && (
                  <div className={hasMicroAnalyses ? 'mt-4' : ''}>
                    <h4 className="font-bold underline text-gray-800">FÍSICO-QUÍMICAS</h4>
                    <div className="grid grid-cols-2 md:grid-cols-3 mt-2">
                      {medicoesFisico.map((item) => <AnaliseItemTela key={item.key} label={item.nome} checked={true} />)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="border rounded-lg overflow-hidden">
            <h3 className="text-xl font-semibold text-gray-700 bg-gray-100 p-4">
              Observações
            </h3>
            <p className="p-6 text-gray-800">{requisicao.observacoes || 'Nenhuma observação.'}</p>
          </div>
        </div>
      </div>

      {driveConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">{driveConfirm.title}</h3>
            <p className="text-sm text-slate-600">{driveConfirm.description}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDriveConfirm(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = driveConfirm.onConfirm;
                  setDriveConfirm(null);
                  await fn();
                }}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700"
              >
                Confirmar Envio
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LAYOUT DE IMPRESSÃO */}
      <div className="hidden print:block w-full text-black">
        <div className="border-2 border-gray-400 p-2 flex justify-between items-center">
          <img src={brasaoCamaquaUrl} alt="Brasão de Camaquã" width={70} height={70} style={{ objectFit: 'contain' }} />
          <div className="text-center text-sm">
            <p>ESTADO DO RIO GRANDE DO SUL</p>
            <p>PREFEITURA MUNICIPAL DE CAMAQUA</p>
            <p>SECRETARIA MUNICIPAL DE DESENVOLVIMENTO RURAL</p>
            <p className="font-bold">SERVIÇO DE INSPEÇÃO MUNICIPAL</p>
          </div>
          <img src={brasaoSimUrl} alt="Brasão do SIM" width={70} height={70} style={{ objectFit: 'contain' }} />
        </div>

        <h2 className="text-center font-bold text-lg my-4">{tituloOficial}</h2>

        <div className="space-y-2">
          <table className="w-full border-collapse border-2 border-gray-400 text-sm">
            <thead><SectionTitle title="DADOS DO ESTABELECIMENTO" /></thead>
            <tbody>
              <tr className="border-b border-gray-400">
                <td className="p-1 w-1/4">SIM: {requisicao.estabelecimento_numero_sim}</td>
                <td className="p-1 border-l border-gray-400" colSpan={3}>CNPJ/CPF: {requisicao.estabelecimento_cnpj_cpf}</td>
              </tr>
              <tr className="border-b border-gray-400">
                <td className="p-1" colSpan={4}>ESTABELECIMENTO: {requisicao.estabelecimento_nome}</td>
              </tr>
              <tr>
                <td className="p-1" colSpan={4}>ENDEREÇO: {requisicao.estabelecimento_endereco}</td>
              </tr>
            </tbody>
          </table>

          {requisicao.tipo_analise !== 'AGUA' && (
            <table className="w-full border-collapse border-2 border-gray-400 text-sm">
              <thead>
                <SectionTitle title="DADOS DA AMOSTRA (PRODUTO)" />
              </thead>
              <tbody>
                <tr className="border-b border-gray-400">
                  <td className="p-1 w-1/2" colSpan={2}>PRODUTO COLETADO: {requisicao.produto_nome || 'Não informado'}</td>
                  <td className="p-1 w-1/2 border-l border-gray-400" colSpan={2}>LOTE: {formatPrintInLoco(requisicao.data_producao_lote, '__________________________')}</td>
                </tr>
                <tr>
                  <td className="p-1 w-1/2" colSpan={2}>DATA DE PRODUÇÃO: {formatPrintInLoco(requisicao.data_producao_lote, '____/____/______')}</td>
                  <td className="p-1 w-1/2 border-l border-gray-400" colSpan={2}>DATA DE VALIDADE: {formatPrintInLoco(formatFirestoreDate(requisicao.data_validade), '____/____/______')}</td>
                </tr>
              </tbody>
            </table>
          )}

          <table className="w-full border-collapse border-2 border-gray-400 text-sm">
            <thead><SectionTitle title="DADOS DA COLETA" /></thead>
            <tbody>
              <tr className="border-b border-gray-400">
                <td className="p-1 w-1/2" colSpan={2}>DATA DA COLETA: {formatPrintInLoco(formatFirestoreDate(requisicao.data_coleta), '____/____/______')}</td>
                <td className="p-1 w-1/2 border-l border-gray-400" colSpan={2}>HORA DA COLETA: {formatPrintInLoco(requisicao.hora_coleta, '____:____')}</td>
              </tr>
              <tr className="border-b border-gray-400">
                <td className="p-1 w-1/2" colSpan={2}>TEMP. PRODUTO (°C): {formatPrintInLoco(requisicao.temp_produto, '______________________')}</td>
                <td className="p-1 w-1/2 border-l border-gray-400" colSpan={2}>TEMP. AMBIENTE (°C): {formatPrintInLoco(requisicao.temp_ambiente, '______________________')}</td>
              </tr>
              <tr>
                <td className="p-1 w-1/2" colSpan={2}>MÊS DE REFERÊNCIA: {formatPrintInLoco(requisicao.mes_referencia, '______________________')}</td>
                <td className="p-1 w-1/2 border-l border-gray-400" colSpan={2}>Nº DO LACRE: {formatPrintInLoco(requisicao.numero_lacre, '______________________')}</td>
              </tr>
            </tbody>
          </table>

          {(hasMicroAnalyses || hasFisicoAnalyses) && (
            <table className="w-full border-collapse border-2 border-gray-400 text-sm">
              <thead><SectionTitle title="ANÁLISES SOLICITADAS" /></thead>
              <tbody>
                <tr>
                  <td className="p-2">
                    {hasMicroAnalyses && (
                      <div>
                        <h4 className="font-bold underline">MICROBIOLÓGICAS</h4>
                        <div className="grid grid-cols-2 md:grid-cols-3">
                          {medicoesMicro.map((item) => (
                            <AnaliseItemImpressao key={item.key} label={item.nome} checked={true} />
                          ))}
                        </div>
                      </div>
                    )}
                    {hasFisicoAnalyses && (
                      <div className={hasMicroAnalyses ? 'mt-2' : ''}>
                        <h4 className="font-bold underline">FÍSICO-QUÍMICAS</h4>
                        <div className="grid grid-cols-2 md:grid-cols-3">
                          {medicoesFisico.map((item) => (
                            <AnaliseItemImpressao key={item.key} label={item.nome} checked={true} />
                          ))}
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          )}

          <table className="w-full border-collapse border-2 border-gray-400 text-sm">
            <thead><SectionTitle title="OBSERVAÇÕES" /></thead>
            <tbody>
              <tr>
                <td className="p-2 min-h-[60px] align-top">
                  {requisicao.observacoes?.trim() ? (
                    requisicao.observacoes
                  ) : (
                    <div className="space-y-4 py-1">
                      <div className="border-b border-gray-400 h-3" />
                      <div className="border-b border-gray-400 h-3" />
                      <div className="border-b border-gray-400 h-3" />
                    </div>
                  )}
                </td>
              </tr>
            </tbody>
          </table>

          <table className="w-full border-collapse border-2 border-gray-400 text-sm">
            <thead><SectionTitle title="ASSINATURAS" /></thead>
            <tbody>
              <tr>
                <td className="p-2 w-1/2 h-24 align-bottom text-center border-r border-gray-400">
                  <hr className="border-black w-3/4 mx-auto" />
                  <p className="text-sm font-bold mt-1">RESPONSÁVEL LEGAL</p>
                </td>
                <td className="p-2 w-1/2 h-24 align-bottom text-center">
                  <hr className="border-black w-3/4 mx-auto" />
                  <p className="text-sm font-bold mt-1">MÉDICO VETERINÁRIO OFICIAL</p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-12 text-center text-xs print:mt-16 border-t border-black pt-2">
          <p className="font-bold">SECRETARIA MUNICIPAL DE DESENVOLVIMENTO RURAL</p>
          <p>Av. Cônego Luíz Walter Hanquet, 151 Jardim, Camaquâ - RS, 96180-000</p>
          <p>Email: sim.agricultura.camaqua@gmail.com - Tel/Watts: (51) 99544-2158</p>
        </div>
      </div>
    </>
  );
}