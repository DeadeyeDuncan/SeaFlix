import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './styles/globals.css';
import { useThemeStore } from './stores/themeStore';

// Keep data-theme attribute in sync outside React tree
useThemeStore.subscribe((state) => {
  if (state.currentThemeId === 'pirate') {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = state.currentThemeId;
  }
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
