import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/bricolage-grotesque';
import '../styles.css';
import './widget.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { inPhone } from './phone';
import { Sheet } from './Sheet';

createRoot(document.getElementById('root')!).render(<StrictMode>{inPhone ? <Sheet /> : <p className="p-6">Cette page s’ouvre depuis le widget d’Alvéa.</p>}</StrictMode>);
