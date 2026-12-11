// app/(app)/estabelecimentos/gerenciar/GerenciadorEstabelecimentos.tsx

'use client';

import { useState } from 'react';
import { deleteDoc, doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  db,
  getFriendlyFirestoreErrorMessage,
  handleFirestoreError,
  OperationType,
  sanitizeRequiredText,
  sanitizeText,
} from '@/lib/firebase';
import {
  buildDriveFolderUrl,
  DEFAULT_DRIVE_ROOT_FOLDER_ID,
  DriveApiError,
  ensureEstablishmentDriveStructure,
  extractDriveFolderId,
  isSafeDriveUrl,
} from '@/lib/googleDrive';
import type { Estabelecimento } from './page';
import { useAuth } from '@/components/FirebaseProvider';
import GerenciadorProdutos from '../../produtos/GerenciadorProdutos';
import GerenciadorParametrosAgua from '../../produtos/GerenciadorParametrosAgua';

interface GerenciadorProps {
  estabelecimentosIniciais: Estabelecimento[];
}

export default function GerenciadorEstabelecimentos({ estabelecimentosIniciais }: GerenciadorProps) {
  const { isAdmin, permissions, driveAccessToken, connectGoogleDrive, clearDriveToken } = useAuth();
  const canManage = isAdmin || permissions.gerenciar_cadastros;
  const canSyncDrive =
    canManage || permissions.criar_requisicoes || permissions.editar_laudos_status;
  const estabelecimentos = estabelecimentosIniciais;
  const [message, setMessage] = useState('');
  const [activeTab, setActiveTab] = useState<'estabelecimentos' | 'produtos' | 'parametros'>('estabelecimentos');

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [currentEstab, setCurrentEstab] = useState<Estabelecimento | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncingDriveId, setSyncingDriveId] = useState<string | null>(null);

  const [nome, setNome] = useState('');
  const [cnpjCpf, setCnpjCpf] = useState('');
  const [numeroSim, setNumeroSim] = useState('');
  const [endereco, setEndereco] = useState('');
  const [emailLaudo, setEmailLaudo] = useState('');
  const [emailCobranca, setEmailCobranca] = useState('');
  const [driveFolderInput, setDriveFolderInput] = useState('');

  const handleDelete = async (id: string, nomeEstab: string) => {
    if (window.confirm(`Tem certeza que deseja excluir o estabelecimento "${nomeEstab}"? Esta ação não pode ser desfeita.`)) {
      try {
        await deleteDoc(doc(db, 'estabelecimentos', id));
        setMessage('Estabelecimento excluído com sucesso.');
      } catch (error: unknown) {
        try {
          handleFirestoreError(error, OperationType.DELETE, `estabelecimentos/${id}`);
        } catch (wrapped) {
          setMessage(`Erro ao excluir: ${getFriendlyFirestoreErrorMessage(wrapped)}`);
        }
      }
    }
  };

  const handleOpenEditModal = (est: Estabelecimento) => {
    setCurrentEstab(est);
    setNome(est.nome);
    setCnpjCpf(est.cnpj_cpf || '');
    setNumeroSim(est.numero_sim || '');
    setEndereco(est.endereco || '');
    setEmailLaudo(est.email_laudo || '');
    setEmailCobranca(est.email_cobranca || '');
    setDriveFolderInput(est.drive_folder_url || est.drive_folder_id || '');
    setIsEditModalOpen(true);
  };

  const handleCloseEditModal = () => {
    setIsEditModalOpen(false);
    setCurrentEstab(null);
    setSaving(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEstab) return;

    const trimmedDriveInput = driveFolderInput.trim();
    let parsedDriveId: string | null = null;
    let parsedDriveUrl: string | null = null;

    if (trimmedDriveInput) {
      parsedDriveId = extractDriveFolderId(trimmedDriveInput);
      if (!parsedDriveId) {
        setMessage('Link ou ID da pasta do Google Drive inválido. Use um link https://drive.google.com/drive/folders/... válido.');
        return;
      }
      parsedDriveUrl = buildDriveFolderUrl(parsedDriveId);
    }

    setSaving(true);
    try {
      const folderChanged = parsedDriveId !== (currentEstab.drive_folder_id || null);
      const updatedFields: Record<string, unknown> = {
        nome: sanitizeRequiredText(nome, 200),
        cnpj_cpf: sanitizeText(cnpjCpf, 30),
        numero_sim: sanitizeText(numeroSim, 50),
        endereco: sanitizeText(endereco, 300),
        email_laudo: sanitizeText(emailLaudo, 200),
        email_cobranca: sanitizeText(emailCobranca, 200),
        drive_folder_id: parsedDriveId,
        drive_folder_url: parsedDriveUrl,
      };

      if (folderChanged) {
        updatedFields.drive_req_folder_id = null;
        updatedFields.drive_req_folder_url = null;
        updatedFields.drive_analises_folder_id = null;
        updatedFields.drive_analises_folder_url = null;
      }

      await updateDoc(doc(db, 'estabelecimentos', currentEstab.id), {
        ...updatedFields,
        updated_at: serverTimestamp(),
      });

      setMessage('Estabelecimento atualizado com sucesso.');
      handleCloseEditModal();
    } catch (error: unknown) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `estabelecimentos/${currentEstab.id}`);
      } catch (wrapped) {
        setMessage(`Erro ao atualizar: ${getFriendlyFirestoreErrorMessage(wrapped)}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSyncDriveFolders = async (est: Estabelecimento) => {
    setSyncingDriveId(est.id);
    setMessage('');
    try {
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

      const result = await ensureEstablishmentDriveStructure(token, est, rootFolderId);

      await updateDoc(doc(db, 'estabelecimentos', est.id), {
        drive_folder_id: result.drive_folder_id,
        drive_folder_url: result.drive_folder_url,
        drive_req_folder_id: result.drive_req_folder_id,
        drive_req_folder_url: result.drive_req_folder_url,
        drive_analises_folder_id: result.drive_analises_folder_id,
        drive_analises_folder_url: result.drive_analises_folder_url,
        updated_at: serverTimestamp(),
      });

      setMessage(
        `Pastas "Requerimentos" e "Análises" prontas no Google Drive dentro de "${result.mainFolderName}".`
      );
    } catch (err: unknown) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        clearDriveToken();
      }
      setMessage(
        `Erro ao sincronizar Drive: ${
          err instanceof DriveApiError
            ? err.message
            : getFriendlyFirestoreErrorMessage(err)
        }`
      );
    } finally {
      setSyncingDriveId(null);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex space-x-2">
          <button onClick={() => setActiveTab('estabelecimentos')} className={`px-3 py-1 rounded-md ${activeTab === 'estabelecimentos' ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}>
            Estabelecimentos
          </button>
          <button onClick={() => setActiveTab('produtos')} className={`px-3 py-1 rounded-md ${activeTab === 'produtos' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}>
            Gerenciar Produtos
          </button>
          <button onClick={() => setActiveTab('parametros')} className={`px-3 py-1 rounded-md ${activeTab === 'parametros' ? 'bg-cyan-600 text-white' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}>
            Parâmetros Água
          </button>
        </div>
        {message && <p className="text-sm text-gray-700">{message}</p>}
      </div>

      {activeTab === 'produtos' && (
        <div className="mb-6">
          <GerenciadorProdutos estabelecimentos={estabelecimentos} />
        </div>
      )}

      {activeTab === 'parametros' && (
        <div className="mb-6">
          <GerenciadorParametrosAgua />
        </div>
      )}

      {/* Lista de Estabelecimentos */}
      <div className="overflow-x-auto border rounded-lg">
        <table className="min-w-full bg-white">
          <thead className="bg-gray-100">
            <tr>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Nome</th>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Nº SIM</th>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Pastas Google Drive</th>
              <th className="py-3 px-4 text-left text-gray-600 font-semibold">Ações</th>
            </tr>
          </thead>
          <tbody>
            {estabelecimentos.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-gray-500">
                  Nenhum estabelecimento cadastrado.
                </td>
              </tr>
            ) : (
              estabelecimentos.map((est) => (
                <tr key={est.id} className="border-t hover:bg-gray-50">
                  <td className="py-3 px-4 text-gray-800">{est.nome}</td>
                  <td className="py-3 px-4 text-gray-800">{est.numero_sim}</td>
                  <td className="py-3 px-4">
                    <div className="flex flex-wrap gap-1.5">
                      {isSafeDriveUrl(est.drive_folder_url) && (
                        <a
                          href={est.drive_folder_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-800 border border-slate-300 rounded hover:bg-slate-200"
                        >
                          Principal
                        </a>
                      )}
                      {isSafeDriveUrl(est.drive_req_folder_url) && (
                        <a
                          href={est.drive_req_folder_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-0.5 text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 rounded hover:bg-blue-100"
                        >
                          Requerimentos
                        </a>
                      )}
                      {isSafeDriveUrl(est.drive_analises_folder_url) && (
                        <a
                          href={est.drive_analises_folder_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-0.5 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100"
                        >
                          Análises
                        </a>
                      )}
                      {!isSafeDriveUrl(est.drive_folder_url) &&
                        !isSafeDriveUrl(est.drive_req_folder_url) &&
                        !isSafeDriveUrl(est.drive_analises_folder_url) && (
                          <span className="text-xs text-gray-400">Não vinculado</span>
                        )}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex flex-wrap gap-2">
                      {canSyncDrive && (
                        <button
                          type="button"
                          onClick={() => handleSyncDriveFolders(est)}
                          disabled={syncingDriveId === est.id}
                          className="px-3 py-1 text-sm text-white bg-emerald-600 rounded-md hover:bg-emerald-700 disabled:bg-gray-400"
                        >
                          {syncingDriveId === est.id ? 'Criando...' : 'Pastas Drive'}
                        </button>
                      )}
                      {canManage ? (
                        <>
                          <button
                            onClick={() => handleOpenEditModal(est)}
                            className="px-3 py-1 text-sm text-white bg-blue-500 rounded-md hover:bg-blue-600"
                          >
                            Editar
                          </button>
                          <button
                            onClick={() => handleDelete(est.id, est.nome)}
                            className="px-3 py-1 text-sm text-white bg-red-500 rounded-md hover:bg-red-600"
                          >
                            Excluir
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-gray-500 self-center">Somente visualização</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {isEditModalOpen && currentEstab && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl">
            <form onSubmit={handleSaveEdit}>
              <div className="p-4 border-b">
                <h2 className="text-xl font-semibold">Editar Estabelecimento</h2>
              </div>
              <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto">
                <div>
                  <label htmlFor="nome" className="block text-sm font-medium text-gray-700">Nome do Estabelecimento</label>
                  <input id="nome" type="text" maxLength={200} value={nome} onChange={(e) => setNome(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md text-gray-800" required />
                </div>
                <div>
                  <label htmlFor="cnpjCpf" className="block text-sm font-medium text-gray-700">CNPJ/CPF</label>
                  <input id="cnpjCpf" type="text" maxLength={30} value={cnpjCpf} onChange={(e) => setCnpjCpf(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md text-gray-800" />
                </div>
                <div>
                  <label htmlFor="numeroSim" className="block text-sm font-medium text-gray-700">Nº SIM</label>
                  <input id="numeroSim" type="text" maxLength={50} value={numeroSim} onChange={(e) => setNumeroSim(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md text-gray-800" />
                </div>
                <div>
                  <label htmlFor="endereco" className="block text-sm font-medium text-gray-700">Endereço</label>
                  <input id="endereco" type="text" maxLength={300} value={endereco} onChange={(e) => setEndereco(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md text-gray-800" />
                </div>
                <div>
                  <label htmlFor="emailLaudo" className="block text-sm font-medium text-gray-700">Email para Laudo</label>
                  <input id="emailLaudo" type="email" maxLength={200} value={emailLaudo} onChange={(e) => setEmailLaudo(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md text-gray-800" />
                </div>
                <div>
                  <label htmlFor="emailCobranca" className="block text-sm font-medium text-gray-700">Email para Cobrança (Opcional)</label>
                  <input id="emailCobranca" type="email" maxLength={200} value={emailCobranca} onChange={(e) => setEmailCobranca(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md text-gray-800" />
                </div>
                <div>
                  <label htmlFor="driveFolderInput" className="block text-sm font-medium text-gray-700">
                    Link ou ID da Pasta Principal no Google Drive (Opcional)
                  </label>
                  <input
                    id="driveFolderInput"
                    type="text"
                    maxLength={500}
                    placeholder="https://drive.google.com/drive/folders/..."
                    value={driveFolderInput}
                    onChange={(e) => setDriveFolderInput(e.target.value)}
                    className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md text-gray-800"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Após vincular, clique em &ldquo;Pastas Drive&rdquo; na listagem para criar automaticamente as subpastas Requerimentos e Análises dentro dela.
                  </p>
                </div>
              </div>
              <div className="p-4 border-t flex justify-end space-x-2">
                <button type="button" onClick={handleCloseEditModal} className="px-4 py-2 text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300">
                  Cancelar
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400">
                  {saving ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}