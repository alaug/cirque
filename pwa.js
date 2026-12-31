if ('serviceWorker' in navigator && window.isSecureContext &&
    (location.protocol === 'https:' || location.protocol === 'http:')) {
  navigator.serviceWorker.register('sw.js').catch(error => {
    console.error('Cirque offline support could not be enabled.', error);
  });
}
