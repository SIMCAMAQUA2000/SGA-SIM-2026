'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { useAuth } from '@/components/FirebaseProvider';
import { ROLE_LABELS } from '@/lib/firebase';

export default function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    isAuthReady,
    userProfile,
    profileLoading,
    isAdmin,
    isPendingApproval,
    isBlocked,
    permissions,
    resendVerificationEmail,
    refreshUser,
    logout,
  } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const [gateBusy, setGateBusy] = useState(false);
  const [gateMessage, setGateMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthReady && !user) {
      router.replace('/login');
    }
  }, [isAuthReady, user, router]);

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  const handleResendVerification = async () => {
    setGateBusy(true);
    setGateMessage(null);
    try {
      await resendVerificationEmail();
      setGateMessage(
        `Novo link de verificação enviado para ${user?.email}. Confira também sua caixa de spam.`
      );
    } catch (err: unknown) {
      setGateMessage(
        err instanceof Error ? err.message : 'Erro ao reenviar e-mail de verificação.'
      );
    } finally {
      setGateBusy(false);
    }
  };

  const handleCheckVerification = async () => {
    setGateBusy(true);
    setGateMessage(null);
    try {
      const verified = await refreshUser();
      if (!verified) {
        setGateMessage(
          'O e-mail ainda consta como não verificado. Clique no link enviado para a sua caixa de entrada e tente novamente.'
        );
      }
    } catch (err: unknown) {
      setGateMessage(err instanceof Error ? err.message : 'Erro ao atualizar status da conta.');
    } finally {
      setGateBusy(false);
    }
  };

  const navLinkClass = (href: string) => {
    const active = pathname === href || pathname.startsWith(`${href}/`);
    return `text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
      active ? 'text-white underline underline-offset-4' : 'text-slate-200 hover:text-white'
    }`;
  };

  const canShowContent =
    isAuthReady &&
    Boolean(user) &&
    user?.emailVerified !== false &&
    (isAdmin || (!profileLoading && !isBlocked && !isPendingApproval));

  return (
    <>
      <header className="bg-slate-800 text-white shadow-md print:hidden">
        <nav className="w-full max-w-6xl mx-auto px-4 py-3 flex justify-between items-center gap-6">
          <Link href="/dashboard" className="flex items-center space-x-3 group shrink-0">
            <div className="bg-white rounded-full p-1 flex-shrink-0">
              <Image
                src="/images/brasao-sim.png"
                alt="Brasão SIM Camaquã"
                width={52}
                height={52}
                className="w-12 h-12 object-contain rounded-full"
              />
            </div>
            <span className="text-xl font-bold text-white group-hover:text-blue-300 whitespace-nowrap shrink-0">
              SGA-SIM
            </span>
          </Link>

          <div className="flex items-center gap-5 overflow-x-auto">
            {canShowContent && (
              <>
                <Link href="/dashboard" className={navLinkClass('/dashboard')}>
                  Dashboard
                </Link>
                <Link href="/historico" className={navLinkClass('/historico')}>
                  Histórico
                </Link>
                <Link href="/agenda" className={navLinkClass('/agenda')}>
                  Agenda
                </Link>
                <Link href="/drive" className={navLinkClass('/drive')}>
                  Google Drive
                </Link>
                {(isAdmin || permissions.gerenciar_cadastros) && (
                  <Link href="/estabelecimentos/gerenciar" className={navLinkClass('/estabelecimentos')}>
                    Cadastros
                  </Link>
                )}
                {(isAdmin || permissions.importar_dados) && (
                  <Link href="/importar" className={navLinkClass('/importar')}>
                    Importar
                  </Link>
                )}
                <Link href="/seguranca" className={navLinkClass('/seguranca')}>
                  Segurança
                </Link>
              </>
            )}

            {user && (
              <div className="flex items-center gap-3 pl-4 border-l border-slate-600 shrink-0">
                <div className="hidden lg:flex flex-col text-right leading-tight">
                  <span className="text-xs text-slate-200">{user.email}</span>
                  <span className="text-[11px] text-slate-400">
                    {isAdmin
                      ? 'Administrador'
                      : userProfile?.role
                        ? ROLE_LABELS[userProfile.role]
                        : 'Verificando perfil'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-1.5 text-xs font-semibold bg-slate-700 hover:bg-slate-600 rounded-md text-white whitespace-nowrap shrink-0"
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
          <div className="flex items-center justify-center min-h-screen bg-slate-100 text-slate-700">
            Verificando autenticação...
          </div>
        ) : !user ? (
          <div className="flex items-center justify-center min-h-screen bg-slate-100 text-slate-700">
            Redirecionando para login...
          </div>
        ) : user.emailVerified === false ? (
          <div className="flex items-center justify-center min-h-screen bg-slate-100 px-4 py-10">
            <div className="max-w-lg w-full bg-white p-8 rounded-xl border border-slate-200 shadow-sm space-y-5">
              <div className="space-y-1.5">
                <h1 className="text-2xl font-bold text-slate-900">
                  Verifique seu e-mail para continuar
                </h1>
                <p className="text-sm text-slate-600">
                  Enviamos um link de confirmação para <strong>{user.email}</strong>. Por segurança,
                  o acesso ao sistema exige confirmação do endereço de e-mail.
                </p>
              </div>

              {gateMessage && (
                <div className="p-3.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-700">
                  {gateMessage}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={handleCheckVerification}
                  disabled={gateBusy}
                  className="flex-1 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {gateBusy ? 'Verificando...' : 'Já verifiquei meu e-mail'}
                </button>
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={gateBusy}
                  className="flex-1 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:bg-slate-100"
                >
                  Reenviar link
                </button>
              </div>
            </div>
          </div>
        ) : !isAdmin && profileLoading ? (
          <div className="flex items-center justify-center min-h-screen bg-slate-100 text-slate-700">
            Carregando permissões de acesso...
          </div>
        ) : isBlocked ? (
          <div className="flex items-center justify-center min-h-screen bg-slate-100 px-4 py-10">
            <div className="max-w-lg w-full bg-white p-8 rounded-xl border border-red-200 shadow-sm space-y-4">
              <h1 className="text-2xl font-bold text-red-700">
                Acesso Suspenso pelo Administrador
              </h1>
              <p className="text-sm text-slate-700">
                A conta <strong>{user.email}</strong> está temporariamente bloqueada ou inativa no
                painel de segurança do SGA-SIM. Caso precise de reativação, entre em contato com a
                coordenação do Serviço de Inspeção Municipal.
              </p>
              <button
                type="button"
                onClick={handleLogout}
                className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Encerrar Sessão
              </button>
            </div>
          </div>
        ) : isPendingApproval ? (
          <div className="flex items-center justify-center min-h-screen bg-slate-100 px-4 py-10">
            <div className="max-w-lg w-full bg-white p-8 rounded-xl border border-amber-200 shadow-sm space-y-5">
              <div className="space-y-1.5">
                <h1 className="text-2xl font-bold text-slate-900">
                  Aguardando Liberação de Acesso
                </h1>
                <p className="text-sm text-slate-600">
                  Seu e-mail foi confirmado com sucesso, mas por política de segurança do SIM um
                  administrador precisa aprovar seu perfil e definir suas permissões antes do primeiro
                  uso.
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-700 space-y-1">
                <p>
                  <span className="font-medium text-slate-900">Nome:</span>{' '}
                  {user.displayName || 'Não informado'}
                </p>
                <p>
                  <span className="font-medium text-slate-900">E-mail:</span> {user.email}
                </p>
                <p className="text-xs text-slate-500 font-mono">ID: {user.uid}</p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => refreshUser()}
                  className="flex-1 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                >
                  Verificar Liberação
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex-1 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Sair
                </button>
              </div>
            </div>
          </div>
        ) : (
          children
        )}
      </main>
    </>
  );
}
