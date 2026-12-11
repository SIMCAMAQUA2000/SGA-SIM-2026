'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { useAuth } from '@/components/FirebaseProvider';

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { user, isAuthReady, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isAuthReady && !user) {
      router.replace('/login');
    }
  }, [isAuthReady, user, router]);

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  return (
    <>
      <header className="bg-slate-800 text-white shadow-md print:hidden">
        <nav className="w-full max-w-6xl mx-auto px-4 py-3 flex justify-between items-center">
          <Link href="/dashboard" className="flex items-center space-x-4 group">
            <div className="bg-white rounded-full p-1.5 flex-shrink-0">
              <Image
                src="/images/brasao-sim.png"
                alt="Brasão SIM Camaquã"
                width={64}
                height={64}
                className="w-16 h-16 object-contain rounded-full"
              />
            </div>
            <span className="text-2xl font-bold text-white group-hover:text-blue-300">
              SGA-SIM
            </span>
          </Link>

          <div className="flex items-center space-x-6">
            <Link href="/dashboard" className="text-sm font-medium hover:text-blue-300">
              Dashboard
            </Link>
            <Link href="/historico" className="text-sm font-medium hover:text-blue-300">
              Histórico
            </Link>
            <Link href="/agenda" className="text-sm font-medium hover:text-blue-300">
              Agenda
            </Link>
            <Link href="/estabelecimentos/gerenciar" className="text-sm font-medium hover:text-blue-300">
              Cadastros
            </Link>
            <Link href="/importar" className="text-sm font-medium hover:text-blue-300">
              Importar
            </Link>
            {user && (
              <div className="flex items-center space-x-3 pl-4 border-l border-slate-600">
                <span className="text-xs text-slate-300 hidden md:inline">
                  {user.email}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-1 text-xs font-semibold bg-slate-700 hover:bg-slate-600 rounded-md text-white"
                >
                  Sair
                </button>
              </div>
            )}
          </div>
        </nav>
      </header>

      <main>
        {!isAuthReady ? (
          <div className="flex items-center justify-center min-h-screen bg-gray-100 text-gray-700">
            Verificando autenticação...
          </div>
        ) : !user ? (
          <div className="flex items-center justify-center min-h-screen bg-gray-100 text-gray-700">
            Redirecionando para login...
          </div>
        ) : (
          children
        )}
      </main>
    </>
  );
}
