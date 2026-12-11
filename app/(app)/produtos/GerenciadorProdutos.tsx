// app/(app)/produtos/GerenciadorProdutos.tsx

'use client';

import { useState, useEffect } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  sanitizeRequiredText,
} from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';
import type { Estabelecimento } from './page';

const defaultParametros: { [key: string]: boolean } = {
  analise_acidez: false,
  analise_acido_sorbico: false,
  analise_aerobios_mesofilos: false,
  analise_bolores_e_leveduras: false,
  analise_cloretos: false,
  analise_clostridium_perfringens: false,
  analise_enterobacteriaceae: false,
  analise_escherichia_coli: false,
  analise_estafilococos_coagulase: false,
  analise_gordura: false,
  analise_listeria_monocytogenes: false,
  analise_nitratos: false,
  analise_nitritos: false,
  analise_proteinas: false,
  analise_reacao_amido: false,
  analise_relacao_umidade_proteina: false,
  analise_salmonella_sp_25g: false,
  analise_salmonella_spp: false,
  analise_teor_de_calcio: false,
  analise_umidade: false,
};

type Produto = {
  id: string;
  estabelecimento_id: string;
  numero_registro: string;
  nome: string;
  parametros?: { [key: string]: boolean };
};

const nomesParametros: { [key: string]: string } = {
  analise_acidez: 'ACIDEZ',
  analise_acido_sorbico: 'ÁCIDO SÓRBICO E/OU SORBATOS',
  analise_aerobios_mesofilos: 'AERÓBIOS MESÓFILOS',
  analise_bolores_e_leveduras: 'BOLORES E LEVEDURAS',
  analise_cloretos: 'CLORETOS (TEOR de SAL)',
  analise_clostridium_perfringens: 'CLOSTRIDIUM PERFRINGENS',
  analise_enterobacteriaceae: 'ENTEROBACTERIACEAE',
  analise_escherichia_coli: 'ESCHERICHIA COLI',
  analise_estafilococos_coagulase: 'ESTAFILOCOCOS COAGULASE POSITIVA',
  analise_gordura: 'GORDURA',
  analise_listeria_monocytogenes: 'LISTERIA MONOCYTOGENES',
  analise_nitratos: 'NITRATOS',
  analise_nitritos: 'NITRITOS',
  analise_proteinas: 'PROTEÍNAS',
  analise_reacao_amido: 'REAÇÃO DE AMIDO (QUALITATIVO)',
  analise_relacao_umidade_proteina: 'RELAÇÃO UMIDADE/PROTEÍNA',
  analise_salmonella_sp_25g: 'SALMONELLA SP/25g',
  analise_salmonella_spp: 'SALMONELLA SPP.',
  analise_teor_de_calcio: 'TEOR DE CÁLCIO (BASE SECA)',
  analise_umidade: 'UMIDADE',
};

interface GerenciadorProdutosProps {
  estabelecimentos: Estabelecimento[];
}

