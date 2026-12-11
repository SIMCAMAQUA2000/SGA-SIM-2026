'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  formatFirestoreDate,
  getFriendlyFirestoreErrorMessage,
  handleFirestoreError,
  OperationType,
  sanitizeText,
} from '@/lib/firebase';
import {
  buildDriveFolderUrl,
  DEFAULT_DRIVE_ROOT_FOLDER_ID,
  DEFAULT_DRIVE_ROOT_FOLDER_URL,
  DRIVE_FOLDER_MIME,
  DriveApiError,
  ensureEstablishmentDriveStructure,
  ensureRequisicaoDriveFolders,
  extractDriveFolderId,
  fetchLegacyStorageFileBlob,
  findOrCreateDriveFolder,
  getDriveFolderMetadata,
  isSafeDriveUrl,
  isSupabaseStorageUrl,
  listDriveFilesInFolder,
  listDriveSubfolders,
  matchEstablishmentFolder,
  resolveDriveFileUrl,
  trashDriveFile,
  uploadBlobToDriveFolder,
  type DriveFileItem,
  type DriveFolderItem,
} from '@/lib/googleDrive';
import { generateRequisicaoPdfBlob } from '@/lib/pdfGenerator';
import { useAuth } from '@/components/FirebaseProvider';
import GoogleDriveButton from '@/components/GoogleDriveButton';

interface EstabelecimentoRow {
  id: string;
  nome: string;
  cnpj_cpf?: string | null;
  numero_sim?: string | null;
  endereco?: string | null;
  drive_folder_id?: string | null;
  drive_folder_url?: string | null;
  drive_req_folder_id?: string | null;
  drive_req_folder_url?: string | null;
  drive_analises_folder_id?: string | null;
  drive_analises_folder_url?: string | null;
  ownerId?: string;
}

interface RequisicaoRow {
  id: string;
  numero: number;
  tipo_analise: string;
  estabelecimento_id: string;
  estabelecimento_nome: string;
  estabelecimento_numero_sim?: string | null;
  estabelecimento_cnpj_cpf?: string | null;
  estabelecimento_endereco?: string | null;
  produto_nome?: string | null;
  status: string;
  data_coleta?: string | null;
  hora_coleta?: string | null;
  mes_referencia?: string | null;
  numero_lacre?: string | null;
  observacoes?: string | null;
  data_producao_lote?: string | null;
  data_validade?: string | null;
  temp_produto?: string | null;
  temp_ambiente?: string | null;
  parametros?: { [key: string]: boolean };
  drive_req_folder_id?: string | null;
  drive_req_folder_url?: string | null;
  drive_req_pdf_id?: string | null;
  drive_req_pdf_url?: string | null;
  drive_req_pdf_nome?: string | null;
  drive_analise_folder_id?: string | null;
  drive_analise_folder_url?: string | null;
  laudo_url?: string | null;
  laudo_nome?: string | null;
  drive_laudo_file_id?: string | null;
  ownerId: string;
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

const PARAMETRO_LABELS: Record<string, { nome: string; grupo: 'micro' | 'fisico' }> = {
  analise_salmonella_sp_25g: { nome: 'SALMONELLA SP/25g', grupo: 'micro' },
  analise_clostridium_perfringens: { nome: 'CLOSTRIDIUM PERFRINGENS/g', grupo: 'micro' },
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
  analise_coliformes_totais: { nome: 'Coliformes totais', grupo: 'micro' },
  analise_cor_aparente: { nome: 'Cor aparente', grupo: 'fisico' },
  analise_dureza_total: { nome: 'Dureza total', grupo: 'fisico' },
  analise_ferro: { nome: 'Ferro', grupo: 'fisico' },
  analise_solidos_dissolvidos_totais: { nome: 'Sólidos dissolvidos totais', grupo: 'fisico' },
  analise_turbidez: { nome: 'Turbidez', grupo: 'fisico' },
  analise_ph: { nome: 'pH', grupo: 'fisico' },
};

export default function GoogleDriveManagerPage() {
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

  const canSyncDrive =
    isAdmin || permissions.gerenciar_cadastros || permissions.criar_requisicoes || permissions.editar_laudos_status;

  const [rootFolderId, setRootFolderId] = useState<string>(DEFAULT_DRIVE_ROOT_FOLDER_ID);
  const [rootFolderUrl, setRootFolderUrl] = useState<string>(DEFAULT_DRIVE_ROOT_FOLDER_URL);
  const [rootFolderName, setRootFolderName] = useState<string>('SISTEMA_SIM_CAMAQUA');
  const [rootInput, setRootInput] = useState<string>(DEFAULT_DRIVE_ROOT_FOLDER_URL);

  const [estabelecimentos, setEstabelecimentos] = useState<EstabelecimentoRow[]>([]);
  const [requisicoes, setRequisicoes] = useState<RequisicaoRow[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const [rootSubfolders, setRootSubfolders] = useState<DriveFolderItem[]>([]);
  const [manualLinks, setManualLinks] = useState<Record<string, string>>({});
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Explorer state
  const [explorerStack, setExplorerStack] = useState<Array<{ id: string; name: string }>>([]);
  const [explorerItems, setExplorerItems] = useState<DriveFileItem[]>([]);
  const [explorerLoading, setExplorerLoading] = useState(false);
  const [newSubfolderName, setNewSubfolderName] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  // Load Drive root configuration from Firestore
  useEffect(() => {
    if (!isAuthReady || !user) return;
    let active = true;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'configuracoes', 'drive'));
        if (!active) return;
        if (snap.exists()) {
          const data = snap.data() as {
            root_folder_id?: string;
            root_folder_url?: string;
            root_folder_name?: string;
          };
          if (data.root_folder_id) {
            const url =
              data.root_folder_url && isSafeDriveUrl(data.root_folder_url)
                ? data.root_folder_url
                : buildDriveFolderUrl(data.root_folder_id);
            setRootFolderId(data.root_folder_id);
            setRootFolderUrl(url);
            setRootFolderName(data.root_folder_name || 'SISTEMA_SIM_CAMAQUA');
            setRootInput(url);
          }
        }
      } catch (err) {
        console.warn('[drive/page] Aviso ao ler configuracoes/drive:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, [isAuthReady, user]);

  // Listen to estabelecimentos & recent requisicoes
  useEffect(() => {
    if (!isAuthReady || !user) return;
    const estQ = canGlobalRead
      ? query(collection(db, 'estabelecimentos'), limit(200))
      : query(collection(db, 'estabelecimentos'), where('ownerId', '==', user.uid), limit(200));

    const reqQ = canGlobalRead
      ? query(collection(db, 'requisicoes'), limit(200))
      : query(collection(db, 'requisicoes'), where('ownerId', '==', user.uid), limit(200));

    const unsubEst = onSnapshot(
      estQ,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<EstabelecimentoRow, 'id'>) }))
          .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
        setEstabelecimentos(list);
        setLoadingData(false);
      },
      (error) => {
        setLoadingData(false);
        handleFirestoreError(error, OperationType.LIST, 'estabelecimentos');
      }
    );

