// app/signup/page.tsx

'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { FcGoogle } from 'react-icons/fc';
import { useAuth } from '@/components/FirebaseProvider';

export default function SignUpPage() {
  const router = useRouter();
  const { user, isAuthReady, signInWithGoogle } = useAuth();

  useEffect(() => {
    if (isAuthReady && user) {
      router.replace('/dashboard');
    }
  }, [isAuthReady, user, router]);

  const handleGoogleSignUp = async () => {
    await signInWithGoogle();
    router.push('/dashboard');
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-100">
      <div className="w-full max-w-md p-8 space-y-6 bg-white rounded-lg shadow-xl text-center">
        <h2 className="text-3xl font-bold text-gray-800">
          Acesso ao SGA-SIM
        </h2>
        <p className="text-sm text-gray-600">
          Entre com sua conta Google autorizada ou crie uma conta com e-mail e senha sem precisar do Google.
        </p>

        <button
          type="button"
          onClick={handleGoogleSignUp}
          disabled={!isAuthReady}
          className="w-full flex items-center justify-center gap-3 px-4 py-3 text-base font-medium text-gray-800 bg-white border border-gray-300 rounded-md shadow-sm hover:bg-gray-50"
        >
          <FcGoogle className="w-6 h-6" />
          <span>Continuar com Google</span>
        </button>

        <Link
          href="/login"
          className="block w-full px-4 py-3 text-base font-medium text-white bg-slate-800 rounded-md hover:bg-slate-700"
        >
          Cadastrar ou Entrar com E-mail e Senha
        </Link>

        <p className="text-sm text-gray-600">
          Já possui acesso?{' '}
          <Link href="/login" className="font-medium text-blue-600 hover:underline">
            Ir para Login
          </Link>
        </p>
      </div>
    </div>
  );
}