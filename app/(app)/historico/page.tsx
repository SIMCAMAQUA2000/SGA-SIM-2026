// app/historico/page.tsx

import Link from 'next/link';
import ListaHistorico from './ListaHistorico'; // Importa o componente de cliente

export default function HistoricoPage() {
  // Esta página agora é um invólucro estático.
  // Ela não busca mais dados. Ela apenas renderiza o 
  // componente de cliente "ListaHistorico", que fará todo o trabalho.
  return (
    <div className="flex justify-center min-h-screen bg-gray-100 py-10">
      <div className="w-full max-w-6xl p-8 bg-white rounded-lg shadow-md">
        
        {/* --- CABEÇALHO MODIFICADO --- */}
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold text-gray-800">
            Histórico de Requisições
          </h1>
          
          {/* BOTÕES DE AÇÃO */}
          <div className="flex items-center space-x-4">
            
            {/* BOTÃO DA AGENDA (CORRIGIDO - removi o 'Accesskey' desnecessário) */}
            <Link href="/agenda" className="px-6 py-2 font-bold text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300">
              Ver Agenda
            </Link>

            {/* BOTÃO DE NOVA REQUISIÇÃO (EXISTENTE) */}
            <Link href="/requisicoes/nova" className="px-6 py-2 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700">
              + Nova Requisição
            </Link>
          </div>
          {/* --- FIM DAS MODIFICAÇÕES --- */}

        </div>

        {/* Renderiza o componente de cliente. 
          Ele agora é responsável por buscar e filtrar os próprios dados.
        */}
        <ListaHistorico />
        
      </div>
    </div>
  );
}