// app/(app)/produtos/page.tsx

'use client';

import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';
import GerenciadorProdutos from './GerenciadorProdutos';

export type Estabelecimento = {
  id: string;
  nome: string;
};

export default function ProdutosPage() {
  const { user, isAuthReady, canGlobalRead } = useAuth();
  const [estabelecimentos, setEstabelecimentos] = useState<Estabelecimento[]>([]);
  const [loading, setLoading] = useState(true);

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
            nome: String(docSnap.data().nome || ''),
          }))
          .sort((a, b) => a.nome.localeCompare(b.nome));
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
      <div className="w-full max-w-4xl p-8 bg-white rounded-lg shadow-md">
        <h1 className="text-3xl font-bold text-center text-gray-800 mb-8">
          Gerenciar Produtos
        </h1>
        {loading ? (
          <p className="text-center text-gray-600">Carregando estabelecimentos...</p>
        ) : (
          <GerenciadorProdutos estabelecimentos={estabelecimentos} />
        )}
      </div>
    </div>
  );
}