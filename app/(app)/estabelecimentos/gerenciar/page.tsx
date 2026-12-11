// app/(app)/estabelecimentos/gerenciar/page.tsx

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';
import GerenciadorEstabelecimentos from './GerenciadorEstabelecimentos';

export type Estabelecimento = {
  id: string;
  nome: string;
  cnpj_cpf: string | null;
  numero_sim: string | null;
  endereco: string | null;
  email_laudo: string | null;
  email_cobranca: string | null;
  drive_folder_id?: string | null;
  drive_folder_url?: string | null;
  drive_req_folder_id?: string | null;
  drive_req_folder_url?: string | null;
  drive_analises_folder_id?: string | null;
  drive_analises_folder_url?: string | null;
  ownerId?: string;
};

export default function GerenciarEstabelecimentosPage() {
  const { user, isAuthReady, isAdmin, canGlobalRead, permissions } = useAuth();
  const [estabelecimentos, setEstabelecimentos] = useState<Estabelecimento[]>([]);
  const [loading, setLoading] = useState(true);
  const canManage = isAdmin || permissions.gerenciar_cadastros;

  useEffect(() => {
    if (!isAuthReady || !user) return;

    const q = canGlobalRead
      ? query(collection(db, 'estabelecimentos'))
      : query(collection(db, 'estabelecimentos'), where('ownerId', '==', user.uid));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs
          .map((docSnap) => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<Estabelecimento, 'id'>),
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
  }, [isAuthReady, user, canGlobalRead]);

  return (
    <div className="flex justify-center min-h-screen bg-gray-100 py-10">
      <div className="w-full max-w-5xl p-8 bg-white rounded-lg shadow-md">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold text-gray-800">
            Gerenciar Estabelecimentos
          </h1>
          {canManage && (
            <Link
              href="/estabelecimentos/cadastro"
              className="px-4 py-2 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700"
            >
              + Novo Estabelecimento
            </Link>
          )}
        </div>

        {loading ? (
          <div className="text-center py-10 text-gray-600">Carregando estabelecimentos...</div>
        ) : (
          <GerenciadorEstabelecimentos estabelecimentosIniciais={estabelecimentos} />
        )}
      </div>
    </div>
  );
}