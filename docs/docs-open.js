try {
  const saved = JSON.parse(localStorage.getItem(document.querySelector('.brand').href+'docs-open') || '{}');
  for (const section of document.querySelectorAll('.sidenav details')) {
    if (section.dataset.section in saved && !section.querySelector('[aria-current]')) section.open = saved[section.dataset.section];
  }
  document.getElementById('sidenav').scrollTop = +sessionStorage.getItem('docs-scroll') || 0;
} catch {  }
