// app/(app)/historico/ListaHistorico.tsx
'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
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
  DEFAULT_DRIVE_ROOT_FOLDER_ID,
  DriveApiError,
  ensureEstablishmentDriveStructure,
  ensureRequisicaoDriveFolders,
  extractDriveFolderId,
  fetchLegacyStorageFileBlob,
  isSafeDriveUrl,
  isSupabaseStorageUrl,
  resolveDriveFileUrl,
  uploadBlobToDriveFolder,
} from '@/lib/googleDrive';
import {
  deleteLaudoAndChunks,
  downloadLaudoFileFromFirestore,
  formatFileSizeLabel,
  MAX_LAUDO_DRIVE_BYTES,
} from '@/lib/laudoStorage';
import { useAuth } from '@/components/FirebaseProvider';
import GoogleDriveButton from '@/components/GoogleDriveButton';

export type RequisicaoCompleta = {
  id: string;
  numero: number;
  tipo_analise: string;
  data_coleta: string | null;
  status: string;
  laudo_url: string | null;
  laudo_nome?: string | null;
  has_laudo_arquivo?: boolean;
  drive_req_folder_id?: string | null;
  drive_req_folder_url?: string | null;
  drive_req_pdf_id?: string | null;
  drive_req_pdf_url?: string | null;
  drive_req_pdf_nome?: string | null;
  drive_analise_folder_id?: string | null;
  drive_analise_folder_url?: string | null;
  drive_laudo_file_id?: string | null;
  estabelecimento_id?: string;
  estabelecimento_nome: string;
  estabelecimento_numero_sim?: string | null;
  produto_nome: string | null;
  ownerId: string;
};

const statusStyles: { [key: string]: string } = {
  'Pendente': 'text-yellow-600 bg-yellow-100',
  'Conforme': 'text-green-600 bg-green-100',
  'Não Conforme': 'text-red-600 bg-red-100',
};

