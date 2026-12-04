import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { initInstall, promptInstall } from './adapters/install';
import { toast } from './store/toast';
import App from './App';
import { ErrorBoundary } from './design/ErrorBoundary';
import { PetProvider } from './features/pet/usePet';
import { watchStorageErrors } from './db/storageErrors';
import './design/tokens.css';
import './design/app.css';

registerSW({ immediate: true });
watchStorageErrors();

// Offer installing once (alarms need Tempo open; an installed app is easier to keep open).
initInstall(() => {
  try {
    if (localStorage.getItem('tempo.installHint')) return;
    localStorage.setItem('tempo.installHint', '1');
  } catch {
    return;
  }
  toast({
    message: 'Tempoをアプリとしてインストールすると、閉じ忘れを防げてアラームを逃しにくくなります。',
    ttl: 15_000,
    action: { label: 'インストール', run: () => void promptInstall() },
  });
});

if (import.meta.env.DEV && new URLSearchParams(location.search).has('demo')) {
  void import('./dev/demo').then((m) => m.seedDemo(new URLSearchParams(location.search)));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <PetProvider>
        <App />
      </PetProvider>
    </ErrorBoundary>
  </StrictMode>,
);
