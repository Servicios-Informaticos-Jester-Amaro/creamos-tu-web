import { useEffect, useState } from 'react';
import LandingPage from './components/LandingPage';
import FormularioDiagnostico from './components/FormularioDiagnostico';
import ChatPrivado from './components/ChatPrivado';
import Panel from './components/Panel';

function App() {
  // Enrutado mínimo: Vercel reescribe /diagnostico a index.html
  const [ruta, setRuta] = useState('');

  useEffect(() => {
    setRuta(window.location.pathname);
    const alCambiar = () => setRuta(window.location.pathname);
    window.addEventListener('popstate', alCambiar);
    return () => window.removeEventListener('popstate', alCambiar);
  }, []);

  if (ruta.replace(/\/$/, '') === '/diagnostico') {
    return <FormularioDiagnostico />;
  }

  if (ruta.replace(/\/$/, '') === '/chat') {
    return <ChatPrivado />;
  }

  if (ruta.replace(/\/$/, '') === '/panel') {
    return <Panel />;
  }

  return <LandingPage />;
}

export default App;
