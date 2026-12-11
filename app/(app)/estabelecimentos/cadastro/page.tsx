// app/(app)/estabelecimentos/cadastro/page.tsx

'use client';

import { useState } from 'react';
import { addDoc, collection, doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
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
  ensureEstablishmentDriveStructure,
  extractDriveFolderId,
} from '@/lib/googleDrive';
import Link from 'next/link';
import { useAuth } from '@/components/FirebaseProvider';

export default function CadastroEstabelecimentoPage() {
  const { user, isAdmin, permissions, driveAccessToken } = useAuth();
  const canManage = isAdmin || permissions.gerenciar_cadastros;
  const [nome, setNome] = useState('');
  const [cnpjCpf, setCnpjCpf] = useState('');
  const [numeroSim, setNumeroSim] = useState('');
  const [endereco, setEndereco] = useState('');
  const [emailLaudo, setEmailLaudo] = useState('');
  const [emailCobranca, setEmailCobranca] = useState('');
  const [driveFolderInput, setDriveFolderInput] = useState('');
  const [autoCreateDriveFolders, setAutoCreateDriveFolders] = useState(true);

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

    const trimmedDriveInput = driveFolderInput.trim();
    let parsedDriveId: string | null = null;
    let parsedDriveUrl: string | null = null;

    if (trimmedDriveInput) {
      parsedDriveId = extractDriveFolderId(trimmedDriveInput);
      if (!parsedDriveId) {
        setMessage('Link ou ID da pasta do Google Drive inválido.');
        return;
      }
      parsedDriveUrl = buildDriveFolderUrl(parsedDriveId);
    }

    setLoading(true);
    setMessage('');

    try {
      const safeNome = sanitizeRequiredText(nome, 200);
      const safeNumeroSim = sanitizeText(numeroSim, 50);

      const newRef = await addDoc(collection(db, 'estabelecimentos'), {
        nome: safeNome,
        cnpj_cpf: sanitizeText(cnpjCpf, 30),
        numero_sim: safeNumeroSim,
        endereco: sanitizeText(endereco, 300),
        email_laudo: sanitizeText(emailLaudo, 200),
        email_cobranca: sanitizeText(emailCobranca, 200),
        drive_folder_id: parsedDriveId,
        drive_folder_url: parsedDriveUrl,
        ownerId: user.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      let driveNote = '';
      if (autoCreateDriveFolders && driveAccessToken) {
        try {
          let rootFolderId = DEFAULT_DRIVE_ROOT_FOLDER_ID;
          const cfgSnap = await getDoc(doc(db, 'configuracoes', 'drive')).catch(() => null);
          const cfgId = cfgSnap?.exists()
            ? (cfgSnap.data()?.root_folder_id as string | undefined)
            : undefined;
          if (cfgId && extractDriveFolderId(cfgId)) {
            rootFolderId = cfgId;
          }

          const driveRes = await ensureEstablishmentDriveStructure(
            driveAccessToken,
            {
              id: newRef.id,
              nome: safeNome,
              numero_sim: safeNumeroSim,
              drive_folder_id: parsedDriveId,
              drive_folder_url: parsedDriveUrl,
            },
            rootFolderId
          );

          await updateDoc(doc(db, 'estabelecimentos', newRef.id), {
            drive_folder_id: driveRes.drive_folder_id,
            drive_folder_url: driveRes.drive_folder_url,
            drive_req_folder_id: driveRes.drive_req_folder_id,
            drive_req_folder_url: driveRes.drive_req_folder_url,
            drive_analises_folder_id: driveRes.drive_analises_folder_id,
            drive_analises_folder_url: driveRes.drive_analises_folder_url,
            updated_at: serverTimestamp(),
          });
          driveNote = ' Pastas Requerimentos e Análises criadas no Google Drive!';
        } catch {
          driveNote = ' (Cadastre as pastas do Drive na página Google Drive quando conectar sua conta.)';
        }
      }

      setMessage(`Estabelecimento cadastrado com sucesso!${driveNote}`);
      setNome('');
      setCnpjCpf('');
      setNumeroSim('');
      setEndereco('');
      setEmailLaudo('');
      setEmailCobranca('');
      setDriveFolderInput('');
    } catch (error: unknown) {
      try {
        handleFirestoreError(error, OperationType.CREATE, 'estabelecimentos');
      } catch (wrapped) {
        setMessage(`Erro ao cadastrar: ${getFriendlyFirestoreErrorMessage(wrapped)}`);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex justify-center items-center min-h-screen bg-gray-100 py-8">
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

          <div className="pt-2 border-t border-gray-200 space-y-2">
            <label htmlFor="driveFolderInput" className="block text-sm font-medium text-gray-700">
              Link da Pasta Principal no Google Drive (Opcional)
            </label>
            <input
              id="driveFolderInput"
              type="text"
              maxLength={500}
              placeholder="https://drive.google.com/drive/folders/..."
              value={driveFolderInput}
              onChange={(e) => setDriveFolderInput(e.target.value)}
              className="w-full px-3 py-2 mt-1 border border-gray-300 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 text-gray-800"
            />
            <label className="flex items-center gap-2 text-xs text-gray-600">
              <input
                type="checkbox"
                checked={autoCreateDriveFolders}
                onChange={(e) => setAutoCreateDriveFolders(e.target.checked)}
                className="rounded text-blue-600"
              />
              Criar automaticamente as subpastas <strong>Requerimentos</strong> e <strong>Análises</strong> no Drive (quando conectado)
            </label>
          </div>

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