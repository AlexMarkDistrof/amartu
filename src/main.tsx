import React from 'react';
import ReactDOM from 'react-dom/client';
const isDashboard = new URLSearchParams(window.location.search).has('dashboard');
const App = React.lazy(() =>
  isDashboard ? import('./components/Dashboard') : import('./components/BoardGate'),
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <React.Suspense fallback={<div role="status">Загрузка Amartu…</div>}>
      <App />
    </React.Suspense>
  </React.StrictMode>,
);
