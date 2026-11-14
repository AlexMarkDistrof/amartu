import React from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider } from './components/ThemeProvider';
const isDashboard = new URLSearchParams(window.location.search).has('dashboard');
const isBoard = new URLSearchParams(window.location.search).has('board');
const App = React.lazy(() =>
  isBoard
    ? import('./components/BoardGate')
    : isDashboard
      ? import('./components/Dashboard')
      : import('./components/Landing'),
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <React.Suspense
        fallback={
          <div className="app-loading" role="status">
            Загрузка Amartu…
          </div>
        }
      >
        <App />
      </React.Suspense>
    </ThemeProvider>
  </React.StrictMode>,
);
