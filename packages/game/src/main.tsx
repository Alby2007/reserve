import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { ArtPreview } from './ArtPreview';
import './styles.css';

const rootElement = document.getElementById('root');

if (rootElement === null) {
  throw new Error('Root element not found');
}

const showArtPreview = new URLSearchParams(window.location.search).has('art');

createRoot(rootElement).render(
  <StrictMode>{showArtPreview ? <ArtPreview /> : <App />}</StrictMode>,
);
