import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { BrawnProvider } from './lib/store';
import { ToastProvider } from './lib/toast';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <BrawnProvider>
        <App />
      </BrawnProvider>
    </ToastProvider>
  </StrictMode>,
);
