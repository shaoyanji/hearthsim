// Tiny shell: registers the service worker, then lazy-loads the game modules.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
import('./app.js').catch((e) => {
  console.error(e);
  document.querySelector('#boot small').textContent = 'Failed to start: ' + e.message;
});
