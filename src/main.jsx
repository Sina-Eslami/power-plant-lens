/**
 * Entry point. DataProvider loads the shared, dataset-wide files once;
 * App waits for them and then mounts the SelectionProvider (shared selection
 * state) around the views, so URL codes can be validated against the data.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import './design/tokens.css';
import './app.css';
import App from './App.jsx';
import { DataProvider } from './state/data.jsx';
import { applyDataTokens } from './design/tokens.js';

applyDataTokens(); // fuel palette + sequential ramp → CSS custom properties

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <DataProvider>
      <App />
    </DataProvider>
  </React.StrictMode>,
);
