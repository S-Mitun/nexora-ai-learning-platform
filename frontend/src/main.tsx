import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/globals.css';
import './styles/appearance.css'; // after Tailwind: it changes a few of its sizes
import { applyLook, storedLook } from './lib/appearance';

applyLook(storedLook(), false); // before the first paint, so the text size does not jump

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
