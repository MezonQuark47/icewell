import '@fontsource-variable/climate-crisis';
import '@fontsource-variable/geologica';
import './ui/page.css';
import { DAppKitProvider } from '@mysten/dapp-kit-react';
import { createRoot } from 'react-dom/client';
import { dAppKit } from './app/net.ts';
import { App } from './ui/App.tsx';

createRoot(document.querySelector('#root')!).render(
  <DAppKitProvider dAppKit={dAppKit}>
    <App />
  </DAppKitProvider>,
);
