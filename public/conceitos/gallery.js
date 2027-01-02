// The gallery of openings (conceitos/index.html): the buttons that play each one again.
document.querySelectorAll('[data-replay]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('iframe')[b.dataset.replay].contentWindow.postMessage('replay', location.origin);
}));
