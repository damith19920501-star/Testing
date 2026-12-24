import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { WORKSPACE_SCOPES } from './types';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

// Keep the user signed in across refreshes and mobile switches until explicit sign-out.
setPersistence(auth, browserLocalPersistence).catch(() => {
  // Fallback silently to default persistence if storage is restricted.
});

const provider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));

// Strictly in-memory OAuth access token cache — never stored in localStorage/sessionStorage.
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess: (user: User, token: string | null) => void,
  onAuthFailure: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      // Keep the user inside their workspace as long as Firebase Auth has an active session,
      // even if the short-lived in-memory Google API token needs refreshing after a reload.
      onAuthSuccess(user, cachedAccessToken);
    } else {
      cachedAccessToken = null;
      onAuthFailure();
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string }> => {
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Failed to retrieve Google access token.');
  }
  cachedAccessToken = credential.accessToken;
  return { user: result.user, accessToken: cachedAccessToken };
};

export const clearAccessToken = () => {
  cachedAccessToken = null;
};

export const getAccessToken = (): string | null => cachedAccessToken;

export const logout = async () => {
  cachedAccessToken = null;
  await auth.signOut();
};
