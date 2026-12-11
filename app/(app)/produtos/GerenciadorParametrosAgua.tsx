// app/(app)/produtos/GerenciadorParametrosAgua.tsx

'use client';

import { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';

const TODOS_PARAMETROS: { [key: string]: { nome: string; grupo: 'micro' | 'fisico' } } = {
  analise_coliformes_totais: { nome: 'Coliformes totais', grupo: 'micro' },
  analise_escherichia_coli: { nome: 'Escherichia coli', grupo: 'micro' },
  analise_cor_aparente: { nome: 'Cor aparente', grupo: 'fisico' },
  analise_dureza_total: { nome: 'Dureza total', grupo: 'fisico' },
  analise_ferro: { nome: 'Ferro', grupo: 'fisico' },
  analise_solidos_dissolvidos_totais: { nome: 'Sólidos dissolvidos totais', grupo: 'fisico' },
  analise_turbidez: { nome: 'Turbidez', grupo: 'fisico' },
  analise_ph: { nome: 'pH', grupo: 'fisico' },
};

const defaultState = Object.keys(TODOS_PARAMETROS).reduce((acc, k) => {
  acc[k] = false;
  return acc;
}, {} as { [key: string]: boolean });

export default function GerenciadorParametrosAgua() {
  const { user, isAuthReady, isAdmin, userProfile } = useAuth();
  const canEditWater = isAdmin || (userProfile?.role !== 'visualizador' && userProfile?.role !== 'pendente' && userProfile?.role !== 'bloqueado');
  const [parametros, setParametros] = useState<{ [key: string]: boolean }>(defaultState);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    async function load() {
      if (!isAuthReady || !user) return;
      setLoading(true);
      const docId = `${user.uid}_AGUA`;
      try {
        const snap = await getDoc(doc(db, 'parametros_padrao', docId));
        if (snap.exists() && snap.data().parametros) {
          const saved = snap.data().parametros as Record<string, unknown>;
          const obj: { [key: string]: boolean } = {};
          Object.keys(TODOS_PARAMETROS).forEach((k) => {
            obj[k] = Boolean(saved[k]);
          });
          setParametros(obj);
        } else {
          setParametros(defaultState);
        }
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.GET, `parametros_padrao/${docId}`);
        } catch (wrapped) {
          setMessage(wrapped instanceof Error ? wrapped.message : 'Erro ao carregar parâmetros.');
        }
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [isAuthReady, user]);

  const toggle = (key: string) => {
    setParametros((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    setMessage('');
    const docId = `${user.uid}_AGUA`;
    const ref = doc(db, 'parametros_padrao', docId);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          parametros,
          updated_at: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          tipo_analise: 'AGUA',
          parametros,
          ownerId: user.uid,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }
      setMessage('Parâmetros salvos com sucesso.');
    } catch (error: unknown) {
      try {
        handleFirestoreError(error, OperationType.WRITE, `parametros_padrao/${docId}`);
      } catch (wrapped) {
        setMessage(`Erro ao salvar: ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-4xl p-6 bg-white rounded-lg shadow-md">
      <h2 className="text-2xl font-bold mb-4 text-gray-800">Gerenciador de Parâmetros — Água</h2>
      {loading ? (
        <p className="text-gray-600">Carregando parâmetros...</p>
      ) : (
        <div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Object.keys(TODOS_PARAMETROS).map((key) => (
              <label key={key} className="flex items-center space-x-3">
                <input
                  type="checkbox"
                  disabled={!canEditWater}
                  checked={Boolean(parametros[key])}
                  onChange={() => toggle(key)}
                  className="rounded text-blue-600 disabled:opacity-60"
                />
                <span className="text-gray-800">
                  {TODOS_PARAMETROS[key].nome}{' '}
                  <span className="text-xs text-gray-500">({TODOS_PARAMETROS[key].grupo})</span>
                </span>
              </label>
            ))}
          </div>
          <div className="mt-6 flex items-center space-x-4">
            {canEditWater ? (
              <button
                onClick={handleSave}
                disabled={saving}
                className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-400"
              >
                {saving ? 'Salvando...' : 'Salvar'}
              </button>
            ) : (
              <span className="text-xs text-gray-500">Modo somente leitura — alterações desabilitadas para este perfil.</span>
            )}
            {message && <span className="text-sm text-gray-700">{message}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
