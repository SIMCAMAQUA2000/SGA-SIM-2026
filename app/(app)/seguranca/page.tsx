// app/(app)/seguranca/page.tsx

'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  db,
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_SERVIDOR_PERMISSIONS,
  DEFAULT_VISUALIZADOR_PERMISSIONS,
  EMPTY_PERMISSIONS,
  FIREBASE_AUTH_PROVIDERS_URL,
  formatFirestoreDate,
  getFriendlyFirestoreErrorMessage,
  handleFirestoreError,
  OperationType,
  ROLE_LABELS,
  sanitizeRequiredText,
  sanitizeText,
  type UserPermissions,
  type UserProfile,
  type UserRole,
} from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';

type FilterTab =
  | 'todos'
  | 'pendente'
  | 'admin'
  | 'servidor'
  | 'visualizador'
  | 'bloqueado'
  | 'auditoria';

interface AuditLogEntry {
  id: string;
  ator_uid: string;
  ator_email: string;
  alvo_uid: string;
  alvo_email: string;
  acao: string;
  detalhes?: string | null;
  role_anterior?: string | null;
  role_novo?: string | null;
  created_at?: unknown;
}

const PERMISSION_META: {
  key: keyof UserPermissions;
  label: string;
  description: string;
}[] = [
  {
    key: 'ver_todos_registros',
    label: 'Acesso Global SIM',
    description: 'Visualizar e operar estabelecimentos, produtos, requisições e RNCs de todo o município.',
  },
  {
    key: 'criar_requisicoes',
    label: 'Emitir Requisições',
    description: 'Criar novas solicitações de análise oficial de produtos e água.',
  },
  {
    key: 'editar_laudos_status',
    label: 'Laudos e Status',
    description: 'Anexar laudos laboratoriais e atualizar o status das análises.',
  },
  {
    key: 'gerenciar_cadastros',
    label: 'Gerenciar Cadastros',
    description: 'Cadastrar, editar e remover estabelecimentos e produtos registrados.',
  },
  {
    key: 'gerenciar_rnc',
    label: 'Gerenciar RNCs',
    description: 'Gerar e editar Relatórios de Não Conformidade vinculados às análises.',
  },
  {
    key: 'importar_dados',
    label: 'Importação de Dados',
    description: 'Importar bases históricas via CSV, JSON ou conexão externa.',
  },
];

function getPresetPermissionsForRole(role: UserRole): UserPermissions {
  switch (role) {
    case 'admin':
      return { ...DEFAULT_ADMIN_PERMISSIONS };
    case 'servidor':
    case 'user':
      return { ...DEFAULT_SERVIDOR_PERMISSIONS };
    case 'visualizador':
      return { ...DEFAULT_VISUALIZADOR_PERMISSIONS };
    case 'pendente':
    case 'bloqueado':
    default:
      return { ...EMPTY_PERMISSIONS };
  }
}

function summarizePermissions(profile: UserProfile): string {
  if (profile.role === 'admin' || (profile.email || '').toLowerCase() === ADMIN_EMAIL) {
    return 'Acesso total administrativo';
  }
  if (profile.role === 'pendente') return 'Aguardando definição inicial';
  if (profile.role === 'bloqueado' || profile.ativo === false) return 'Sem acesso ativo';

  const perms = profile.permissoes;
  if (!perms) return 'Operador legado (próprios registros)';

  const active = PERMISSION_META.filter((p) => Boolean(perms[p.key])).map((p) => p.label);
  return active.length > 0 ? active.join(' · ') : 'Somente acesso básico';
}

function formatProvider(provider?: string | null): string {
  if (!provider) return 'Não identificado';
  if (provider === 'google.com') return 'Conta Google';
  if (provider === 'password') return 'E-mail e Senha';
  return provider;
}

