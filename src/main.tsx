import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

try {
  const savedTheme = localStorage.getItem('nox_theme');
  if (savedTheme === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
} catch {
  // ignore storage error
}

createRoot(document.getElementById('root')!).render(<App />);
