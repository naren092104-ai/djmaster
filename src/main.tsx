import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (import.meta.env.DEV && 'serviceWorker' in navigator) {
	void navigator.serviceWorker.getRegistrations().then(async (registrations) => {
		if (registrations.length === 0) return;
		await Promise.all(registrations.map((registration) => registration.unregister()));
		window.location.reload();
	});
}

createRoot(document.getElementById('root')!).render(<App />);
