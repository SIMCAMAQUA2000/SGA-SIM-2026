// app/historico/[id]/page.tsx

import DetalhesRequisicao from './DetalhesRequisicao';

export default function DetalhesPage() {
  return (
    <div className="flex justify-center min-h-screen bg-gray-100 py-10">
      {/* Este arquivo só precisa renderizar o componente 'DetalhesRequisicao' */}
      <DetalhesRequisicao />
    </div>
  );
}