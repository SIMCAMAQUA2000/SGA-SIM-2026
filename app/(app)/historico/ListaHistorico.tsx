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
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  fileToDataUrl,
  formatFirestoreDate,
  handleFirestoreError,
  OperationType,
  sanitizeText,
} from '@/lib/firebase';
import { isSafeDriveUrl } from '@/lib/googleDrive';
import { useAuth } from '@/components/FirebaseProvider';

export type RequisicaoCompleta = {
  id: string;
  numero: number;
  tipo_analise: string;
  data_coleta: string | null;
  status: string;
  laudo_url: string | null;
  laudo_nome?: string | null;
  has_laudo_arquivo?: boolean;
  drive_req_folder_url?: string | null;
  drive_analise_folder_url?: string | null;
  estabelecimento_nome: string;
  produto_nome: string | null;
  ownerId: string;
};

const statusStyles: { [key: string]: string } = {
  'Pendente': 'text-yellow-600 bg-yellow-100',
  'Conforme': 'text-green-600 bg-green-100',
  'Não Conforme': 'text-red-600 bg-red-100',
};

const MAX_LAUDO_BYTES = 650 * 1024;

export default function ListaHistorico() {
  const { user, isAuthReady, isAdmin, canGlobalRead, permissions } = useAuth();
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
        if (req.has_laudo_arquivo) {
          await deleteDoc(doc(db, 'laudos', req.id)).catch(() => {});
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
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setUploading(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
    }
  };

  const handleDownloadLaudo = async (req: RequisicaoCompleta) => {
    if (req.has_laudo_arquivo) {
      try {
        const snap = await getDoc(doc(db, 'laudos', req.id));
        if (snap.exists()) {
          const data = snap.data();
          const a = document.createElement('a');
          a.href = String(data.data_url);
          a.download = String(data.nome || `laudo_req_${req.numero}`);
          a.click();
          return;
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

    try {
      let hasArquivo = Boolean(currentRequisicao.has_laudo_arquivo);
      let laudoNome = currentRequisicao.laudo_nome || null;

      if (selectedFile) {
        if (selectedFile.size > MAX_LAUDO_BYTES) {
          setMessage('Arquivo muito grande (máximo 650 KB). Use um arquivo menor ou informe um link externo.');
          setUploading(false);
          return;
        }
        const dataUrl = await fileToDataUrl(selectedFile);
        const laudoRef = doc(db, 'laudos', currentRequisicao.id);
        const existingLaudo = await getDoc(laudoRef);
        const nomeSanitizado = selectedFile.name.slice(0, 255);
        const contentType = (selectedFile.type || 'application/octet-stream').slice(0, 100);

        if (existingLaudo.exists()) {
          await updateDoc(laudoRef, {
            nome: nomeSanitizado,
            content_type: contentType,
            data_url: dataUrl,
            updated_at: serverTimestamp(),
          });
        } else {
          await setDoc(laudoRef, {
            requisicao_id: currentRequisicao.id,
            nome: nomeSanitizado,
            content_type: contentType,
            data_url: dataUrl,
            ownerId: currentRequisicao.ownerId || user.uid,
            created_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          });
        }

        hasArquivo = true;
        laudoNome = nomeSanitizado;
      }

      const isTerminalLocked =
        !isAdmin &&
        (currentRequisicao.status === 'Conforme' || currentRequisicao.status === 'Não Conforme');

      await updateDoc(doc(db, 'requisicoes', currentRequisicao.id), {
        status: isTerminalLocked ? currentRequisicao.status : novoStatus,
        laudo_url: sanitizeText(laudoUrlInput, 2000),
        laudo_nome: laudoNome,
        has_laudo_arquivo: hasArquivo,
        updated_at: serverTimestamp(),
      });

      setMessage('Status e laudo atualizados com sucesso!');
      handleCloseModal();
    } catch (error: unknown) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `requisicoes/${currentRequisicao.id}`);
      } catch (wrapped) {
        setMessage(`Erro: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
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
                      {isSafeDriveUrl(req.drive_req_folder_url) && (
                        <a
                          href={req.drive_req_folder_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded hover:bg-blue-100"
                        >
                          Drive Req.
                        </a>
                      )}
                      {isSafeDriveUrl(req.drive_analise_folder_url) && (
                        <a
                          href={req.drive_analise_folder_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100"
                        >
                          Drive Análise
                        </a>
                      )}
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
                  <label htmlFor="laudoFile" className="block text-sm font-medium text-gray-700">Anexar Laudo (PDF, JPG, PNG — até 650 KB)</label>
                  <input
                    id="laudoFile"
                    type="file"
                    onChange={handleFileChange}
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="w-full mt-1 text-sm text-gray-700 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200"
                  />
                  {selectedFile && <p className="text-xs text-gray-500 mt-1">Arquivo selecionado: {selectedFile.name}</p>}
                </div>
                <div>
                  <label htmlFor="laudoUrl" className="block text-sm font-medium text-gray-700">Link externo do Laudo (Opcional)</label>
                  <input
                    id="laudoUrl"
                    type="url"
                    maxLength={2000}
                    placeholder="https://..."
                    value={laudoUrlInput}
                    onChange={(e) => setLaudoUrlInput(e.target.value)}
                    className="w-full mt-1 p-2 border border-gray-300 rounded-md text-gray-800"
                  />
                </div>
                {currentRequisicao.has_laudo_arquivo && !selectedFile && (
                  <div>
                    <p className="text-sm font-medium text-gray-700">Arquivo Anexado:</p>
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
                    <p className="text-sm font-medium text-gray-700">Link Atual:</p>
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
                  {uploading ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}