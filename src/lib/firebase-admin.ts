import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { cert } from 'firebase-admin/app';
import firebaseConfig from '../../firebase-applet-config.json';

const serviceAccountJson = process.env['FIREBASE_SERVICE_ACCOUNT_JSON'];
const serviceAccount = serviceAccountJson ? JSON.parse(serviceAccountJson) : undefined;

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
      ...(serviceAccount ? { credential: cert(serviceAccount) } : {}),
    });

export const adminAuth = getAuth(adminApp);
