// Apply the saved theme before rendering. Storage may be unavailable on file://.
try {
  document.documentElement.dataset.theme = localStorage.getItem('tr-theme') === 'light' ? 'light' : 'dark';
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.content = document.documentElement.dataset.theme === 'light' ? '#F4EDE0' : '#0D0D0F';
} catch (_) { /* The default dark theme remains usable without storage. */ }
