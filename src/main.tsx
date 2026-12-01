import {ApplicationErrorBoundary} from './components/common/ApplicationErrorBoundary';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

window.addEventListener('vite:preloadError',event=>{
  const last=Number(sessionStorage.getItem('inventory_asset_reload') || 0);
  if (Date.now()-last>60000) { event.preventDefault(); sessionStorage.setItem('inventory_asset_reload',String(Date.now())); window.location.reload(); }
});
createRoot(document.getElementById('root')!).render(<ApplicationErrorBoundary><App /></ApplicationErrorBoundary>);
