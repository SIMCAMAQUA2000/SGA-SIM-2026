// app/(app)/requisicoes/nova/page.tsx

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';
import FormularioRequisicao from './FormularioRequisicao';

export type EstabelecimentoCompleto = {
  id: string;
  nome: string;
  cnpj_cpf: string | null;
  numero_sim?: string | null;
  endereco: string | null;
  email_laudo: string | null;
  drive_folder_id?: string | null;
  drive_folder_url?: string | null;
  drive_req_folder_id?: string | null;
  drive_req_folder_url?: string | null;
  drive_analises_folder_id?: string | null;
  drive_analises_folder_url?: string | null;
};

export default function NovaRequisicaoPage() {
  const { user, isAuthReady, isAdmin, canGlobalRead, permissions } = useAuth();
  const [estabelecimentos, setEstabelecimentos] = useState<EstabelecimentoCompleto[]>([]);
  const [loading, setLoading] = useState(true);
  const canCreateReq = isAdmin || permissions.criar_requisicoes;

  useEffect(() => {
    if (!isAuthReady || !user || !canCreateReq) return;

    const q = canGlobalRead
      ? query(collection(db, 'estabelecimentos'))
      : query(collection(db, 'estabelecimentos'), where('ownerId', '==', user.uid));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs
          .map((docSnap) => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<EstabelecimentoCompleto, 'id'>),
          }))
          .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
        setEstabelecimentos(list);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'estabelecimentos');
      }
    );

    return () => unsubscribe();
  }, [isAuthReady, user, canGlobalRead, canCreateReq]);

  if (!canCreateReq) {
    return (
      <div className="flex justify-center items-center min-h-screen bg-gray-100 p-6">
        <div className="w-full max-w-lg p-8 bg-white rounded-lg shadow-md text-center space-y-4">
          <h1 className="text-2xl font-bold text-gray-800">Permissão Necessária</h1>
          <p className="text-sm text-gray-600">
            Seu perfil não possui permissão para criar novas requisições de análise. Solicite a liberação de &ldquo;Criar requisições&rdquo; ao administrador.
          </p>
          <Link
            href="/historico"
            className="inline-block px-5 py-2 text-sm font-semibold text-white bg-slate-800 rounded-md hover:bg-slate-700"
          >
            Ir para o Histórico
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-center min-h-screen bg-gray-100 py-10">
      <div className="w-full max-w-4xl p-8 bg-white rounded-lg shadow-md">
        <h1 className="text-3xl font-bold text-center text-gray-800 mb-8">
          Requisição para Análise Oficial
        </h1>
        {loading ? (
          <p className="text-center text-gray-600">Carregando estabelecimentos...</p>
        ) : (
          <FormularioRequisicao estabelecimentos={estabelecimentos} />
        )}
      </div>
    </div>
  );
}