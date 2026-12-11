// app/login/page.tsx

'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { FcGoogle } from 'react-icons/fc';
import { useAuth } from '@/components/FirebaseProvider';

export default function LoginPage() {
  const router = useRouter();
  const { user, isAuthReady, signInWithGoogle } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setIsMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    if (isAuthReady && user) {
      router.replace('/dashboard');
    }
  }, [isAuthReady, user, router]);

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
      router.push('/dashboard');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao autenticar com Google.';
      setError(`Não foi possível entrar com o Google: ${msg}`);
      setLoading(false);
    }
  };

  const brasaoCamaquaUrl = '/images/brasao_camaqua_final.png';
  const brasaoSimUrl = '/images/brasao-sim.png';

  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-100">
      <div className="w-full max-w-md p-8 space-y-8 bg-white rounded-lg shadow-xl">

        {/* === SEÇÃO DAS ANIMAÇÕES === */}
        <div className="flex justify-around items-center h-28">
          <div
            className={`transition-all duration-1000 ${isMounted ? 'opacity-100' : 'opacity-0 -translate-x-10'}`}
          >
            <Image
              src={brasaoCamaquaUrl}
              alt="Brasão de Camaquã"
              width={100}
              height={100}
              className="w-auto h-24 object-contain"
              priority
            />
          </div>

          <div
            className={`transition-all duration-1000 delay-500 ${isMounted ? 'opacity-100' : 'opacity-0 translate-x-10'}`}
          >
            <Image
              src={brasaoSimUrl}
              alt="Brasão do SIM"
              width={100}
              height={100}
              className="w-auto h-24 object-contain"
              priority
            />
          </div>
        </div>
        {/* === FIM DA SEÇÃO DAS ANIMAÇÕES === */}

        <div className={`text-center space-y-2 transition-all duration-1000 delay-700 ${isMounted ? 'opacity-100' : 'opacity-0'}`}>
          <h2 className="text-3xl font-bold text-gray-800">
            SGA-SIM
          </h2>
          <p className="text-sm text-gray-600">
            Sistema de Gestão de Análises — Serviço de Inspeção Municipal
          </p>
        </div>

        <div className={`space-y-4 transition-all duration-1000 delay-700 ${isMounted ? 'opacity-100' : 'opacity-0'}`}>
          {error && (
            <p className="text-sm text-center text-red-600 bg-red-50 p-3 rounded-md border border-red-200">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading || !isAuthReady}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 text-base font-medium text-gray-800 bg-white border border-gray-300 rounded-md shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:bg-gray-200"
          >
            <FcGoogle className="w-6 h-6" />
            <span>{loading ? 'Entrando...' : 'Entrar com Google'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}