    const unsubReq = onSnapshot(
      reqQ,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<RequisicaoRow, 'id'>) }))
          .sort((a, b) => (Number(b.numero) || 0) - (Number(a.numero) || 0));
        setRequisicoes(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'requisicoes');
      }
    );

    return () => {
      unsubEst();
      unsubReq();
    };
  }, [isAuthReady, user, canGlobalRead]);

  const handleDriveException = useCallback(
    (err: unknown, fallbackLabel: string) => {
      if (err instanceof DriveApiError) {
        if (err.code === 'TOKEN_EXPIRED') {
          clearDriveToken();
        }
        setStatusMessage({ type: 'error', text: `${fallbackLabel}: ${err.message}` });
        return;
      }
      const msg = getFriendlyFirestoreErrorMessage(err);
      setStatusMessage({ type: 'error', text: `${fallbackLabel}: ${msg}` });
    },
    [clearDriveToken]
  );

  const requireDriveToken = useCallback(async (): Promise<string> => {
    if (driveAccessToken) return driveAccessToken;
    return await connectGoogleDrive();
  }, [driveAccessToken, connectGoogleDrive]);

  const loadExplorerFolder = useCallback(
    async (folderId: string, folderName: string, pushToStack: boolean, tokenOverride?: string) => {
      setExplorerLoading(true);
      try {
        const token = tokenOverride || (await requireDriveToken());
        const items = await listDriveFilesInFolder(token, folderId);
        setExplorerItems(items);
        setExplorerStack((prev) => {
          if (!pushToStack || prev.length === 0) {
            return [{ id: folderId, name: folderName }];
          }
          const existingIdx = prev.findIndex((item) => item.id === folderId);
          if (existingIdx >= 0) {
            return prev.slice(0, existingIdx + 1);
          }
          return [...prev, { id: folderId, name: folderName }];
        });
      } catch (err) {
        handleDriveException(err, 'Erro ao abrir pasta no Google Drive');
      } finally {
        setExplorerLoading(false);
      }
    },
    [requireDriveToken, handleDriveException]
  );

  const handleConnectDrive = async () => {
    setBusyAction('connect');
    setStatusMessage(null);
    try {
      const token = await connectGoogleDrive();
      const subfolders = await listDriveSubfolders(token, rootFolderId);
      setRootSubfolders(subfolders);
      setStatusMessage({
        type: 'success',
        text: `Google Drive conectado com sucesso! ${subfolders.length} pasta(s) encontrada(s) na pasta principal.`,
      });
      await loadExplorerFolder(rootFolderId, rootFolderName, false, token);
    } catch (err) {
      handleDriveException(err, 'Não foi possível conectar ao Google Drive');
    } finally {
      setBusyAction(null);
    }
  };

  const handleScanRoot = async () => {
    setBusyAction('scan');
    setStatusMessage(null);
    try {
      const token = await requireDriveToken();
      const subfolders = await listDriveSubfolders(token, rootFolderId);
      setRootSubfolders(subfolders);
      setStatusMessage({
        type: 'success',
        text: `Varredura concluída: ${subfolders.length} subpasta(s) encontrada(s) em "${rootFolderName}".`,
      });
      await loadExplorerFolder(rootFolderId, rootFolderName, false, token);
    } catch (err) {
      handleDriveException(err, 'Erro ao listar pastas do Google Drive');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveRootConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !user) return;
    const parsedId = extractDriveFolderId(rootInput);
    if (!parsedId) {
      setStatusMessage({
        type: 'error',
        text: 'Link ou ID da pasta principal inválido. Informe um link https://drive.google.com/drive/folders/... válido.',
      });
      return;
    }

    setBusyAction('save-root');
    setStatusMessage(null);
    try {
      let folderName = rootFolderName;
      let folderUrl = buildDriveFolderUrl(parsedId);
      if (driveAccessToken) {
        const meta = await getDriveFolderMetadata(driveAccessToken, parsedId);
        folderName = meta.name || folderName;
        if (meta.webViewLink && isSafeDriveUrl(meta.webViewLink)) {
          folderUrl = meta.webViewLink;
        }
      }

      await setDoc(
        doc(db, 'configuracoes', 'drive'),
        {
          root_folder_id: parsedId,
          root_folder_url: folderUrl,
          root_folder_name: sanitizeText(folderName, 200) || 'SISTEMA_SIM_CAMAQUA',
          updated_by: sanitizeText(user.email, 200),
          updated_at: serverTimestamp(),
        },
        { merge: true }
      );

      setRootFolderId(parsedId);
      setRootFolderUrl(folderUrl);
      setRootFolderName(folderName);
      setRootInput(folderUrl);
      setStatusMessage({
        type: 'success',
        text: `Pasta principal "${folderName}" salva com sucesso.`,
      });
    } catch (err) {
      handleDriveException(err, 'Erro ao salvar pasta principal');
    } finally {
      setBusyAction(null);
    }
  };

  const syncSingleEstablishment = useCallback(
    async (
      est: EstabelecimentoRow,
      token: string,
      cachedSubfolders?: DriveFolderItem[]
    ) => {
      const result = await ensureEstablishmentDriveStructure(token, est, rootFolderId, {
        cachedSubfolders,
      });

      await updateDoc(doc(db, 'estabelecimentos', est.id), {
        drive_folder_id: result.drive_folder_id,
        drive_folder_url: result.drive_folder_url,
        drive_req_folder_id: result.drive_req_folder_id,
        drive_req_folder_url: result.drive_req_folder_url,
        drive_analises_folder_id: result.drive_analises_folder_id,
        drive_analises_folder_url: result.drive_analises_folder_url,
        updated_at: serverTimestamp(),
      });

      return result;
    },
    [rootFolderId]
  );

  const handleSyncEstablishmentRow = async (est: EstabelecimentoRow) => {
    setBusyAction(`est-${est.id}`);
    setStatusMessage(null);
    try {
      const token = await requireDriveToken();
      const subfolders = rootSubfolders.length > 0 ? rootSubfolders : await listDriveSubfolders(token, rootFolderId);
      if (rootSubfolders.length === 0) setRootSubfolders(subfolders);

      const res = await syncSingleEstablishment(est, token, subfolders);
      setStatusMessage({
        type: 'success',
        text: `Pastas "Requerimentos" e "Análises" prontas dentro de "${res.mainFolderName}".`,
      });
    } catch (err) {
      handleDriveException(err, `Erro ao configurar pastas de "${est.nome}"`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleLinkManualFolder = async (est: EstabelecimentoRow) => {
    const raw = manualLinks[est.id] || '';
    const folderId = extractDriveFolderId(raw);
    if (!folderId) {
      setStatusMessage({
        type: 'error',
        text: `Informe um link ou ID válido do Google Drive para "${est.nome}".`,
      });
      return;
    }

    setBusyAction(`link-${est.id}`);
    setStatusMessage(null);
    try {
      const token = await requireDriveToken();
      const result = await ensureEstablishmentDriveStructure(
        token,
        { ...est, drive_folder_id: folderId, drive_folder_url: buildDriveFolderUrl(folderId) },
        rootFolderId
      );

      await updateDoc(doc(db, 'estabelecimentos', est.id), {
        drive_folder_id: result.drive_folder_id,
        drive_folder_url: result.drive_folder_url,
        drive_req_folder_id: result.drive_req_folder_id,
        drive_req_folder_url: result.drive_req_folder_url,
        drive_analises_folder_id: result.drive_analises_folder_id,
        drive_analises_folder_url: result.drive_analises_folder_url,
        updated_at: serverTimestamp(),
      });

      setManualLinks((prev) => ({ ...prev, [est.id]: '' }));
      setStatusMessage({
        type: 'success',
        text: `Pasta "${result.mainFolderName}" vinculada e subpastas "Requerimentos" e "Análises" criadas com sucesso!`,
      });
    } catch (err) {
      handleDriveException(err, `Erro ao vincular pasta de "${est.nome}"`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleBatchSyncAll = () => {
    if (estabelecimentos.length === 0) return;
    setConfirmDialog({
      title: 'Criar pastas no Google Drive para todos os estabelecimentos?',
      description: `Esta ação verificará as ${estabelecimentos.length} pastas de estabelecimentos em "${rootFolderName}" e criará as subpastas "Requerimentos" e "Análises" dentro de cada pasta principal (sem apagar arquivos existentes).`,
      confirmLabel: 'Confirmar e Criar Pastas',
      onConfirm: async () => {
        setBusyAction('batch-est');
        setStatusMessage(null);
        try {
          const token = await requireDriveToken();
          const subfolders = await listDriveSubfolders(token, rootFolderId);
          setRootSubfolders(subfolders);

          let syncedCount = 0;
          let failedCount = 0;
          for (const est of estabelecimentos) {
            try {
              await syncSingleEstablishment(est, token, subfolders);
              syncedCount++;
            } catch (rowErr) {
              console.warn(`[drive/batch] Falha em ${est.nome}:`, rowErr);
              failedCount++;
            }
          }

          setStatusMessage({
            type: failedCount > 0 ? 'info' : 'success',
            text: `Sincronização em lote concluída: ${syncedCount} estabelecimento(s) atualizado(s)${
              failedCount > 0 ? `, ${failedCount} com falha` : ''
            }.`,
          });
        } catch (err) {
          handleDriveException(err, 'Erro na sincronização em lote');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleSyncRequisicaoDrive = async (reqItem: RequisicaoRow) => {
    setBusyAction(`req-${reqItem.id}`);
    setStatusMessage(null);
    try {
      const token = await requireDriveToken();
      const est = estabelecimentos.find((e) => e.id === reqItem.estabelecimento_id) || {
        id: reqItem.estabelecimento_id,
        nome: reqItem.estabelecimento_nome,
        numero_sim: reqItem.estabelecimento_numero_sim,
      };

      const subfolders = rootSubfolders.length > 0 ? rootSubfolders : await listDriveSubfolders(token, rootFolderId);
      const estFolders = await ensureEstablishmentDriveStructure(token, est, rootFolderId, {
        cachedSubfolders: subfolders,
      });

      if (
        est.id &&
        (est.drive_folder_id !== estFolders.drive_folder_id ||
          est.drive_req_folder_id !== estFolders.drive_req_folder_id ||
          est.drive_analises_folder_id !== estFolders.drive_analises_folder_id)
      ) {
        await updateDoc(doc(db, 'estabelecimentos', est.id), {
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
        numero: reqItem.numero,
        tipo_analise: reqItem.tipo_analise,
        produto_nome: reqItem.produto_nome,
      });

      const pKeys = Object.keys(reqItem.parametros || {});
      const microList: string[] = [];
      const fisicoList: string[] = [];
      for (const k of pKeys) {
        if (!reqItem.parametros?.[k]) continue;
        const meta = PARAMETRO_LABELS[k];
        if (!meta) continue;
        if (meta.grupo === 'micro') microList.push(meta.nome);
        else fisicoList.push(meta.nome);
      }

      const { blob, filename } = await generateRequisicaoPdfBlob({
        numero: reqItem.numero ?? reqItem.id,
        tipo_analise: reqItem.tipo_analise,
        estabelecimento_nome: reqItem.estabelecimento_nome,
        estabelecimento_numero_sim: reqItem.estabelecimento_numero_sim,
        estabelecimento_cnpj_cpf: reqItem.estabelecimento_cnpj_cpf,
        estabelecimento_endereco: reqItem.estabelecimento_endereco,
        produto_nome: reqItem.produto_nome,
        data_producao_lote: reqItem.data_producao_lote,
        data_validade_formatada: formatFirestoreDate(reqItem.data_validade),
        data_coleta_formatada: formatFirestoreDate(reqItem.data_coleta),
        hora_coleta: reqItem.hora_coleta,
        temp_produto: reqItem.temp_produto,
        temp_ambiente: reqItem.temp_ambiente,
        mes_referencia: reqItem.mes_referencia,
        numero_lacre: reqItem.numero_lacre,
        observacoes: reqItem.observacoes,
        medicoesMicro: microList,
        medicoesFisico: fisicoList,
      });

      const existingFiles = await listDriveFilesInFolder(token, reqFolders.drive_req_folder_id);
      const duplicate = existingFiles.find((f) => f.name === filename);

      const finishUpload = async () => {
        const uploadedPdf = await uploadBlobToDriveFolder(
          token,
          reqFolders.drive_req_folder_id,
          filename,
          blob,
          'application/pdf'
        );
        const pdfUrl = resolveDriveFileUrl(uploadedPdf);
        await updateDoc(doc(db, 'requisicoes', reqItem.id), {
          drive_req_folder_id: reqFolders.drive_req_folder_id,
          drive_req_folder_url: reqFolders.drive_req_folder_url,
          drive_req_pdf_id: uploadedPdf.id,
          drive_req_pdf_url: pdfUrl,
          drive_req_pdf_nome: sanitizeText(uploadedPdf.name || filename, 255),
          drive_analise_folder_id: reqFolders.drive_analise_folder_id,
          drive_analise_folder_url: reqFolders.drive_analise_folder_url,
          updated_at: serverTimestamp(),
        });
        setStatusMessage({
          type: 'success',
          text: `Pastas da Req. Nº ${reqItem.numero} criadas e PDF "${filename}" salvo em "Requerimentos"!`,
        });
      };

      if (duplicate) {
        setBusyAction(null);
        setConfirmDialog({
          title: 'Arquivo já existe na pasta Requerimentos',
          description: `Já existe um arquivo chamado "${filename}" na pasta desta requisição no Drive. Deseja enviar uma nova cópia?`,
          confirmLabel: 'Enviar Nova Cópia',
          onConfirm: async () => {
            setBusyAction(`req-${reqItem.id}`);
            try {
              await finishUpload();
            } catch (err) {
              handleDriveException(err, 'Erro ao enviar PDF da requisição');
            } finally {
              setBusyAction(null);
            }
          },
        });
        return;
      }

      await finishUpload();
    } catch (err) {
      handleDriveException(err, `Erro ao sincronizar Req. Nº ${reqItem.numero}`);
    } finally {
      setBusyAction(null);
    }
  };

  const currentExplorerFolder = explorerStack[explorerStack.length - 1] || null;

  const handleCreateSubfolderInExplorer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentExplorerFolder || !newSubfolderName.trim()) return;
    setBusyAction('create-subfolder');
    setStatusMessage(null);
    try {
      const token = await requireDriveToken();
      const res = await findOrCreateDriveFolder(token, currentExplorerFolder.id, newSubfolderName.trim());
      setNewSubfolderName('');
      await loadExplorerFolder(currentExplorerFolder.id, currentExplorerFolder.name, false, token);
      setStatusMessage({
        type: 'success',
        text: res.created
          ? `Subpasta "${res.name}" criada com sucesso!`
          : `Subpasta "${res.name}" já existia e foi carregada.`,
      });
    } catch (err) {
      handleDriveException(err, 'Erro ao criar subpasta');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadFileToExplorer = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentExplorerFolder) return;

    const existing = explorerItems.find((item) => item.name === file.name);
    const executeUpload = async () => {
      setBusyAction('upload-explorer');
      setStatusMessage(null);
      try {
        const token = await requireDriveToken();
        await uploadBlobToDriveFolder(token, currentExplorerFolder.id, file.name, file, file.type);
        await loadExplorerFolder(currentExplorerFolder.id, currentExplorerFolder.name, false, token);
        setStatusMessage({
          type: 'success',
          text: `Arquivo "${file.name}" enviado para "${currentExplorerFolder.name}".`,
        });
      } catch (err) {
        handleDriveException(err, 'Erro ao enviar arquivo');
      } finally {
        setBusyAction(null);
      }
    };

    if (existing) {
      setConfirmDialog({
        title: 'Arquivo com mesmo nome na pasta',
        description: `Já existe "${file.name}" dentro de "${currentExplorerFolder.name}". Deseja enviar o novo arquivo mesmo assim?`,
        confirmLabel: 'Confirmar Envio',
        onConfirm: executeUpload,
      });
      return;
    }

    await executeUpload();
  };

  const handleTrashExplorerItem = (item: DriveFileItem) => {
    if (!currentExplorerFolder) return;
    setConfirmDialog({
      title: 'Mover item para a Lixeira do Drive?',
      description: `Tem certeza que deseja mover "${item.name}" para a lixeira do Google Drive? Esta ação altera seus arquivos no Drive.`,
      confirmLabel: 'Mover para Lixeira',
      danger: true,
      onConfirm: async () => {
        setBusyAction(`trash-${item.id}`);
        setStatusMessage(null);
        try {
          const token = await requireDriveToken();
          await trashDriveFile(token, item.id);
          await loadExplorerFolder(currentExplorerFolder.id, currentExplorerFolder.name, false, token);
          setStatusMessage({
            type: 'success',
            text: `"${item.name}" foi movido para a lixeira do Google Drive.`,
          });
        } catch (err) {
          handleDriveException(err, `Erro ao mover "${item.name}" para a lixeira`);
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const legacySupabaseReqs = useMemo(
    () => requisicoes.filter((r) => isSupabaseStorageUrl(r.laudo_url)),
    [requisicoes]
  );

  const migrateSingleSupabaseLaudo = useCallback(
    async (reqItem: RequisicaoRow, token: string, cachedSubfolders?: DriveFolderItem[]) => {
      if (!isSupabaseStorageUrl(reqItem.laudo_url)) return;
      const { blob, filename, contentType } = await fetchLegacyStorageFileBlob(
        reqItem.laudo_url!,
        `laudo_req_${reqItem.numero ?? reqItem.id}`
      );
      const est = estabelecimentos.find((e) => e.id === reqItem.estabelecimento_id) || {
        id: reqItem.estabelecimento_id,
        nome: reqItem.estabelecimento_nome,
        numero_sim: reqItem.estabelecimento_numero_sim,
      };
      const estFolders = await ensureEstablishmentDriveStructure(token, est, rootFolderId, {
        cachedSubfolders,
      });

      if (
        est.id &&
        (est.drive_folder_id !== estFolders.drive_folder_id ||
          est.drive_req_folder_id !== estFolders.drive_req_folder_id ||
          est.drive_analises_folder_id !== estFolders.drive_analises_folder_id)
      ) {
        await updateDoc(doc(db, 'estabelecimentos', est.id), {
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
        numero: reqItem.numero ?? reqItem.id,
        tipo_analise: reqItem.tipo_analise,
        produto_nome: reqItem.produto_nome,
      });

      const uploaded = await uploadBlobToDriveFolder(
        token,
        reqFolders.drive_analise_folder_id,
        filename,
        blob,
        contentType
      );
      const driveFileUrl = resolveDriveFileUrl(uploaded);

      await updateDoc(doc(db, 'requisicoes', reqItem.id), {
        laudo_url: driveFileUrl,
        laudo_nome: sanitizeText(uploaded.name, 255),
        drive_laudo_file_id: uploaded.id,
        drive_req_folder_id: reqFolders.drive_req_folder_id,
        drive_req_folder_url: reqFolders.drive_req_folder_url,
        drive_analise_folder_id: reqFolders.drive_analise_folder_id,
        drive_analise_folder_url: reqFolders.drive_analise_folder_url,
        updated_at: serverTimestamp(),
      });
    },
    [estabelecimentos, rootFolderId]
  );

  const handleMigrateSingleSupabase = async (reqItem: RequisicaoRow) => {
    setBusyAction(`mig-${reqItem.id}`);
    setStatusMessage(null);
    try {
      const token = await requireDriveToken();
      const subfolders =
        rootSubfolders.length > 0 ? rootSubfolders : await listDriveSubfolders(token, rootFolderId);
      if (rootSubfolders.length === 0) setRootSubfolders(subfolders);
      await migrateSingleSupabaseLaudo(reqItem, token, subfolders);
      setStatusMessage({
        type: 'success',
        text: `Laudo da Req. Nº ${reqItem.numero} transferido do Supabase Storage para a pasta Análises do Google Drive!`,
      });
    } catch (err) {
      handleDriveException(err, `Erro ao migrar laudo da Req. Nº ${reqItem.numero}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleMigrateAllSupabase = () => {
    if (legacySupabaseReqs.length === 0) return;
    setConfirmDialog({
      title: `Migrar ${legacySupabaseReqs.length} laudo(s) do Supabase Storage para o Drive?`,
      description:
        'Cada arquivo de laudo será baixado do link antigo do Supabase, salvo na subpasta "Análises" da respectiva requisição no Google Drive e o link na requisição será atualizado para o Google Drive.',
      confirmLabel: 'Migrar Todos para o Drive',
      onConfirm: async () => {
        setBusyAction('batch-mig-supabase');
        setStatusMessage(null);
        try {
          const token = await requireDriveToken();
          const subfolders =
            rootSubfolders.length > 0 ? rootSubfolders : await listDriveSubfolders(token, rootFolderId);
          if (rootSubfolders.length === 0) setRootSubfolders(subfolders);

          let okCount = 0;
          let failCount = 0;
          for (const reqItem of legacySupabaseReqs) {
            try {
              await migrateSingleSupabaseLaudo(reqItem, token, subfolders);
              okCount++;
            } catch (rowErr) {
              console.warn(`[drive/migrate] Falha Req ${reqItem.numero}:`, rowErr);
              failCount++;
            }
          }

          setStatusMessage({
            type: failCount > 0 ? 'info' : 'success',
            text: `Migração concluída: ${okCount} laudo(s) salvo(s) no Google Drive${
              failCount > 0 ? `, ${failCount} com falha` : ''
            }.`,
          });
        } catch (err) {
          handleDriveException(err, 'Erro na migração em lote do Supabase para o Drive');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const detectedMatchByEstId = useMemo(() => {
    const map: Record<string, DriveFolderItem | null> = {};
    if (rootSubfolders.length === 0) return map;
    for (const est of estabelecimentos) {
      map[est.id] = matchEstablishmentFolder(est, rootSubfolders);
    }
    return map;
  }, [estabelecimentos, rootSubfolders]);

  if (!canSyncDrive) {
    return (
      <div className="flex justify-center items-center min-h-screen bg-slate-100 p-6">
        <div className="w-full max-w-lg p-8 bg-white rounded-xl shadow-sm border border-slate-200 text-center space-y-4">
          <h1 className="text-2xl font-bold text-slate-900">Acesso Restrito</h1>
          <p className="text-sm text-slate-600">
            Seu perfil não possui permissão para gerenciar pastas de requerimentos e análises no Google Drive.
          </p>
          <Link
            href="/dashboard"
            className="inline-block px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
          >
            Voltar ao Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 py-8 px-4">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header & Drive Connection Banner */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-slate-900">
              Google Drive — Pastas de Requerimentos e Análises
            </h1>
            <p className="text-sm text-slate-600">
              Conecte-se à conta Google para localizar as pastas principais dos estabelecimentos em{' '}
              <strong className="text-slate-800">{rootFolderName}</strong> e criar automaticamente as subpastas{' '}
              <strong className="text-slate-800">Requerimentos</strong> e{' '}
              <strong className="text-slate-800">Análises</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {isSafeDriveUrl(rootFolderUrl) && (
              <a
                href={rootFolderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200"
              >
                Abrir Pasta Principal no Drive
              </a>
            )}
            {isDriveConnected ? (
              <div className="flex items-center gap-2">
                <span className="px-3 py-1.5 text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md">
                  Drive Conectado
                </span>
                <button
                  type="button"
                  onClick={handleScanRoot}
                  disabled={busyAction !== null}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {busyAction === 'scan' ? 'Escaneando...' : 'Escanear Pastas do Drive'}
                </button>
              </div>
            ) : (
              <GoogleDriveButton
                onClick={handleConnectDrive}
                disabled={busyAction !== null}
                label={busyAction === 'connect' ? 'Conectando...' : 'Conectar Google Drive'}
              />
            )}
          </div>
        </div>

        {statusMessage && (
          <div
            role="status"
            className={`p-4 rounded-lg border text-sm ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : statusMessage.type === 'info'
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        {/* Root Folder Configuration */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Pasta Principal dos Estabelecimentos ({rootFolderName})
              </h2>
              <p className="text-xs text-slate-500">
                ID atual: <span className="font-mono">{rootFolderId}</span>
              </p>
            </div>
          </div>

          {isAdmin && (
            <form onSubmit={handleSaveRootConfig} className="flex flex-col sm:flex-row gap-3 pt-1">
              <input
                type="text"
                value={rootInput}
                onChange={(e) => setRootInput(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/..."
                maxLength={500}
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md text-slate-800"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-slate-400 whitespace-nowrap"
              >
                {busyAction === 'save-root' ? 'Salvando...' : 'Salvar Pasta Principal'}
              </button>
            </form>
          )}
        </div>

        {/* Establishments × Drive Folders Table */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Estabelecimentos × Pastas no Drive ({estabelecimentos.length})
              </h2>
              <p className="text-xs text-slate-600">
                Vincule a pasta existente de cada estabelecimento (ex.: <em>SIM 001 - Produtos D&apos;Sítio</em>) ou crie as subpastas{' '}
                <strong>Requerimentos</strong> e <strong>Análises</strong> diretamente dentro dela.
              </p>
            </div>
            <button
              type="button"
              onClick={handleBatchSyncAll}
              disabled={busyAction !== null || estabelecimentos.length === 0}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-md hover:bg-emerald-700 disabled:bg-slate-400 whitespace-nowrap"
            >
              {busyAction === 'batch-est'
                ? 'Processando Lote...'
                : 'Criar Pastas (Requerimentos e Análises) em Todos'}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-semibold text-slate-700">Estabelecimento</th>
                  <th className="py-3 px-4 text-left font-semibold text-slate-700">Pastas no Drive</th>
                  <th className="py-3 px-4 text-left font-semibold text-slate-700">Vincular Link Manual</th>
                  <th className="py-3 px-4 text-right font-semibold text-slate-700">Ações</th>
                </tr>
              </thead>
              <tbody>
                {loadingData ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Carregando estabelecimentos...
                    </td>
                  </tr>
                ) : estabelecimentos.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Nenhum estabelecimento encontrado.
                    </td>
                  </tr>
                ) : (
                  estabelecimentos.map((est) => {
                    const detected = detectedMatchByEstId[est.id] || null;
                    const hasMain = isSafeDriveUrl(est.drive_folder_url);
                    const hasReq = isSafeDriveUrl(est.drive_req_folder_url);
                    const hasAnalises = isSafeDriveUrl(est.drive_analises_folder_url);

                    return (
                      <tr key={est.id} className="border-t border-slate-100 hover:bg-slate-50 align-top">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{est.nome}</div>
                          <div className="text-xs text-slate-500">
                            SIM: {est.numero_sim || 'Não informado'}
                          </div>
                          {!hasMain && detected && (
                            <div className="mt-1 text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded px-2 py-0.5 inline-block">
                              Detectada no Drive: {detected.name}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-2">
                            {hasMain ? (
                              <a
                                href={est.drive_folder_url!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-800 border border-slate-300 rounded hover:bg-slate-200"
                              >
                                Pasta Principal
                              </a>
                            ) : (
                              <span className="text-xs text-slate-400">Sem pasta principal vinculada</span>
                            )}
                            {hasReq && (
                              <a
                                href={est.drive_req_folder_url!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded hover:bg-blue-100"
                              >
                                Requerimentos
                              </a>
                            )}
                            {hasAnalises && (
                              <a
                                href={est.drive_analises_folder_url!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100"
                              >
                                Análises
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={manualLinks[est.id] || ''}
                              onChange={(e) =>
                                setManualLinks((prev) => ({ ...prev, [est.id]: e.target.value }))
                              }
                              placeholder="https://drive.google.com/drive/folders/..."
                              className="w-48 px-2.5 py-1 text-xs border border-slate-300 rounded text-slate-800"
                            />
                            <button
                              type="button"
                              onClick={() => handleLinkManualFolder(est)}
                              disabled={busyAction !== null || !(manualLinks[est.id] || '').trim()}
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-50"
                            >
                              Vincular
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleSyncEstablishmentRow(est)}
                              disabled={busyAction !== null}
                              className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 disabled:bg-slate-400 whitespace-nowrap"
                            >
                              {busyAction === `est-${est.id}` ? 'Criando...' : 'Criar / Sincronizar'}
                            </button>
                            {est.drive_folder_id && (
                              <button
                                type="button"
                                onClick={() => loadExplorerFolder(est.drive_folder_id!, est.nome, false)}
                                disabled={busyAction !== null}
                                className="px-3 py-1 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 whitespace-nowrap"
                              >
                                Explorar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Legacy Supabase Storage -> Google Drive Migration */}
        {legacySupabaseReqs.length > 0 && (
          <div className="bg-amber-50 rounded-xl border border-amber-300 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-amber-950">
                  Laudos com Link Legado do Supabase Storage ({legacySupabaseReqs.length})
                </h2>
                <p className="text-xs text-amber-900">
                  Estas requisições ainda apontam para o Storage do Supabase. Transfira os arquivos para a pasta{' '}
                  <strong>Análises</strong> do Google Drive e substitua automaticamente pelo link do Drive.
                </p>
              </div>
              <button
                type="button"
                onClick={handleMigrateAllSupabase}
                disabled={busyAction !== null}
                className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 rounded-md hover:bg-amber-700 disabled:bg-slate-400 whitespace-nowrap"
              >
                {busyAction === 'batch-mig-supabase'
                  ? 'Migrando para o Drive...'
                  : 'Migrar Todos para o Drive'}
              </button>
            </div>
            <div className="overflow-x-auto bg-white">
              <table className="min-w-full text-sm">
                <thead className="bg-amber-50/70 border-b border-amber-200">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-semibold text-slate-700">Req. Nº</th>
                    <th className="py-2.5 px-4 text-left font-semibold text-slate-700">Estabelecimento</th>
                    <th className="py-2.5 px-4 text-left font-semibold text-slate-700">Link Atual</th>
                    <th className="py-2.5 px-4 text-right font-semibold text-slate-700">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {legacySupabaseReqs.slice(0, 25).map((req) => (
                    <tr key={req.id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-900">#{req.numero ?? req.id}</td>
                      <td className="py-2.5 px-4 text-slate-800">{req.estabelecimento_nome}</td>
                      <td className="py-2.5 px-4 text-xs text-amber-800 truncate max-w-xs">
                        {req.laudo_url}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleMigrateSingleSupabase(req)}
                          disabled={busyAction !== null}
                          className="px-3 py-1 text-xs font-semibold text-white bg-amber-600 rounded hover:bg-amber-700 disabled:bg-slate-400"
                        >
                          {busyAction === `mig-${req.id}` ? 'Migrando...' : 'Migrar para Drive'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Recent Requisitions Drive Sync */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <h2 className="text-lg font-semibold text-slate-900">
              Requisições Recentes — Pastas Individuais, PDFs e Laudos no Drive
            </h2>
            <p className="text-xs text-slate-600">
              Cada requisição mantém seu PDF oficial na subpasta <strong>Requerimentos</strong> e o laudo/imagem na subpasta <strong>Análises</strong>, com acesso direto pelos botões abaixo.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left font-semibold text-slate-700">Req. Nº</th>
                  <th className="py-3 px-4 text-left font-semibold text-slate-700">Estabelecimento / Amostra</th>
                  <th className="py-3 px-4 text-left font-semibold text-slate-700">Arquivos e Pastas no Drive</th>
                  <th className="py-3 px-4 text-right font-semibold text-slate-700">Ações</th>
                </tr>
              </thead>
              <tbody>
                {requisicoes.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Nenhuma requisição recente encontrada.
                    </td>
                  </tr>
                ) : (
                  requisicoes.slice(0, 30).map((req) => (
                    <tr key={req.id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-slate-900">
                        <Link href={`/historico/${req.id}`} className="text-blue-600 hover:underline">
                          #{req.numero ?? req.id}
                        </Link>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{req.estabelecimento_nome}</div>
                        <div className="text-xs text-slate-500">
                          {req.tipo_analise} {req.produto_nome ? `— ${req.produto_nome}` : ''} • {req.status}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-2">
                          {isSafeDriveUrl(req.drive_req_pdf_url) && (
                            <a
                              href={req.drive_req_pdf_url!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 text-xs font-semibold bg-blue-600 text-white rounded hover:bg-blue-700"
                            >
                              PDF Req. (Drive)
                            </a>
                          )}
                          {isSafeDriveUrl(req.drive_req_folder_url) ? (
                            <a
                              href={req.drive_req_folder_url!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded hover:bg-blue-100"
                            >
                              Pasta Requerimentos
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400">Req. pendente</span>
                          )}
                          {isSafeDriveUrl(req.laudo_url) && (
                            <a
                              href={req.laudo_url!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 text-xs font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700"
                            >
                              Laudo (Drive)
                            </a>
                          )}
                          {isSafeDriveUrl(req.drive_analise_folder_url) && (
                            <a
                              href={req.drive_analise_folder_url!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100"
                            >
                              Pasta Análise
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleSyncRequisicaoDrive(req)}
                          disabled={busyAction !== null}
                          className="px-3 py-1 text-xs font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 disabled:bg-slate-400 whitespace-nowrap"
                        >
                          {busyAction === `req-${req.id}` ? 'Enviando...' : 'Criar Pastas + PDF'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* In-App Drive Folder Explorer */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Explorador de Pastas no Google Drive
              </h2>
              {explorerStack.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 mt-1">
                  {explorerStack.map((crumb, idx) => (
                    <React.Fragment key={crumb.id}>
                      {idx > 0 && <span>/</span>}
                      <button
                        type="button"
                        onClick={() => loadExplorerFolder(crumb.id, crumb.name, true)}
                        className="text-blue-600 hover:underline font-medium"
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>

            {currentExplorerFolder && (
              <div className="flex flex-wrap items-center gap-2">
                <form onSubmit={handleCreateSubfolderInExplorer} className="flex gap-1.5">
                  <input
                    type="text"
                    value={newSubfolderName}
                    onChange={(e) => setNewSubfolderName(e.target.value)}
                    placeholder="Nova subpasta..."
                    maxLength={120}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded text-slate-800"
                  />
                  <button
                    type="submit"
                    disabled={busyAction !== null || !newSubfolderName.trim()}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 disabled:bg-slate-400"
                  >
                    + Pasta
                  </button>
                </form>

                <label className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 cursor-pointer">
                  Enviar Arquivo
                  <input
                    type="file"
                    onChange={handleUploadFileToExplorer}
                    className="hidden"
                    disabled={busyAction !== null}
                  />
                </label>
              </div>
            )}
          </div>

          {!currentExplorerFolder ? (
            <div className="py-8 text-center text-sm text-slate-500">
              Conecte o Google Drive ou clique em <strong>Escanear Pastas do Drive</strong> /{' '}
              <strong>Explorar</strong> em um estabelecimento para visualizar pastas e arquivos aqui.
            </div>
          ) : explorerLoading ? (
            <div className="py-8 text-center text-sm text-slate-500">Carregando conteúdo da pasta...</div>
          ) : explorerItems.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              Esta pasta está vazia no momento.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {explorerItems.map((item) => {
                const isFolder = item.mimeType === DRIVE_FOLDER_MIME;
                const safeLink = isFolder ? buildDriveFolderUrl(item.id) : resolveDriveFileUrl(item);

                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {isFolder ? '📁 ' : '📄 '}
                        {item.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {isFolder ? 'Pasta' : 'Arquivo'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isFolder && (
                        <button
                          type="button"
                          onClick={() => loadExplorerFolder(item.id, item.name, true)}
                          className="px-2 py-1 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                        >
                          Abrir
                        </button>
                      )}
                      {safeLink && (
                        <a
                          href={safeLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100"
                        >
                          Drive
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleTrashExplorerItem(item)}
                        disabled={busyAction !== null}
                        className="px-2 py-1 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100 disabled:opacity-50"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Modal for Drive Mutations */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">{confirmDialog.title}</h3>
            <p className="text-sm text-slate-600">{confirmDialog.description}</p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  await action();
                }}
                className={`px-4 py-2 text-sm font-semibold text-white rounded-md ${
                  confirmDialog.danger
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
