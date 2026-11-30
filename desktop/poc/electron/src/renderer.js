'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const status = document.getElementById('renderer-status');
  if (status) status.textContent = 'Loaded in an isolated, sandboxed renderer';
});
