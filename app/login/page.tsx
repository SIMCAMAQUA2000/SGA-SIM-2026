// app/login/page.tsx

'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { FcGoogle } from 'react-icons/fc';
import { useAuth } from '@/components/FirebaseProvider';
import { getFriendlyAuthErrorMessage } from '@/lib/firebase';

type AuthMode = 'login' | 'register' | 'reset';

export default function LoginPage() {
  const router = useRouter();
  const {
    user,
    isAuthReady,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendResetPasswordEmail,
  } = useAuth();

  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
    setNotice(null);
    try {
      await signInWithGoogle();
      router.push('/dashboard');
    } catch (err: unknown) {
      setError(`Não foi possível entrar com o Google: ${getFriendlyAuthErrorMessage(err)}`);
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Informe um endereço de e-mail válido.');
      return;
    }

    if (authMode === 'reset') {
      setLoading(true);
      try {
        await sendResetPasswordEmail(trimmedEmail);
        setNotice(
          `Se existir uma conta para ${trimmedEmail}, enviamos um link de redefinição de senha para a sua caixa de entrada.`
        );
        setAuthMode('login');
      } catch (err: unknown) {
        setError(getFriendlyAuthErrorMessage(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setError('A senha deve ter pelo menos 6 caracteres.');
      return;
    }

    if (authMode === 'register') {
      if (!name.trim()) {
        setError('Informe o nome completo do servidor ou responsável.');
        return;
      }
      if (password !== confirmPassword) {
        setError('As senhas digitadas não coincidem.');
        return;
      }
    }

    setLoading(true);
    try {
      if (authMode === 'register') {
        await registerWithEmail(name, trimmedEmail, password);
        router.push('/dashboard');
      } else {
        await signInWithEmail(trimmedEmail, password);
        router.push('/dashboard');
      }
    } catch (err: unknown) {
      setError(getFriendlyAuthErrorMessage(err));
      setLoading(false);
    }
  };

  const brasaoCamaquaUrl = '/images/brasao_camaqua_final.png';
  const brasaoSimUrl = '/images/brasao-sim.png';

  return (
    <div className="flex items-center justify-center min-h-screen bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md p-8 space-y-6 bg-white rounded-xl border border-slate-200 shadow-sm">
        <div className="flex justify-around items-center h-24">
          <div
            className={`transition-all duration-700 ${isMounted ? 'opacity-100' : 'opacity-0 -translate-x-6'}`}
          >
            <Image
              src={brasaoCamaquaUrl}
              alt="Brasão de Camaquã"
              width={96}
              height={96}
              className="w-auto h-20 object-contain"
              priority
            />
          </div>

          <div
            className={`transition-all duration-700 delay-300 ${isMounted ? 'opacity-100' : 'opacity-0 translate-x-6'}`}
          >
            <Image
              src={brasaoSimUrl}
              alt="Brasão do SIM"
              width={96}
              height={96}
              className="w-auto h-20 object-contain"
              priority
            />
          </div>
        </div>

        <div className="text-center space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            SGA-SIM Camaquã
          </h1>
          <p className="text-sm text-slate-600">
            Sistema de Gestão de Análises — Serviço de Inspeção Municipal
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="text-sm text-red-700 bg-red-50 p-3.5 rounded-lg border border-red-200"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="text-sm text-emerald-800 bg-emerald-50 p-3.5 rounded-lg border border-emerald-200"
          >
            {notice}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading || !isAuthReady}
          className="w-full flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-700 disabled:bg-slate-100 disabled:text-slate-400 transition-colors"
        >
          <FcGoogle className="w-5 h-5" />
          <span>{loading ? 'Autenticando...' : 'Entrar com conta Google'}</span>
        </button>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-200" />
          <span className="px-3 text-xs font-medium text-slate-500 bg-white">
            ou acesso sem conta Google
          </span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <div className="flex p-1 bg-slate-100 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setAuthMode('login');
              setError(null);
              setNotice(null);
            }}
            className={`flex-1 py-2 rounded-md transition-colors whitespace-nowrap ${
              authMode === 'login'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Entrar com E-mail
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode('register');
              setError(null);
              setNotice(null);
            }}
            className={`flex-1 py-2 rounded-md transition-colors whitespace-nowrap ${
              authMode === 'register'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Criar Conta
          </button>
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-4">
          {authMode === 'register' && (
            <div>
              <label htmlFor="auth-name" className="block text-sm font-medium text-slate-700 mb-1">
                Nome completo
              </label>
              <input
                id="auth-name"
                type="text"
                maxLength={200}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Maria Silva"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-700"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 mb-1">
              E-mail institucional ou pessoal
            </label>
            <input
              id="auth-email"
              type="email"
              maxLength={200}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="servidor@camaqua.rs.gov.br"
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-700"
            />
          </div>

          {authMode !== 'reset' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700">
                  Senha
                </label>
                {authMode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('reset');
                      setError(null);
                      setNotice(null);
                    }}
                    className="text-xs font-medium text-blue-700 hover:underline"
                  >
                    Esqueci minha senha
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                minLength={6}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-700"
              />
            </div>
          )}

          {authMode === 'register' && (
            <div>
              <label htmlFor="auth-confirm" className="block text-sm font-medium text-slate-700 mb-1">
                Confirmar senha
              </label>
              <input
                id="auth-confirm"
                type="password"
                minLength={6}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a senha"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-700"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !isAuthReady}
            className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 transition-colors"
          >
            {loading
              ? 'Processando...'
              : authMode === 'register'
                ? 'Cadastrar e Enviar Verificação'
                : authMode === 'reset'
                  ? 'Enviar Link de Redefinição'
                  : 'Entrar com E-mail e Senha'}
          </button>

          {authMode === 'reset' && (
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setError(null);
              }}
              className="w-full text-xs font-medium text-slate-600 hover:text-slate-900 py-1"
            >
              Voltar para o login
            </button>
          )}
        </form>

        <p className="text-xs text-center text-slate-500 pt-1">
          Novas contas sem perfil administrativo passam por validação de e-mail e aprovação no painel de segurança antes da liberação de acesso.
        </p>
      </div>
    </div>
  );
}