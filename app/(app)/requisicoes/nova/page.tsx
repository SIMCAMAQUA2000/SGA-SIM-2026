// app/(app)/requisicoes/nova/page.tsx

'use client';

import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, isUserAdmin, OperationType } from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';
import FormularioRequisicao from './FormularioRequisicao';

export type EstabelecimentoCompleto = {
  id: string;
  nome: string;
  cnpj_cpf: string | null;
  numero_sim?: string | null;
  endereco: string | null;
  email_laudo: string | null;
};

export default function NovaRequisicaoPage() {
  const { user, isAuthReady } = useAuth();
  const [estabelecimentos, setEstabelecimentos] = useState<EstabelecimentoCompleto[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isAuthReady || !user) return;

    const q = isUserAdmin(user.email)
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
  }, [isAuthReady, user]);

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