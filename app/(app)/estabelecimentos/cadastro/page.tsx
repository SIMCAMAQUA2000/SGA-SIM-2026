// app/(app)/estabelecimentos/cadastro/page.tsx

'use client';

import { useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  sanitizeRequiredText,
  sanitizeText,
} from '@/lib/firebase';
import Link from 'next/link';
import { useAuth } from '@/components/FirebaseProvider';

export default function CadastroEstabelecimentoPage() {
  const { user, isAdmin, permissions } = useAuth();
  const canManage = isAdmin || permissions.gerenciar_cadastros;
  const [nome, setNome] = useState('');
  const [cnpjCpf, setCnpjCpf] = useState('');
  const [numeroSim, setNumeroSim] = useState('');
  const [endereco, setEndereco] = useState('');
  const [emailLaudo, setEmailLaudo] = useState('');
  const [emailCobranca, setEmailCobranca] = useState('');

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  if (!canManage) {
    return (
      <div className="flex justify-center items-center min-h-screen bg-gray-100 p-6">
        <div className="w-full max-w-lg p-8 bg-white rounded-lg shadow-md text-center space-y-4">
          <h1 className="text-2xl font-bold text-gray-800">Permissão Necessária</h1>
          <p className="text-sm text-gray-600">
            Seu perfil não possui permissão para cadastrar estabelecimentos. Solicite a liberação de &ldquo;Gerenciar cadastros&rdquo; ao administrador.
          </p>
          <Link
            href="/estabelecimentos/gerenciar"
            className="inline-block px-5 py-2 text-sm font-semibold text-white bg-slate-800 rounded-md hover:bg-slate-700"
          >
            Voltar para Cadastros
          </Link>
        </div>
      </div>
    );
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;

    setLoading(true);
    setMessage('');

    try {
      await addDoc(collection(db, 'estabelecimentos'), {
        nome: sanitizeRequiredText(nome, 200),
        cnpj_cpf: sanitizeText(cnpjCpf, 30),
        numero_sim: sanitizeText(numeroSim, 50),
        endereco: sanitizeText(endereco, 300),
        email_laudo: sanitizeText(emailLaudo, 200),
        email_cobranca: sanitizeText(emailCobranca, 200),
        ownerId: user.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      setMessage('Estabelecimento cadastrado com sucesso!');
      setNome('');
      setCnpjCpf('');
      setNumeroSim('');
      setEndereco('');
      setEmailLaudo('');
      setEmailCobranca('');
    } catch (error: unknown) {
      try {
        handleFirestoreError(error, OperationType.CREATE, 'estabelecimentos');
      } catch (wrapped) {
        setMessage(`Erro ao cadastrar: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex justify-center items-center min-h-screen bg-gray-100">
      <div className="w-full max-w-2xl p-8 space-y-6 bg-white rounded-lg shadow-md">
        <h1 className="text-2xl font-bold text-center text-gray-800">
          Cadastrar Novo Estabelecimento
        </h1>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div><label htmlFor="nome" className="block text-sm font-medium text-gray-700">Nome do Estabelecimento</label><input id="nome" type="text" maxLength={200} value={nome} onChange={(e) => setNome(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 text-gray-800" required /></div>
          <div><label htmlFor="cnpjCpf" className="block text-sm font-medium text-gray-700">CNPJ/CPF</label><input id="cnpjCpf" type="text" maxLength={30} value={cnpjCpf} onChange={(e) => setCnpjCpf(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 text-gray-800" /></div>
          <div><label htmlFor="numeroSim" className="block text-sm font-medium text-gray-700">Nº SIM</label><input id="numeroSim" type="text" maxLength={50} value={numeroSim} onChange={(e) => setNumeroSim(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 text-gray-800" /></div>
          <div><label htmlFor="endereco" className="block text-sm font-medium text-gray-700">Endereço</label><input id="endereco" type="text" maxLength={300} value={endereco} onChange={(e) => setEndereco(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 text-gray-800" /></div>
          <div><label htmlFor="municipio" className="block text-sm font-medium text-gray-700">Município</label><input id="municipio" type="text" value="CAMAQUÃ-RS" disabled className="w-full px-3 py-2 mt-1 bg-gray-100 border border-gray-300 rounded-md shadow-sm text-gray-800" /></div>
          <div><label htmlFor="emailLaudo" className="block text-sm font-medium text-gray-700">Email para Laudo</label><input id="emailLaudo" type="email" maxLength={200} value={emailLaudo} onChange={(e) => setEmailLaudo(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 text-gray-800" /></div>
          <div><label htmlFor="emailCobranca" className="block text-sm font-medium text-gray-700">Email para Cobrança (Opcional)</label><input id="emailCobranca" type="email" maxLength={200} value={emailCobranca} onChange={(e) => setEmailCobranca(e.target.value)} className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 text-gray-800" /></div>

          <div className="flex justify-end pt-4">
            <button type="submit" className="w-full px-4 py-2 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-400" disabled={loading}>
              {loading ? 'Cadastrando...' : 'Cadastrar Estabelecimento'}
            </button>
          </div>
        </form>

        {message && <p className="text-center text-sm text-gray-600 mt-4">{message}</p>}
      </div>
    </div>
  );
}