export default function GerenciadorProdutos({ estabelecimentos }: GerenciadorProdutosProps) {
  const { user, isAuthReady, isAdmin, canGlobalRead, permissions } = useAuth();
  const canManage = isAdmin || permissions.gerenciar_cadastros;
  const [selectedEstabelecimento, setSelectedEstabelecimento] = useState<string>('');
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [loadingProdutos, setLoadingProdutos] = useState<boolean>(false);

  const [novoRegistro, setNovoRegistro] = useState('');
  const [novoNome, setNovoNome] = useState('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [message, setMessage] = useState('');

  const [isParamsModalOpen, setIsParamsModalOpen] = useState(false);
  const [currentParamsProduct, setCurrentParamsProduct] = useState<Produto | null>(null);
  const [parametrosState, setParametrosState] = useState<{ [key: string]: boolean }>(defaultParametros);
  const [savingParams, setSavingParams] = useState(false);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [currentEditProduct, setCurrentEditProduct] = useState<Produto | null>(null);
  const [editNome, setEditNome] = useState('');
  const [editRegistro, setEditRegistro] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (!isAuthReady || !user || !selectedEstabelecimento) return;

    const q = canGlobalRead
      ? query(collection(db, 'produtos'), where('estabelecimento_id', '==', selectedEstabelecimento))
      : query(collection(db, 'produtos'), where('ownerId', '==', user.uid));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs
          .map((docSnap) => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<Produto, 'id'>),
          }))
          .filter((p) => p.estabelecimento_id === selectedEstabelecimento)
          .sort((a, b) => (a.numero_registro || '').localeCompare(b.numero_registro || ''));
        setProdutos(list);
        setLoadingProdutos(false);
      },
      (error) => {
        setLoadingProdutos(false);
        handleFirestoreError(error, OperationType.LIST, 'produtos');
      }
    );

    return () => unsubscribe();
  }, [isAuthReady, user, selectedEstabelecimento, canGlobalRead]);

  const handleAddProduto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!selectedEstabelecimento) {
      setMessage('Por favor, selecione um estabelecimento primeiro.');
      return;
    }

    setSubmitting(true);
    setMessage('');

    try {
      await addDoc(collection(db, 'produtos'), {
        estabelecimento_id: selectedEstabelecimento,
        numero_registro: sanitizeRequiredText(novoRegistro, 50),
        nome: sanitizeRequiredText(novoNome, 200),
        parametros: { ...defaultParametros },
        ownerId: user.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      setMessage('Produto adicionado com sucesso!');
      setNovoRegistro('');
      setNovoNome('');
    } catch (error: unknown) {
      try {
        handleFirestoreError(error, OperationType.CREATE, 'produtos');
      } catch (wrapped) {
        setMessage(`Erro ao adicionar produto: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenParamsModal = (produto: Produto) => {
    setCurrentParamsProduct(produto);
    const currentParams: { [key: string]: boolean } = {};
    Object.keys(defaultParametros).forEach((key) => {
      currentParams[key] = Boolean(produto.parametros?.[key]);
    });
    setParametrosState(currentParams);
    setIsParamsModalOpen(true);
  };

  const handleCloseParamsModal = () => {
    setIsParamsModalOpen(false);
    setCurrentParamsProduct(null);
    setSavingParams(false);
  };

  const handleCheckboxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, checked } = e.target;
    setParametrosState((prevState) => ({
      ...prevState,
      [name]: checked,
    }));
  };

  const handleSaveParametros = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentParamsProduct) return;

    setSavingParams(true);
    try {
      await updateDoc(doc(db, 'produtos', currentParamsProduct.id), {
        parametros: parametrosState,
        updated_at: serverTimestamp(),
      });
      setMessage('Parâmetros salvos com sucesso!');
      handleCloseParamsModal();
    } catch (error: unknown) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `produtos/${currentParamsProduct.id}`);
      } catch (wrapped) {
        setMessage(`Erro ao salvar parâmetros: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
      }
      setSavingParams(false);
    }
  };

  const handleOpenEditModal = (produto: Produto) => {
    setCurrentEditProduct(produto);
    setEditNome(produto.nome);
    setEditRegistro(produto.numero_registro);
    setIsEditModalOpen(true);
  };

  const handleCloseEditModal = () => {
    setIsEditModalOpen(false);
    setCurrentEditProduct(null);
    setSavingEdit(false);
    setEditNome('');
    setEditRegistro('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEditProduct) return;

    setSavingEdit(true);
    try {
      await updateDoc(doc(db, 'produtos', currentEditProduct.id), {
        nome: sanitizeRequiredText(editNome, 200),
        numero_registro: sanitizeRequiredText(editRegistro, 50),
        updated_at: serverTimestamp(),
      });
      setMessage('Produto atualizado com sucesso!');
      handleCloseEditModal();
    } catch (error: unknown) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `produtos/${currentEditProduct.id}`);
      } catch (wrapped) {
        setMessage(`Erro ao editar produto: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
      }
      setSavingEdit(false);
    }
  };

  const handleDeleteProduto = async (produtoId: string, produtoNome: string) => {
    if (window.confirm(`Tem certeza que deseja excluir o produto "${produtoNome}"? Esta ação não pode ser desfeita.`)) {
      try {
        await deleteDoc(doc(db, 'produtos', produtoId));
        setMessage('Produto excluído com sucesso.');
      } catch (error: unknown) {
        try {
          handleFirestoreError(error, OperationType.DELETE, `produtos/${produtoId}`);
        } catch (wrapped) {
          setMessage(`Erro ao excluir produto: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
        }
      }
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <label htmlFor="estabelecimento" className="block text-lg font-medium text-gray-700">
          Selecione um Estabelecimento
        </label>
        <select
          id="estabelecimento"
          value={selectedEstabelecimento}
          onChange={(e) => {
            const val = e.target.value;
            setSelectedEstabelecimento(val);
            if (!val) {
              setProdutos([]);
              setLoadingProdutos(false);
            } else {
              setLoadingProdutos(true);
            }
          }}
          className="w-full px-3 py-2 mt-1 text-lg bg-white border border-gray-300 rounded-md shadow-sm text-gray-800 focus:ring-blue-500 focus:border-blue-500"
        >
          <option value="">-- Selecione --</option>
          {estabelecimentos.map((est) => (
            <option key={est.id} value={est.id}>
              {est.nome}
            </option>
          ))}
        </select>
      </div>

      <div className="p-4 border rounded-md min-h-[150px]">
        <h2 className="text-xl font-semibold mb-4 text-gray-800">Produtos Cadastrados</h2>
        {loadingProdutos ? (
          <p>Carregando produtos...</p>
        ) : produtos.length > 0 ? (
          <ul className="space-y-2">
            {produtos.map((prod) => (
              <li key={prod.id} className="flex justify-between items-center p-3 bg-gray-50 rounded-md">
                <span className="font-mono text-gray-600">{prod.numero_registro} - {prod.nome}</span>
                {canManage ? (
                  <div className="flex space-x-2">
                    <button
                      onClick={() => handleOpenParamsModal(prod)}
                      className="px-3 py-1 text-sm text-white bg-cyan-600 rounded-md hover:bg-cyan-700"
                    >
                      Parâmetros
                    </button>
                    <button
                      onClick={() => handleOpenEditModal(prod)}
                      className="px-3 py-1 text-sm text-white bg-blue-500 rounded-md hover:bg-blue-600"
                    >
                      Editar
                    </button>
                    <button
                      onClick={() => handleDeleteProduto(prod.id, prod.nome)}
                      className="px-3 py-1 text-sm text-white bg-red-500 rounded-md hover:bg-red-600"
                    >
                      Excluir
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-gray-500">Somente visualização</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-gray-500">{selectedEstabelecimento ? 'Nenhum produto cadastrado.' : 'Selecione um estabelecimento para ver os produtos.'}</p>
        )}
      </div>

      {canManage && (
        <div className="p-4 border rounded-md">
          <h2 className="text-xl font-semibold mb-4 text-gray-800">Adicionar Novo Produto</h2>
          <form onSubmit={handleAddProduto} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <input
                type="text"
                maxLength={50}
                placeholder="Nº de Registro (Ex: 001)"
                value={novoRegistro}
                onChange={(e) => setNovoRegistro(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm text-gray-800"
                required
              />
              <input
                type="text"
                maxLength={200}
                placeholder="Nome do Produto"
                value={novoNome}
                onChange={(e) => setNovoNome(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm md:col-span-2 text-gray-800"
                required
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || !selectedEstabelecimento}
                className="px-6 py-2 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400"
              >
                {submitting ? 'Adicionando...' : 'Adicionar Produto'}
              </button>
            </div>
          </form>
          {message && <p className="text-center text-sm text-gray-600 mt-4">{message}</p>}
        </div>
      )}

      {isParamsModalOpen && currentParamsProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg">
            <form onSubmit={handleSaveParametros}>
              <div className="p-4 border-b">
                <h2 className="text-xl font-semibold">Parâmetros para: {currentParamsProduct.nome}</h2>
              </div>
              <div className="p-6 space-y-2 max-h-[400px] overflow-y-auto">
                {Object.keys(defaultParametros).map((key) => (
                  <label key={key} className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      name={key}
                      checked={Boolean(parametrosState[key])}
                      onChange={handleCheckboxChange}
                      className="rounded text-blue-600"
                    />
                    <span className="text-gray-700">{nomesParametros[key]}</span>
                  </label>
                ))}
              </div>
              <div className="p-4 border-t flex justify-end space-x-2">
                <button type="button" onClick={handleCloseParamsModal} className="px-4 py-2 text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300">
                  Cancelar
                </button>
                <button type="submit" disabled={savingParams} className="px-4 py-2 text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400">
                  {savingParams ? 'Salvando...' : 'Salvar Parâmetros'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isEditModalOpen && currentEditProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg">
            <form onSubmit={handleSaveEdit}>
              <div className="p-4 border-b">
                <h2 className="text-xl font-semibold">Editar Produto: {currentEditProduct.nome}</h2>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label htmlFor="editRegistro" className="block text-sm font-medium text-gray-700">Nº de Registro do Produto</label>
                  <input
                    id="editRegistro"
                    type="text"
                    maxLength={50}
                    value={editRegistro}
                    onChange={(e) => setEditRegistro(e.target.value)}
                    className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md shadow-sm text-gray-800"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="editNome" className="block text-sm font-medium text-gray-700">Nome do Produto</label>
                  <input
                    id="editNome"
                    type="text"
                    maxLength={200}
                    value={editNome}
                    onChange={(e) => setEditNome(e.target.value)}
                    className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md shadow-sm text-gray-800"
                    required
                  />
                </div>
              </div>
              <div className="p-4 border-t flex justify-end space-x-2">
                <button type="button" onClick={handleCloseEditModal} className="px-4 py-2 text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300">
                  Cancelar
                </button>
                <button type="submit" disabled={savingEdit} className="px-4 py-2 text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400">
                  {savingEdit ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}