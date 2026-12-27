import { createSimulator } from './simulator.js';

const loading = document.getElementById('loading');

try {
  await createSimulator();
  loading.hidden = true;
} catch (error) {
  loading.textContent = 'Nie udało się uruchomić symulatora. Odśwież stronę, aby spróbować ponownie.';
  console.error(error);
}
