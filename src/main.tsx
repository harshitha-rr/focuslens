import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import './ui/style.css'

if (import.meta.env.MODE === 'e2e') import('./e2e-sim')
createRoot(document.getElementById('root')!).render(<App />)
