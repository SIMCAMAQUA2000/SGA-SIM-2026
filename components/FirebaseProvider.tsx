'use client';

import React, { Component, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  auth,
  db,
  ensureUserProfile,
  getFriendlyFirestoreErrorMessage,
  isUserAdmin,
  resolveEffectivePermissions,
  testConnection,
  EMPTY_PERMISSIONS,
  type UserPermissions,
  type UserProfile,
} from '@/lib/firebase';
import { DRIVE_SCOPES } from '@/lib/googleDrive';

// In-memory only cache for Google Drive OAuth access token (never localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;
let lastDriveTokenUid: string | null = null;

interface AuthContextValue {
  user: User | null;
  isAuthReady: boolean;
  userProfile: UserProfile | null;
  profileLoading: boolean;
  isAdmin: boolean;
  canGlobalRead: boolean;
  isPendingApproval: boolean;
  isBlocked: boolean;
  permissions: UserPermissions;
  driveAccessToken: string | null;
  isDriveConnected: boolean;
  connectGoogleDrive: () => Promise<string>;
  clearDriveToken: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  sendResetPasswordEmail: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshUser: () => Promise<boolean>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  isAuthReady: false,
  userProfile: null,
  profileLoading: true,
  isAdmin: false,
  canGlobalRead: false,
  isPendingApproval: false,
  isBlocked: false,
  permissions: EMPTY_PERMISSIONS,
  driveAccessToken: null,
  isDriveConnected: false,
  connectGoogleDrive: async () => '',
  clearDriveToken: () => {},
  signInWithGoogle: async () => {},
  signInWithEmail: async () => {},
  registerWithEmail: async () => {},
  sendResetPasswordEmail: async () => {},
  resendVerificationEmail: async () => {},
  refreshUser: async () => false,
  logout: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class FirebaseErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Erro inesperado na aplicação.',
    };
  }

  render() {
    if (this.state.hasError) {
      const friendlyMessage = getFriendlyFirestoreErrorMessage(this.state.message);

      return (
        <div className="flex items-center justify-center min-h-screen bg-gray-100 p-6">
          <div className="max-w-lg w-full bg-white p-8 rounded-lg shadow-md text-center space-y-4">
            <h2 className="text-2xl font-bold text-red-600">Erro no Sistema</h2>
            <p className="text-sm text-gray-700 break-words">{friendlyMessage}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="px-6 py-2 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700"
            >
              Recarregar Página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function buildGoogleDriveProvider(options?: { loginHint?: string | null; forceConsent?: boolean }) {
  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = {
    include_granted_scopes: 'true',
  };
  if (options?.forceConsent) {
    params.prompt = 'consent';
  } else {
    params.prompt = 'select_account';
  }
  if (options?.loginHint) {
    params.login_hint = options.loginHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

export default function FirebaseProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [emailVerifiedTick, setEmailVerifiedTick] = useState(0);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(() => cachedDriveAccessToken);

  const clearDriveToken = useCallback(() => {
    cachedDriveAccessToken = null;
    lastDriveTokenUid = null;
    setDriveAccessToken(null);
  }, []);

  useEffect(() => {
    testConnection();
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setIsAuthReady(true);
      if (!currentUser) {
        cachedDriveAccessToken = null;
        lastDriveTokenUid = null;
        setDriveAccessToken(null);
        setUserProfile(null);
        setProfileLoading(false);
      } else {
        if (lastDriveTokenUid && lastDriveTokenUid !== currentUser.uid) {
          cachedDriveAccessToken = null;
          lastDriveTokenUid = null;
          setDriveAccessToken(null);
        }
        if (currentUser.emailVerified === false) {
          setUserProfile(null);
          setProfileLoading(false);
        } else {
          setProfileLoading(true);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  const currentUid = user?.uid ?? null;
  const currentVerified = Boolean(user && user.emailVerified !== false);

  useEffect(() => {
    if (!isAuthReady || !currentUid || !currentVerified) {
      return;
    }

    let active = true;
    let unsubscribeDoc: (() => void) | null = null;

    (async () => {
      if (auth.currentUser) {
        await ensureUserProfile(auth.currentUser);
      }
      if (!active) return;

      const userRef = doc(db, 'users', currentUid);
      unsubscribeDoc = onSnapshot(
        userRef,
        (snap) => {
          if (!active) return;
          if (snap.exists()) {
            setUserProfile(snap.data() as UserProfile);
          } else {
            setUserProfile(null);
          }
          setProfileLoading(false);
        },
        (err) => {
          if (!active) return;
          console.warn('[FirebaseProvider] Erro ao ler perfil do usuário:', err);
          setProfileLoading(false);
        }
      );
    })();

    return () => {
      active = false;
      if (unsubscribeDoc) unsubscribeDoc();
    };
  }, [isAuthReady, currentUid, currentVerified, emailVerifiedTick]);

  const signInWithGoogle = async () => {
    const provider = buildGoogleDriveProvider({ forceConsent: false });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedDriveAccessToken = credential.accessToken;
      lastDriveTokenUid = result.user.uid;
      setDriveAccessToken(credential.accessToken);
    }
  };

  const connectGoogleDrive = useCallback(async (): Promise<string> => {
    const current = auth.currentUser;
    if (!current) {
      const provider = buildGoogleDriveProvider({ forceConsent: true });
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Não foi possível obter autorização do Google Drive.');
      }
      cachedDriveAccessToken = credential.accessToken;
      lastDriveTokenUid = result.user.uid;
      setDriveAccessToken(credential.accessToken);
      return credential.accessToken;
    }

    const hasGoogleLinked = current.providerData.some((p) => p.providerId === 'google.com');
    const provider = buildGoogleDriveProvider({
      loginHint: hasGoogleLinked ? current.email : null,
      forceConsent: true,
    });

    const result = hasGoogleLinked
      ? await reauthenticateWithPopup(current, provider)
      : await linkWithPopup(current, provider);

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Acesso ao Google Drive não autorizado. Tente novamente e conceda permissão.');
    }

    cachedDriveAccessToken = credential.accessToken;
    lastDriveTokenUid = result.user.uid;
    setDriveAccessToken(credential.accessToken);
    return credential.accessToken;
  }, []);

  const signInWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const registerWithEmail = async (name: string, email: string, password: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const trimmedName = name.trim();
    if (trimmedName) {
      await updateProfile(cred.user, { displayName: trimmedName.slice(0, 200) });
    }
    await sendEmailVerification(cred.user);
  };

  const sendResetPasswordEmail = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  };

  const refreshUser = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    // Force refresh ID token so Firestore rules receive updated email_verified claim
    await auth.currentUser.getIdToken(true);
    setUser(auth.currentUser);
    setEmailVerifiedTick((t) => t + 1);
    if (auth.currentUser.emailVerified) {
      await ensureUserProfile(auth.currentUser);
      return true;
    }
    return false;
  };

  const logout = async () => {
    clearDriveToken();
    await signOut(auth);
  };

  const derived = useMemo(() => {
    const adminByEmail = isUserAdmin(user?.email);
    const isAdmin = adminByEmail || userProfile?.role === 'admin';
    const permissions = resolveEffectivePermissions(user?.email, userProfile);
    const canGlobalRead = isAdmin || permissions.ver_todos_registros;

    return {
      isAdmin,
      isBlocked: Boolean(
        !isAdmin &&
          userProfile &&
          (userProfile.role === 'bloqueado' ||
            (userProfile.role !== 'pendente' && userProfile.ativo === false))
      ),
      isPendingApproval: Boolean(!isAdmin && userProfile && userProfile.role === 'pendente'),
      permissions,
      canGlobalRead,
    };
  }, [user?.email, userProfile]);

  return (
    <FirebaseErrorBoundary>
      <AuthContext.Provider
        value={{
          user,
          isAuthReady,
          userProfile,
          profileLoading,
          isAdmin: derived.isAdmin,
          canGlobalRead: derived.canGlobalRead,
          isPendingApproval: derived.isPendingApproval,
          isBlocked: derived.isBlocked,
          permissions: derived.permissions,
          driveAccessToken,
          isDriveConnected: Boolean(driveAccessToken),
          connectGoogleDrive,
          clearDriveToken,
          signInWithGoogle,
          signInWithEmail,
          registerWithEmail,
          sendResetPasswordEmail,
          resendVerificationEmail,
          refreshUser,
          logout,
        }}
      >
        {children}
      </AuthContext.Provider>
    </FirebaseErrorBoundary>
  );
}
