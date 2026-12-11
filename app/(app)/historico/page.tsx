// app/(app)/historico/page.tsx

'use client';

import Link from 'next/link';
import ListaHistorico from './ListaHistorico';
import { useAuth } from '@/components/FirebaseProvider';

export default function HistoricoPage() {
  const { isAdmin, permissions } = useAuth();
  const canCreateReq = isAdmin || permissions.criar_requisicoes;

  return (
    <div className="flex justify-center min-h-screen bg-gray-100 py-10">
      <div className="w-full max-w-6xl p-8 bg-white rounded-lg shadow-md">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold text-gray-800">
            Histórico de Requisições
          </h1>

          <div className="flex items-center space-x-4">
            <Link href="/agenda" className="px-6 py-2 font-bold text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300">
              Ver Agenda
            </Link>

            {canCreateReq && (
              <Link href="/requisicoes/nova" className="px-6 py-2 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700">
                + Nova Requisição
              </Link>
            )}
          </div>
        </div>

        {/* Renderiza o componente de cliente. 
          Ele agora é responsável por buscar e filtrar os próprios dados.
        */}
        <ListaHistorico />
        
      </div>
    </div>
  );
}