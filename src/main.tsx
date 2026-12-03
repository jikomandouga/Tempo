import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './design/tokens.css';
import './design/app.css';

registerSW({ immediate: true });

if (import.meta.env.DEV && new URLSearchParams(location.search).has('demo')) {
  void import('./dev/demo').then((m) => m.seedDemo(new URLSearchParams(location.search)));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
