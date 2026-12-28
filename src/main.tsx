import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { startOffline } from './app/update.ts';
import './app/app.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
if (import.meta.env.PROD) void startOffline().catch(() => { /* the app still works, only not offline */ });
