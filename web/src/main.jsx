import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import * as S from './store.js';
import { isNative, isElectron } from './platform.js';
import { startSystemBars } from './systembars.js';
import { startFontScale } from './fontscale.js';
import './styles.css';

if (isNative) document.documentElement.classList.add('native');
if (isElectron) document.documentElement.classList.add('electron');

S.init().then(() => {
  createRoot(document.getElementById('root')).render(<App />);
  startSystemBars();
  startFontScale();
});

if (!isNative && !isElectron && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
