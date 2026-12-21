import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOut = () => signOut(auth);

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export async function readJsonResponse<T = Record<string, unknown>>(resp: Response): Promise<T> {
  const raw = await resp.text();
  if (!raw.trim()) {
    if (!resp.ok) {
      throw new Error(`Request failed (HTTP ${resp.status}). Please try again.`);
    }
    return {} as T;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    const isHtml = /^\s*</.test(raw);
    if (isHtml) {
      if (resp.status === 504 || resp.status === 408) {
        throw new Error('The server took too long to respond. Please try again in a moment.');
      }
      if (resp.status === 502 || resp.status === 503) {
        throw new Error('The service is temporarily unavailable or restarting. Please try again in a moment.');
      }
      throw new Error(`Unexpected response from the server (HTTP ${resp.status}). Please refresh and try again.`);
    }
    throw new Error(`Received an invalid response from the server (HTTP ${resp.status}).`);
  }
}
