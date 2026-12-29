import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { startTaps } from './app/tap.ts';
import { startTrail, tellMistake } from './app/trail.ts';
import { startOffline } from './app/update.ts';
import './app/app.css';

startTrail();
startTaps();
createRoot(document.getElementById('root')!, {
  onCaughtError: (e) => {
    tellMistake(e);
    if (import.meta.env.DEV) console.error(e);
  },
}).render(<StrictMode><App /></StrictMode>);
if (import.meta.env.PROD) void startOffline().catch(() => { /* the app still works, only not offline */ });