export default function ListaHistorico() {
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
  const [todasRequisicoes, setTodasRequisicoes] = useState<RequisicaoCompleta[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('Todos');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentRequisicao, setCurrentRequisicao] = useState<RequisicaoCompleta | null>(null);
  const [novoStatus, setNovoStatus] = useState('');
  const [laudoUrlInput, setLaudoUrlInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    if (!isAuthReady || !user) return;

    const q = canGlobalRead
      ? query(collection(db, 'requisicoes'))
      : query(collection(db, 'requisicoes'), where('ownerId', '==', user.uid));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs
          .map((docSnap) => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<RequisicaoCompleta, 'id'>),
          }))
          .sort((a, b) => (Number(b.numero) || 0) - (Number(a.numero) || 0));
        setTodasRequisicoes(list);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'requisicoes');
      }
    );

    return () => unsubscribe();
  }, [isAuthReady, user, canGlobalRead]);

  const requisicoes = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return todasRequisicoes.filter((req) => {
      if (statusFilter !== 'Todos' && req.status !== statusFilter) return false;
      if (term && !(req.estabelecimento_nome || '').toLowerCase().includes(term)) return false;
      return true;
    });
  }, [todasRequisicoes, searchTerm, statusFilter]);

  const handleDelete = async (req: RequisicaoCompleta) => {
    if (window.confirm(`Tem certeza que deseja excluir a Requisição Nº ${req.numero}?`)) {
      try {
        await deleteDoc(doc(db, 'requisicoes', req.id));
        if (req.has_laudo_arquivo && user) {
          await deleteLaudoAndChunks({
            requisicaoId: req.id,
            canGlobalRead,
            currentUid: user.uid,
          });
        }
        setMessage('Requisição excluída com sucesso.');
      } catch (error: unknown) {
        try {
          handleFirestoreError(error, OperationType.DELETE, `requisicoes/${req.id}`);
        } catch (wrapped) {
          setMessage(`Erro ao excluir: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
        }
      }
    }
  };

  const handleOpenModal = (req: RequisicaoCompleta) => {
    setCurrentRequisicao(req);
    setNovoStatus(req.status || 'Pendente');
    setLaudoUrlInput(req.laudo_url || '');
    setSelectedFile(null);
    setModalError('');
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setUploading(false);
    setModalError('');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
      setModalError('');
    }
  };

  const ensureDriveFoldersForReq = async (reqItem: RequisicaoCompleta) => {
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

    const estId = reqItem.estabelecimento_id || '';
    const estSnap = estId ? await getDoc(doc(db, 'estabelecimentos', estId)).catch(() => null) : null;
    const estData = estSnap?.exists() ? estSnap.data() : null;

    const estFolders = await ensureEstablishmentDriveStructure(
      token,
      {
        id: estId || reqItem.id,
        nome: reqItem.estabelecimento_nome,
        numero_sim: (estData?.numero_sim as string | null) ?? reqItem.estabelecimento_numero_sim,
        drive_folder_id: (estData?.drive_folder_id as string | null) || null,
        drive_folder_url: (estData?.drive_folder_url as string | null) || null,
      },
      rootFolderId
    );

    if (
      estSnap?.exists() &&
      estId &&
      (estData?.drive_folder_id !== estFolders.drive_folder_id ||
        estData?.drive_req_folder_id !== estFolders.drive_req_folder_id ||
        estData?.drive_analises_folder_id !== estFolders.drive_analises_folder_id)
    ) {
      await updateDoc(doc(db, 'estabelecimentos', estId), {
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

    return { token, reqFolders };
  };

  const handleMigrateModalSupabaseToDrive = async () => {
    if (!currentRequisicao || !isSupabaseStorageUrl(currentRequisicao.laudo_url)) return;
    setUploading(true);
    setModalError('');
    try {
      const { blob, filename, contentType } = await fetchLegacyStorageFileBlob(
        currentRequisicao.laudo_url!,
        `laudo_req_${currentRequisicao.numero ?? currentRequisicao.id}`
      );
      const { token, reqFolders } = await ensureDriveFoldersForReq(currentRequisicao);
      const uploaded = await uploadBlobToDriveFolder(
        token,
        reqFolders.drive_analise_folder_id,
        filename,
        blob,
        contentType
      );
      const driveUrl = resolveDriveFileUrl(uploaded);
      const laudoNome = sanitizeText(uploaded.name, 255);

      await updateDoc(doc(db, 'requisicoes', currentRequisicao.id), {
        laudo_url: driveUrl,
        laudo_nome: laudoNome,
        drive_laudo_file_id: uploaded.id,
        drive_req_folder_id: reqFolders.drive_req_folder_id,
        drive_req_folder_url: reqFolders.drive_req_folder_url,
        drive_analise_folder_id: reqFolders.drive_analise_folder_id,
        drive_analise_folder_url: reqFolders.drive_analise_folder_url,
        updated_at: serverTimestamp(),
      });

      setLaudoUrlInput(driveUrl);
      setCurrentRequisicao({
        ...currentRequisicao,
        laudo_url: driveUrl,
        laudo_nome: laudoNome,
        drive_laudo_file_id: uploaded.id,
        ...reqFolders,
      });
      setMessage(
        `Laudo da Req. Nº ${currentRequisicao.numero} transferido para o Google Drive com sucesso!`
      );
    } catch (err: unknown) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        clearDriveToken();
      }
      setModalError(
        err instanceof DriveApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : getFriendlyFirestoreErrorMessage(err)
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadLaudo = async (req: RequisicaoCompleta) => {
    if (req.has_laudo_arquivo && user) {
      try {
        const ok = await downloadLaudoFileFromFirestore({
          requisicaoId: req.id,
          canGlobalRead,
          currentUid: user.uid,
          fallbackNumero: req.numero,
        });
        if (!ok) {
          setMessage('Arquivo do laudo não encontrado no banco.');
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `laudos/${req.id}`);
      }
    }
  };

  const handleSaveLaudo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentRequisicao || !user) return;

    setUploading(true);
    setMessage('');
    setModalError('');

    try {
      const hasArquivo = Boolean(currentRequisicao.has_laudo_arquivo);
      let laudoNome = currentRequisicao.laudo_nome || null;
      let finalUrl = sanitizeText(laudoUrlInput, 2000);
      let driveLaudoFileId = currentRequisicao.drive_laudo_file_id || null;
      let folderPatch: {
        drive_req_folder_id?: string;
        drive_req_folder_url?: string;
        drive_analise_folder_id?: string;
        drive_analise_folder_url?: string;
      } = {};

      if (selectedFile) {
        if (selectedFile.size > MAX_LAUDO_DRIVE_BYTES) {
          setModalError(
            `Arquivo muito grande (${formatFileSizeLabel(
              selectedFile.size
            )}). O limite máximo é 25 MB para envio ao Google Drive.`
          );
          setUploading(false);
          return;
        }

        const { token, reqFolders } = await ensureDriveFoldersForReq(currentRequisicao);
        const uploaded = await uploadBlobToDriveFolder(
          token,
          reqFolders.drive_analise_folder_id,
          selectedFile.name,
          selectedFile,
          selectedFile.type
        );
        const driveFileUrl = resolveDriveFileUrl(uploaded);
        finalUrl = sanitizeText(driveFileUrl, 2000);
        laudoNome = sanitizeText(uploaded.name, 255);
        driveLaudoFileId = uploaded.id;
        folderPatch = reqFolders;
      } else if (finalUrl && isSupabaseStorageUrl(finalUrl)) {
        setModalError(
          'Links do Storage do Supabase não são aceitos como destino final. Use o botão "Transferir do Supabase para o Drive" acima ou anexe o arquivo para salvá-lo no Google Drive.'
        );
        setUploading(false);
        return;
      }

      const isTerminalLocked =
        !isAdmin &&
        (currentRequisicao.status === 'Conforme' || currentRequisicao.status === 'Não Conforme');

      await updateDoc(doc(db, 'requisicoes', currentRequisicao.id), {
        status: isTerminalLocked ? currentRequisicao.status : novoStatus,
        laudo_url: finalUrl,
        laudo_nome: laudoNome,
        has_laudo_arquivo: hasArquivo,
        drive_laudo_file_id: driveLaudoFileId,
        ...folderPatch,
        updated_at: serverTimestamp(),
      });

      setMessage('Status e laudo salvos na pasta do Google Drive com sucesso!');
      handleCloseModal();
    } catch (error: unknown) {
      if (error instanceof DriveApiError && error.code === 'TOKEN_EXPIRED') {
        clearDriveToken();
      }
      if (error instanceof DriveApiError) {
        setModalError(error.message);
      } else {
        try {
          handleFirestoreError(error, OperationType.UPDATE, `requisicoes/${currentRequisicao.id}`);
        } catch (wrapped) {
          setModalError(
            `Erro: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`
          );
        }
      }
    } finally {
      setUploading(false);
    }
  };

  const canChangeStatus =
    !currentRequisicao ||
    isAdmin ||
    currentRequisicao.status === 'Pendente';

  return (
    <div>
      <div className="flex flex-col md:flex-row justify-between items-center mb-4 p-4 bg-gray-50 rounded-lg border gap-4">
        <div className="flex-grow w-full">
          <label htmlFor="search" className="block text-sm font-medium text-gray-700">Buscar por Estabelecimento</label>
          <input
            type="text"
            id="search"
            placeholder="Digite o nome..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800"
          />
        </div>
        <div className="w-full md:w-48">
          <label htmlFor="status" className="block text-sm font-medium text-gray-700">Filtrar por Status</label>
          <select
            id="status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full mt-1 p-2 bg-white border border-gray-300 rounded-md text-gray-800"
          >
            <option value="Todos">Todos</option>
            <option value="Pendente">Pendente</option>
            <option value="Conforme">Conforme</option>
            <option value="Não Conforme">Não Conforme</option>
          </select>
        </div>
      </div>

      {message && <p className="text-center text-sm text-gray-600 mb-4">{message}</p>}

      <div className="overflow-x-auto border rounded-lg">
        <table className="min-w-full bg-white">
          <thead className="bg-gray-100">
            <tr>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Req. Nº</th>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Estabelecimento</th>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Tipo / Produto</th>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Data da Coleta</th>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Status</th>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-gray-500">
                  Carregando...
                </td>
              </tr>
            ) : requisicoes.length > 0 ? (
              requisicoes.map((req) => (
                <tr key={req.id} className="border-t hover:bg-gray-50">
                  <td className="py-3 px-4 text-gray-800 font-mono">{req.numero ?? req.id}</td>
                  <td className="py-3 px-4 text-gray-800">{req.estabelecimento_nome || 'N/A'}</td>
                  <td className="py-3 px-4 text-gray-800">
                    <div>{req.tipo_analise}</div>
                    <div className="text-xs text-gray-500 font-mono">
                      {req.produto_nome || 'N/A'}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-gray-800">
                    {req.data_coleta ? formatFirestoreDate(req.data_coleta) : 'N/A'}
                  </td>
                  <td className="py-3 px-4">
                    <span className={`px-2 py-1 text-xs font-medium rounded-full ${statusStyles[req.status] || 'text-gray-600 bg-gray-100'}`}>
                      {req.status}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/historico/${req.id}`} className="px-3 py-1 text-sm text-white bg-blue-500 rounded-md hover:bg-blue-600">
                        Ver
                      </Link>
                      {canEditLaudo && (
                        <button
                          onClick={() => handleOpenModal(req)}
                          className="px-3 py-1 text-sm text-white bg-green-600 rounded-md hover:bg-green-700"
                        >
                          Laudo
                        </button>
                      )}
                      {isSafeDriveUrl(req.drive_req_pdf_url) ? (
                        <a
                          href={req.drive_req_pdf_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded hover:bg-blue-100"
                        >
                          PDF Req.
                        </a>
                      ) : isSafeDriveUrl(req.drive_req_folder_url) ? (
                        <a
                          href={req.drive_req_folder_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded hover:bg-blue-100"
                        >
                          Pasta Req.
                        </a>
                      ) : null}
                      {isSafeDriveUrl(req.laudo_url) ? (
                        <a
                          href={req.laudo_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100"
                        >
                          Laudo (Drive)
                        </a>
                      ) : isSupabaseStorageUrl(req.laudo_url) ? (
                        <Link
                          href={`/historico/${req.id}`}
                          className="px-2 py-1 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-300 rounded hover:bg-amber-100"
                          title="Link legado do Supabase Storage — clique para migrar para o Drive"
                        >
                          Migrar p/ Drive
                        </Link>
                      ) : isSafeDriveUrl(req.drive_analise_folder_url) ? (
                        <a
                          href={req.drive_analise_folder_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100"
                        >
                          Pasta Análise
                        </a>
                      ) : null}
                      {(isAdmin || (permissions.criar_requisicoes && req.ownerId === user?.uid)) && (
                        <button
                          onClick={() => handleDelete(req)}
                          className="px-3 py-1 text-sm text-white bg-red-500 rounded-md hover:bg-red-600"
                        >
                          Excluir
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="py-10 text-center text-gray-500">
                  Nenhuma requisição encontrada para os filtros aplicados.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {isModalOpen && currentRequisicao && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg">
            <form onSubmit={handleSaveLaudo}>
              <div className="p-4 border-b">
                <h2 className="text-xl font-semibold">Gerenciar Laudo - Requisição Nº {currentRequisicao.numero ?? currentRequisicao.id}</h2>
              </div>
              <div className="p-6 space-y-4">
                <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-md p-3">
                  <div className="text-xs text-slate-600">
                    Os arquivos de laudo são salvos na pasta <strong>Análises</strong> do Google Drive e vinculados aqui.
                  </div>
                  {!isDriveConnected ? (
                    <GoogleDriveButton
                      compact
                      disabled={uploading}
                      label="Conectar Drive"
                      onClick={() =>
                        connectGoogleDrive().catch((err) =>
                          setModalError(err instanceof Error ? err.message : String(err))
                        )
                      }
                    />
                  ) : (
                    <span className="px-2 py-1 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                      Drive Conectado
                    </span>
                  )}
                </div>

                {isSupabaseStorageUrl(currentRequisicao.laudo_url) && (
                  <div className="p-3 rounded-md border border-amber-300 bg-amber-50 space-y-2">
                    <p className="text-xs text-amber-900">
                      Este laudo ainda aponta para o <strong>Storage do Supabase</strong>. Transfira para a pasta <strong>Análises</strong> do Google Drive para atualizar o link.
                    </p>
                    <button
                      type="button"
                      onClick={handleMigrateModalSupabaseToDrive}
                      disabled={uploading}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 rounded hover:bg-amber-700 disabled:bg-slate-400"
                    >
                      {uploading ? 'Transferindo...' : 'Transferir do Supabase para o Drive'}
                    </button>
                  </div>
                )}

                <div>
                  <label htmlFor="status" className="block text-sm font-medium text-gray-700">Status da Análise</label>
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
                  {!canChangeStatus && (
                    <p className="text-xs text-gray-500 mt-1">Status já finalizado. Apenas administradores podem alterá-lo.</p>
                  )}
                </div>
                <div>
                  <label htmlFor="laudoFile" className="block text-sm font-medium text-gray-700">
                    Anexar Laudo na Pasta Análises do Drive (PDF, JPG, PNG — até 25 MB)
                  </label>
                  <input
                    id="laudoFile"
                    type="file"
                    onChange={handleFileChange}
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="w-full mt-1 text-sm text-gray-700 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200"
                  />
                  {selectedFile && (
                    <p className="text-xs text-gray-500 mt-1">
                      Arquivo selecionado: {selectedFile.name} ({formatFileSizeLabel(selectedFile.size)})
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="laudoUrl" className="block text-sm font-medium text-gray-700">Link do Laudo no Google Drive</label>
                  <input
                    id="laudoUrl"
                    type="url"
                    maxLength={2000}
                    placeholder="https://drive.google.com/file/d/..."
                    value={laudoUrlInput}
                    onChange={(e) => setLaudoUrlInput(e.target.value)}
                    className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800"
                  />
                </div>
                {currentRequisicao.has_laudo_arquivo && !selectedFile && !isSafeDriveUrl(currentRequisicao.laudo_url) && (
                  <div>
                    <p className="text-sm font-medium text-gray-700">Arquivo Anexado (Legado):</p>
                    <button
                      type="button"
                      onClick={() => handleDownloadLaudo(currentRequisicao)}
                      className="text-sm text-blue-600 hover:underline"
                    >
                      Baixar {currentRequisicao.laudo_nome || 'laudo'}
                    </button>
                  </div>
                )}
                {currentRequisicao.laudo_url && (
                  <div>
                    <p className="text-sm font-medium text-gray-700">
                      {isSafeDriveUrl(currentRequisicao.laudo_url) ? 'Link no Google Drive:' : 'Link Atual:'}
                    </p>
                    <a
                      href={currentRequisicao.laudo_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-blue-600 hover:underline break-all"
                    >
                      {currentRequisicao.laudo_url}
                    </a>
                  </div>
                )}
                {modalError && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">
                    {modalError}
                  </p>
                )}
              </div>
              <div className="p-4 border-t flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-4 py-2 text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="px-4 py-2 text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400"
                >
                  {uploading ? 'Salvando no Drive...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}