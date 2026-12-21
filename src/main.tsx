import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register VitePWA service worker for offline shell caching & Android APK / PWABuilder readiness
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(<App />);
