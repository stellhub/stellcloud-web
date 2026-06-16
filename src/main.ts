import { bootstrapApp } from './app/app';
import './styles.css';

const root = document.querySelector<HTMLDivElement>('#app');

if (!root) {
  throw new Error('App root element was not found.');
}

bootstrapApp(root);
