import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

if (import.meta.env.DEV) {
  // Debug handles for local testing only (not included in production builds).
  import('./state/store').then(({ useApp }) => { (window as unknown as { __app: unknown }).__app = useApp; });
  import('./engine/heartbeat').then(({ heartbeat }) => { (window as unknown as { __hb: unknown }).__hb = heartbeat; });
}
