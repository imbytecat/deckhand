// Applies the saved theme before the first paint, so a dark page never flashes white. Kept in step with
// src/lib/theme.ts, which takes over once the app has loaded. Not inline: the CSP forbids inline scripts.
;(function () {
  var saved = localStorage.getItem('theme')
  var dark = saved === 'dark' || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
})()
