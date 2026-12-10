import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Amplify } from 'aws-amplify';
import 'bootstrap/dist/css/bootstrap.min.css';
import App from './App';
import { loadConfig } from './config';

const root = document.getElementById('root')!;

loadConfig()
  .then((cfg) => {
    Amplify.configure({
      Auth: { Cognito: { userPoolId: cfg.userPoolId, userPoolClientId: cfg.userPoolClientId } },
    });
    createRoot(root).render(<StrictMode><App /></StrictMode>);
  })
  .catch((err: Error) => {
    root.innerHTML = `<p style="padding:2rem;font-family:sans-serif">Error cargando la configuración: ${err.message}</p>`;
  });