export default function SegurancaPage() {
  const {
    user,
    isAuthReady,
    userProfile,
    isAdmin,
    permissions,
    sendResetPasswordEmail,
  } = useAuth();

  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [loadingLogs, setLoadingLogs] = useState(true);

  const [activeTab, setActiveTab] = useState<FilterTab>('todos');
  const [searchTerm, setSearchTerm] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [savingUid, setSavingUid] = useState<string | null>(null);

  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('servidor');
  const [editAtivo, setEditAtivo] = useState<boolean>(true);
  const [editPerms, setEditPerms] = useState<UserPermissions>({ ...DEFAULT_SERVIDOR_PERMISSIONS });

  const [showInviteHelp, setShowInviteHelp] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    if (!isAuthReady || !user || !isAdmin) {
      return;
    }

    const usersQuery = query(collection(db, 'users'), limit(200));
    const unsubUsers = onSnapshot(
      usersQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as UserProfile), uid: d.id }))
          .sort((a, b) => {
            const rank = (r: UserRole) =>
              r === 'pendente' ? 0 : r === 'admin' ? 1 : r === 'servidor' ? 2 : r === 'visualizador' ? 3 : r === 'user' ? 4 : 5;
            const diff = rank(a.role) - rank(b.role);
            if (diff !== 0) return diff;
            return (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '');
          });
        setUsersList(list);
        setLoadingUsers(false);
      },
      (err) => {
        setLoadingUsers(false);
        handleFirestoreError(err, OperationType.LIST, 'users');
      }
    );

    const logsQuery = query(
      collection(db, 'auditoria_seguranca'),
      orderBy('created_at', 'desc'),
      limit(100)
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuditLogEntry, 'id'>),
        }));
        setAuditLogs(list);
        setLoadingLogs(false);
      },
      (err) => {
        setLoadingLogs(false);
        handleFirestoreError(err, OperationType.LIST, 'auditoria_seguranca');
      }
    );

    return () => {
      unsubUsers();
      unsubLogs();
    };
  }, [isAuthReady, user, isAdmin]);

  const counts = useMemo(() => {
    let pendente = 0;
    let ativo = 0;
    let bloqueado = 0;
    for (const u of usersList) {
      if (u.role === 'pendente') {
        pendente++;
      } else if (u.role === 'bloqueado' || u.ativo === false) {
        bloqueado++;
      } else {
        ativo++;
      }
    }
    return { total: usersList.length, pendente, ativo, bloqueado };
  }, [usersList]);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return usersList.filter((u) => {
      if (activeTab === 'pendente' && u.role !== 'pendente') return false;
      if (activeTab === 'admin' && u.role !== 'admin') return false;
      if (activeTab === 'servidor' && u.role !== 'servidor' && u.role !== 'user') return false;
      if (activeTab === 'visualizador' && u.role !== 'visualizador') return false;
      if (activeTab === 'bloqueado' && u.role !== 'bloqueado' && u.ativo !== false) return false;

      if (!q) return true;
      return (
        (u.email || '').toLowerCase().includes(q) ||
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.uid || '').toLowerCase().includes(q)
      );
    });
  }, [usersList, activeTab, searchTerm]);

  const pendingUsers = useMemo(
    () => usersList.filter((u) => u.role === 'pendente'),
    [usersList]
  );

  const openEditor = (target: UserProfile) => {
    setEditingUser(target);
    setEditRole(target.role);
    setEditAtivo(target.role !== 'bloqueado' && target.role !== 'pendente' && target.ativo !== false);
    if (target.permissoes) {
      setEditPerms({
        ver_todos_registros: Boolean(target.permissoes.ver_todos_registros),
        criar_requisicoes: Boolean(target.permissoes.criar_requisicoes),
        editar_laudos_status: Boolean(target.permissoes.editar_laudos_status),
        gerenciar_cadastros: Boolean(target.permissoes.gerenciar_cadastros),
        gerenciar_rnc: Boolean(target.permissoes.gerenciar_rnc),
        importar_dados: Boolean(target.permissoes.importar_dados),
      });
    } else {
      setEditPerms(getPresetPermissionsForRole(target.role));
    }
  };

  const handleRoleSelectChange = (newRole: UserRole) => {
    setEditRole(newRole);
    if (newRole === 'bloqueado' || newRole === 'pendente') {
      setEditAtivo(false);
      setEditPerms({ ...EMPTY_PERMISSIONS });
    } else {
      setEditAtivo(true);
      setEditPerms(getPresetPermissionsForRole(newRole));
    }
  };

  const applyPermissionUpdate = async (
    target: UserProfile,
    nextRole: UserRole,
    nextAtivo: boolean,
    nextPerms: UserPermissions,
    actionLabel: string,
    details: string
  ) => {
    if (!user || !user.email) return;
    if ((target.email || '').toLowerCase() === ADMIN_EMAIL && nextRole !== 'admin') {
      setFeedback({
        type: 'error',
        text: 'A conta administradora principal do sistema não pode ser rebaixada ou bloqueada.',
      });
      return;
    }
    if (target.uid === user.uid && (nextRole !== 'admin' || !nextAtivo)) {
      setFeedback({
        type: 'error',
        text: 'Por segurança, você não pode remover suas próprias permissões de administrador.',
      });
      return;
    }

    setSavingUid(target.uid);
    setFeedback(null);

    const normalizedPerms: UserPermissions =
      nextRole === 'admin'
        ? { ...DEFAULT_ADMIN_PERMISSIONS }
        : nextRole === 'bloqueado' || nextRole === 'pendente' || !nextAtivo
          ? { ...EMPTY_PERMISSIONS }
          : nextRole === 'visualizador'
            ? { ...EMPTY_PERMISSIONS, ver_todos_registros: Boolean(nextPerms.ver_todos_registros) }
            : { ...nextPerms };

    try {
      const adminRef = doc(db, 'admins', target.uid);
      if (nextRole === 'admin' && nextAtivo) {
        await setDoc(adminRef, {
          role: 'admin',
          email: sanitizeRequiredText(target.email, 200),
          displayName: sanitizeText(target.displayName, 200),
          updated_by: sanitizeText(user.email, 200),
          created_at: serverTimestamp(),
        });
      } else if (target.uid !== user.uid && (target.email || '').toLowerCase() !== ADMIN_EMAIL) {
        await deleteDoc(adminRef).catch(() => {});
      }

      await updateDoc(doc(db, 'users', target.uid), {
        role: nextRole,
        ativo: nextAtivo,
        permissoes: normalizedPerms,
        aprovado_por: sanitizeRequiredText(user.email, 200),
        aprovado_em: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      await addDoc(collection(db, 'auditoria_seguranca'), {
        ator_uid: user.uid,
        ator_email: sanitizeRequiredText(user.email, 200),
        alvo_uid: target.uid,
        alvo_email: sanitizeRequiredText(target.email, 200),
        acao: sanitizeRequiredText(actionLabel, 80),
        detalhes: sanitizeText(details, 500),
        role_anterior: sanitizeText(target.role, 30),
        role_novo: sanitizeText(nextRole, 30),
        created_at: serverTimestamp(),
      });

      setFeedback({
        type: 'success',
        text: `Permissões de ${target.displayName || target.email} atualizadas para "${ROLE_LABELS[nextRole]}".`,
      });
      setEditingUser(null);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: getFriendlyFirestoreErrorMessage(err),
      });
    } finally {
      setSavingUid(null);
    }
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    const activeSummary = PERMISSION_META.filter((p) => editPerms[p.key])
      .map((p) => p.label)
      .join(', ');
    await applyPermissionUpdate(
      editingUser,
      editRole,
      editAtivo,
      editPerms,
      'Atualização de Permissões',
      `Status: ${editAtivo ? 'Ativo' : 'Inativo'} | Módulos: ${activeSummary || 'Nenhum'}`
    );
  };

  const handleCopyInvite = async () => {
    const loginUrl = typeof window !== 'undefined' ? `${window.location.origin}/login` : '/login';
    const text =
      `Acesso ao SGA-SIM Camaquã (sem conta Google):\n` +
      `1. Acesse: ${loginUrl}\n` +
      `2. Clique na aba "Criar Conta", informe seu nome, e-mail e crie uma senha.\n` +
      `3. Confirme o link enviado ao seu e-mail e avise a coordenação do SIM para liberar seu acesso.`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 3000);
    } catch {
      setFeedback({ type: 'error', text: 'Não foi possível copiar automaticamente.' });
    }
  };

  if (!isAdmin) {
    const isPasswordUser =
      user?.providerData?.some((p) => p.providerId === 'password') ||
      userProfile?.authProvider === 'password';

    return (
      <div className="min-h-screen bg-slate-100 py-10 px-4">
        <div className="max-w-3xl mx-auto bg-white rounded-xl border border-slate-200 p-8 space-y-6">
          <div className="border-b border-slate-200 pb-4">
            <h1 className="text-2xl font-bold text-slate-900">
              Meu Perfil e Permissões de Acesso
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Consulte seu nível de acesso e os módulos habilitados pelo administrador do SIM.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-slate-500">Nome</p>
              <p className="font-semibold text-slate-900">
                {userProfile?.displayName || user?.displayName || 'Não informado'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">E-mail</p>
              <p className="font-semibold text-slate-900">{user?.email}</p>
            </div>
            <div>
              <p className="text-slate-500">Papel de Acesso</p>
              <p className="font-semibold text-slate-900">
                {userProfile?.role ? ROLE_LABELS[userProfile.role] : 'Operador'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Método de Login</p>
              <p className="font-semibold text-slate-900">
                {formatProvider(userProfile?.authProvider || user?.providerData?.[0]?.providerId)}
              </p>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Permissões por Módulo</h2>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {PERMISSION_META.map((item) => {
                const enabled = permissions[item.key];
                return (
                  <div key={item.key} className="p-3.5 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{item.label}</p>
                      <p className="text-xs text-slate-500">{item.description}</p>
                    </div>
                    <span
                      className={`text-xs font-semibold whitespace-nowrap ${
                        enabled ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {enabled ? 'Liberado' : 'Restrito'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {isPasswordUser && user?.email && (
            <div className="border-t border-slate-200 pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-slate-900">Segurança da Senha</p>
                <p className="text-xs text-slate-500">
                  Envie um link de redefinição de senha para {user.email}.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!user.email) return;
                  await sendResetPasswordEmail(user.email);
                  setResetSent(true);
                }}
                className="px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                {resetSent ? 'Link enviado ao e-mail' : 'Redefinir minha senha'}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 py-8 px-4">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="bg-white rounded-xl border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Painel de Segurança e Permissão de Acessos
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Aprove servidores sem conta Google, controle papéis e permissões por módulo e acompanhe a trilha de auditoria.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setShowInviteHelp((v) => !v)}
              className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
            >
              {showInviteHelp ? 'Ocultar Instruções' : 'Acesso sem Google'}
            </button>
          </div>
        </div>

        {showInviteHelp && (
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Como liberar um servidor ou usuário sem conta Google
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  O acesso por e-mail e senha já está disponível na tela de login. Basta que o provedor{' '}
                  <strong>E-mail/senha</strong> esteja ativado no Firebase Console e o usuário confirme o e-mail.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 whitespace-nowrap"
                >
                  {copiedInvite ? 'Instruções copiadas!' : 'Copiar instruções de acesso'}
                </button>
                <a
                  href={FIREBASE_AUTH_PROVIDERS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
                >
                  Abrir Provedores no Firebase Console
                </a>
              </div>
            </div>
            <ol className="text-sm text-slate-700 list-decimal list-inside space-y-1">
              <li>
                No Firebase Console (<strong>Authentication &rarr; Sign-in method</strong>), ative a opção{' '}
                <strong>E-mail/senha</strong> caso ainda não esteja habilitada.
              </li>
              <li>
                O servidor acessa a página de login, escolhe <strong>Criar Conta</strong> e cadastra nome, e-mail e senha.
              </li>
              <li>
                Após clicar no link de confirmação recebido por e-mail, a conta aparece automaticamente abaixo na fila de{' '}
                <strong>Aguardando Aprovação</strong> para você liberar as permissões.
              </li>
            </ol>
          </div>
        )}

        {feedback && (
          <div
            role="alert"
            className={`p-4 rounded-xl border text-sm ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Métricas Resumo */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <p className="text-xs font-medium text-slate-500">Usuários Cadastrados</p>
            <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{counts.total}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <p className="text-xs font-medium text-slate-500">Aguardando Aprovação</p>
            <p
              className={`text-2xl font-bold mt-1 tabular-nums ${
                counts.pendente > 0 ? 'text-amber-600' : 'text-slate-900'
              }`}
            >
              {counts.pendente}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <p className="text-xs font-medium text-slate-500">Contas Ativas</p>
            <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{counts.ativo}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <p className="text-xs font-medium text-slate-500">Contas Bloqueadas</p>
            <p className="text-2xl font-bold text-red-700 mt-1 tabular-nums">{counts.bloqueado}</p>
          </div>
        </div>

        {/* Fila de Aprovação Rápida */}
        {pendingUsers.length > 0 && activeTab !== 'auditoria' && (
          <div className="bg-white rounded-xl border border-amber-300 p-6 space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Solicitações Pendentes de Aprovação ({pendingUsers.length})
              </h2>
              <p className="text-sm text-slate-600">
                Estes usuários confirmaram o e-mail e aguardam definição de papel e permissões para acessar o sistema.
              </p>
            </div>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {pendingUsers.map((pending) => (
                <div
                  key={pending.uid}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-slate-900">
                      {pending.displayName || 'Sem nome informado'}
                    </p>
                    <p className="text-xs text-slate-600">
                      {pending.email} · {formatProvider(pending.authProvider)} · Cadastro:{' '}
                      {formatFirestoreDate(pending.created_at)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={savingUid === pending.uid}
                      onClick={() =>
                        applyPermissionUpdate(
                          pending,
                          'servidor',
                          true,
                          DEFAULT_SERVIDOR_PERMISSIONS,
                          'Aprovação Rápida (Servidor SIM)',
                          'Acesso operacional global liberado para requisições, laudos, cadastros e RNC.'
                        )
                      }
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:bg-slate-400 whitespace-nowrap"
                    >
                      Aprovar como Servidor SIM
                    </button>
                    <button
                      type="button"
                      disabled={savingUid === pending.uid}
                      onClick={() =>
                        applyPermissionUpdate(
                          pending,
                          'visualizador',
                          true,
                          DEFAULT_VISUALIZADOR_PERMISSIONS,
                          'Aprovação Somente Leitura',
                          'Liberado apenas para consulta global.'
                        )
                      }
                      className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 disabled:bg-slate-200 whitespace-nowrap"
                    >
                      Somente Leitura
                    </button>
                    <button
                      type="button"
                      disabled={savingUid === pending.uid}
                      onClick={() => openEditor(pending)}
                      className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 whitespace-nowrap"
                    >
                      Personalizar
                    </button>
                    <button
                      type="button"
                      disabled={savingUid === pending.uid}
                      onClick={() =>
                        applyPermissionUpdate(
                          pending,
                          'bloqueado',
                          false,
                          EMPTY_PERMISSIONS,
                          'Bloqueio de Cadastro Pendente',
                          'Solicitação recusada e conta bloqueada.'
                        )
                      }
                      className="px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap"
                    >
                      Bloquear
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Painel Principal: Abas, Filtro e Tabela */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs font-medium">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'pendente', label: `Pendentes (${counts.pendente})` },
                  { id: 'admin', label: 'Administradores' },
                  { id: 'servidor', label: 'Servidores' },
                  { id: 'visualizador', label: 'Leitura' },
                  { id: 'bloqueado', label: 'Bloqueados' },
                  { id: 'auditoria', label: 'Auditoria' },
                ] as { id: FilterTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab !== 'auditoria' && (
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por nome, e-mail ou UID..."
                className="w-full lg:w-72 px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-700"
              />
            )}
          </div>

          {activeTab === 'auditoria' ? (
            <div className="overflow-x-auto">
              {loadingLogs ? (
                <p className="p-8 text-center text-sm text-slate-500">Carregando auditoria...</p>
              ) : auditLogs.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500">
                  Nenhuma alteração de segurança registrada ainda.
                </p>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Data</th>
                      <th className="py-3 px-4">Ação</th>
                      <th className="py-3 px-4">Usuário Alvo</th>
                      <th className="py-3 px-4">Alteração de Papel</th>
                      <th className="py-3 px-4">Responsável</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {formatFirestoreDate(log.created_at)}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{log.acao}</p>
                          {log.detalhes && (
                            <p className="text-xs text-slate-500 mt-0.5">{log.detalhes}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{log.alvo_email}</td>
                        <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {(log.role_anterior && ROLE_LABELS[log.role_anterior as UserRole]) ||
                            log.role_anterior ||
                            '—'}{' '}
                          &rarr;{' '}
                          <span className="font-semibold text-slate-900">
                            {(log.role_novo && ROLE_LABELS[log.role_novo as UserRole]) ||
                              log.role_novo ||
                              '—'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{log.ator_email}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              {loadingUsers ? (
                <p className="p-8 text-center text-sm text-slate-500">Carregando usuários...</p>
              ) : filteredUsers.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500">
                  Nenhum usuário encontrado para este filtro.
                </p>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Usuário</th>
                      <th className="py-3 px-4">Papel &amp; Status</th>
                      <th className="py-3 px-4">Permissões</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredUsers.map((item) => {
                      const isPrimaryAdmin =
                        (item.email || '').toLowerCase() === ADMIN_EMAIL;
                      const isSelf = item.uid === user?.uid;
                      const isItemActive =
                        item.role === 'admin' ||
                        (item.role !== 'pendente' &&
                          item.role !== 'bloqueado' &&
                          item.ativo !== false);

                      return (
                        <tr key={item.uid} className="hover:bg-slate-50">
                          <td className="py-3.5 px-4 align-top">
                            <p className="font-semibold text-slate-900">
                              {item.displayName || 'Sem nome cadastrado'}
                            </p>
                            <p className="text-xs text-slate-600">{item.email}</p>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {formatProvider(item.authProvider)} · Último acesso:{' '}
                              {formatFirestoreDate(item.last_login_at)}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <p className="font-medium text-slate-900">
                              {ROLE_LABELS[item.role] || item.role}
                            </p>
                            <p
                              className={`text-xs font-medium mt-0.5 ${
                                item.role === 'pendente'
                                  ? 'text-amber-700'
                                  : isItemActive
                                    ? 'text-emerald-700'
                                    : 'text-red-700'
                              }`}
                            >
                              {item.role === 'pendente'
                                ? 'Pendente de aprovação'
                                : isItemActive
                                  ? 'Acesso ativo'
                                  : 'Acesso bloqueado'}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 align-top text-xs text-slate-600 max-w-md">
                            {summarizePermissions(item)}
                          </td>
                          <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                            {isPrimaryAdmin || isSelf ? (
                              <span className="text-xs text-slate-400">
                                {isPrimaryAdmin ? 'Admin Principal' : 'Sua conta atual'}
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openEditor(item)}
                                  className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                                >
                                  Editar Permissões
                                </button>
                                {isItemActive ? (
                                  <button
                                    type="button"
                                    disabled={savingUid === item.uid}
                                    onClick={() =>
                                      applyPermissionUpdate(
                                        item,
                                        'bloqueado',
                                        false,
                                        EMPTY_PERMISSIONS,
                                        'Bloqueio de Usuário',
                                        'Acesso revogado pelo administrador.'
                                      )
                                    }
                                    className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50"
                                  >
                                    Bloquear
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={savingUid === item.uid}
                                    onClick={() =>
                                      applyPermissionUpdate(
                                        item,
                                        'servidor',
                                        true,
                                        DEFAULT_SERVIDOR_PERMISSIONS,
                                        'Reativação de Usuário',
                                        'Acesso reativado como Servidor / Fiscal.'
                                      )
                                    }
                                    className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-white border border-emerald-200 rounded-lg hover:bg-emerald-50 disabled:opacity-50"
                                  >
                                    Reativar
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>

        {/* Modal / Drawer de Edição de Permissões */}
        {editingUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <form
              onSubmit={handleSaveEditor}
              className="w-full max-w-xl bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Gerenciar Permissões de Acesso
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {editingUser.displayName || 'Usuário'} · {editingUser.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="text-sm text-slate-500 hover:text-slate-900"
                >
                  Fechar
                </button>
              </div>

              <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="edit-role"
                      className="block text-sm font-medium text-slate-700 mb-1"
                    >
                      Papel (Perfil RBAC)
                    </label>
                    <select
                      id="edit-role"
                      value={editRole}
                      onChange={(e) => handleRoleSelectChange(e.target.value as UserRole)}
                      className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="servidor">Servidor / Fiscal</option>
                      <option value="visualizador">Somente Leitura</option>
                      <option value="admin">Administrador</option>
                      <option value="pendente">Aguardando Aprovação</option>
                      <option value="bloqueado">Bloqueado</option>
                    </select>
                  </div>

                  <div className="flex items-end">
                    <label className="flex items-center gap-2.5 px-3 py-2 w-full border border-slate-200 rounded-lg cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editAtivo}
                        disabled={editRole === 'bloqueado' || editRole === 'pendente'}
                        onChange={(e) => setEditAtivo(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-slate-900"
                      />
                      <span className="text-sm font-medium text-slate-800">
                        Conta ativa no sistema
                      </span>
                    </label>
                  </div>
                </div>

                {editRole !== 'bloqueado' && editRole !== 'pendente' && (
                  <div className="space-y-2.5">
                    <p className="text-sm font-semibold text-slate-800">
                      Permissões Granulares por Módulo
                    </p>
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                      {PERMISSION_META.map((perm) => {
                        const forced =
                          editRole === 'admin' ||
                          (editRole === 'visualizador' && perm.key !== 'ver_todos_registros');
                        const checked =
                          editRole === 'admin'
                            ? true
                            : editRole === 'visualizador' && perm.key !== 'ver_todos_registros'
                              ? false
                              : editPerms[perm.key];

                        return (
                          <label
                            key={perm.key}
                            className={`p-3 flex items-start gap-3 ${
                              forced ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={forced}
                              onChange={(e) =>
                                setEditPerms((prev) => ({
                                  ...prev,
                                  [perm.key]: e.target.checked,
                                }))
                              }
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
                            />
                            <div>
                              <p className="text-sm font-medium text-slate-900">{perm.label}</p>
                              <p className="text-xs text-slate-500">{perm.description}</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingUid === editingUser.uid}
                  className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-400"
                >
                  {savingUid === editingUser.uid ? 'Salvando...' : 'Salvar Permissões'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
