import { renderDiagrams } from './diagrams.js';
import { icon } from './icons.js';

const root = document.querySelector('.brand').href;
const theme = document.querySelector('#theme');
function showTheme() {
  theme.title = 'Switch to ' + (document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') + ' mode';
  theme.setAttribute('aria-label', theme.title);
}
theme.addEventListener('click', () => {
  const value = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = value;
  try { localStorage.setItem('docs-theme', value); } catch {}
  showTheme();
  renderDiagrams();
});
showTheme();

function revealReference(target) {
  const reference = target?.closest('details.reference');
  if (reference) reference.open = true;
}

// Rendering SVGs above a deep link changes the target's document position.
// Restore the requested position only if the reader hasn't moved on.
async function drawPage(scrollPosition) {
  if (!document.querySelector('.prose input')) filterTables()
  const destination = location.href;
  const target = document.getElementById(location.hash.slice(1));
  revealReference(target);
  const pending = new AbortController();
  for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    addEventListener(event, () => pending.abort(), { signal: pending.signal, passive: true });
  }
  try {
    await renderDiagrams();
    const anchor = target ?? document.getElementById(location.hash.slice(1));
    await new Promise(requestAnimationFrame);
    await document.fonts.ready;
    if (pending.signal.aborted || location.href !== destination) return;
    if (scrollPosition != null) scrollTo({ top: scrollPosition, behavior: 'instant' });
    else if (anchor?.isConnected) anchor.scrollIntoView({ behavior: 'instant' });
  } finally {
    pending.abort();
  }
}
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
document.addEventListener('click', async (event) => {
  const copy = event.target.closest('.code-copy');
  if (copy) {
    await navigator.clipboard.writeText(copy.parentElement.querySelector('pre').textContent.replace(/\n$/, ''));
    copy.lastChild.textContent = 'Copied';
    setTimeout(() => { copy.lastChild.textContent = 'Copy'; }, 1500);
  }
});
for (const section of $$('.sidenav details')) section.addEventListener('toggle', () => {
  try {
    const saved = JSON.parse(localStorage.getItem(root+'docs-open') || '{}');
    saved[section.dataset.section] = section.open;
    localStorage.setItem(root+'docs-open', JSON.stringify(saved));
  } catch {  }
});

for (const name of $$('.sidenav summary > a')) name.addEventListener('click', () => { name.closest('details').open = true; });

const sidenav = document.getElementById('sidenav');
try { sidenav.scrollTop = +sessionStorage.getItem('docs-scroll') || 0; } catch {  }
addEventListener('pagehide', () => { try { sessionStorage.setItem('docs-scroll', sidenav.scrollTop); } catch {  } });

const toggle = document.querySelector('.nav-toggle');
const behind = $$('main, .toc, footer');
const isOpen = () => document.body.classList.contains('nav-open');
const pages = (open) => {
  document.body.classList.toggle('nav-open', open);
  toggle.setAttribute('aria-expanded', open);
  for (const part of behind) part.inert = open;
};
toggle.addEventListener('click', () => pages(!isOpen()));
sidenav.addEventListener('click', (event) => { if (event.target.closest('a')) pages(false); });
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !isOpen() || event.target.tagName === 'INPUT') return;
  pages(false);
  toggle.focus();
});
matchMedia('(max-width: 1000px)').addEventListener('change', () => pages(false));

const picker = document.querySelector('.section-picker select');
picker.addEventListener('change', () => {
  const heading = document.getElementById(picker.value);
  picker.selectedIndex = 0;
  if (!heading) return;
  revealReference(heading);
  location.hash = heading.id;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ behavior: 'instant' });
});

let links, headings, activeHeading;
const mark = () => {
  let current;
  const top = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + 10;
  for (const heading of headings) {
    const distance = heading.getBoundingClientRect().top - top;
    if (distance > 0 && distance > parseFloat(getComputedStyle(heading).scrollMarginTop)) break;
    current = heading;
  }
  if (activeHeading === current) return;
  activeHeading = current;
  for (const link of links) {
    const active = current && decodeURIComponent(link.hash.slice(1)) === current.id;
    link.classList.toggle('on', !!active);
    if (!active) {
      link.removeAttribute('aria-current');
      continue;
    }
    link.setAttribute('aria-current', 'location');
    const pane = link.closest('.toc');
    const bounds = pane.getBoundingClientRect();
    const rect = link.getBoundingClientRect();
    if (rect.bottom > bounds.bottom || rect.top < bounds.top) {
      pane.scrollTop += rect.top - bounds.top - bounds.height / 2;
    }
  }
};
const readToc = () => {
  const expanded = document.querySelector('details.reference')?.open;
  for (const item of $$('.toc [data-reference]')) item.hidden = !expanded;
  links = $$('.toc li:not([hidden]) a');
  headings = links.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1)))).filter(Boolean);
  picker.replaceChildren(new Option('On this page', ''), ...links.map(link => {
    const label = (link.closest('.sub') ? '— ' : '') + link.textContent;
    return new Option(label, decodeURIComponent(link.hash.slice(1)));
  }));
  picker.parentElement.hidden = !links.length;
  document.querySelector('.toc').scrollTop = 0;
  mark();
};
addEventListener('scroll', mark, { passive: true });
document.addEventListener('toggle', event => {
  if (!event.target.matches('details.reference')) return;
  const reference = event.target;
  const selected = document.getElementById(location.hash.slice(1));
  const url = !reference.open && selected && reference.contains(selected)
    ? location.pathname + location.search : location.href;
  history.replaceState({ ...history.state, referenceOpen: reference.open }, '', url);
  readToc();
}, true);
addEventListener('hashchange', () => revealReference(document.getElementById(location.hash.slice(1))));
readToc();

function filterTables() {
  for (const table of $$('.table')) {
    const rows = $$('tbody tr', table)
    if (rows.length < 8) continue
    const input = document.createElement('input')
    input.type = 'search'
    input.placeholder = 'Filter rows'
    input.setAttribute('aria-label', input.placeholder)
    input.oninput = () => {
      const terms = input.value.toLowerCase().split(/\s+/)
      for (const row of rows) {
        const text = row.textContent.toLowerCase()
        row.hidden = !terms.every(term => text.includes(term))
      }
    }
    table.before(input)
  }
}

const main = document.querySelector('main'), toc = document.querySelector('.toc');

const act = async (name, args) => {
  const response = await fetch(root + 'action', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, args }) }).catch(() => { throw Error('Not connected. Copy your text, then reload to sign in again.'); });
  if (!response.ok) throw Error(await response.text() || 'Sign in again');
  return response.json();
};
let typed;
const unsaved = () => typed?.isConnected && typed.value !== typed.defaultValue;
addEventListener('beforeunload', event => { if (unsaved()) event.preventDefault(); });
function edit(route, page, text, version) {
  const form = document.createElement('form');
  form.className = 'edit';
  form.innerHTML = '<h1></h1><p></p><textarea aria-label="Page in Markdown" spellcheck="true"></textarea><input aria-label="What changed" maxlength="120" placeholder="What changed? Optional"><p role="alert" hidden></p><div><button>' + icon('check') + 'Save</button><button type="button">' + icon('x') + 'Cancel</button></div>';
  typed = form.querySelector('textarea');
  form.querySelector('h1').textContent = version ? 'Earlier version' : 'Edit page';
  form.querySelector('p').textContent = version ? version + '. Save to bring it back.' : 'Every earlier version is kept.';
  typed.defaultValue = page.text;
  typed.value = text;
  form.onsubmit = async event => {
    event.preventDefault();
    event.submitter.disabled = true;
    const note = form.querySelector('input').value.trim();
    try {
      await act('edit_doc', { route, text: typed.value, revision: page.revision, ...(note && { note }) });
      typed.defaultValue = typed.value;
      location.reload();
    } catch (error) {
      const alert = form.querySelector('[role=alert]');
      alert.textContent = error.message;
      alert.hidden = false;
      event.submitter.disabled = false;
    }
  };
  form.querySelector('[type=button]').onclick = () => location.reload();
  main.querySelector('.prose').replaceChildren(form);
  scrollTo(0, 0);
  typed.setSelectionRange(0, 0);
  typed.focus();
  typed.scrollTop = 0;
}
const when = at => at ? new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'As imported';
main.addEventListener('click', async event => {
  const button = event.target.closest('.who button');
  if (!button) return;
  const { route } = button.parentElement.dataset, { do: action, version } = button.dataset;
  try {
    if (action === 'open' && !confirm('Everyone on this project will be able to read this page. Continue?')) return;
    if (action === 'open' || action === 'close') {
      await act('page', { route, open: action === 'open' });
      return location.reload();
    }
    const page = await act('read_doc', { route });
    if (action === 'edit') return edit(route, page, page.text);
    if (version) return edit(route, page, (await act('read_doc', { route, version: Number(version) })).text, button.textContent);
    button.replaceWith(...page.versions.slice(1).flatMap(({ version, at, by, note }) => {
      const link = document.createElement('button');
      link.type = 'button';
      link.dataset.version = version;
      link.textContent = [when(at), by && (by.agent === 'Web' ? by.person : by.agent), at && note].filter(Boolean).join(' · ');
      return [document.createElement('br'), link];
    }));
  } catch (error) { button.after(' ' + error.message); }
});
const pathOf = (url) => url.pathname.replace(/\/$/, '');
const fetched = new Map();
const fetchPage = (url) => {
  const path = pathOf(url);
  if (!fetched.has(path)) {
    fetched.set(path, fetch(url.pathname).then((response) => (response.ok ? response.text() : Promise.reject(response.status))));
    fetched.get(path).catch(() => fetched.delete(path));
  }
  return fetched.get(path);
};
const docsLink = (target) => {
  const link = target.closest?.('.docs-shell a[href], .search a[href]');
  if (!link || link.target || link.hasAttribute('download')) return null;
  const url = new URL(link.href);
  return url.origin === location.origin && url.pathname.startsWith(new URL('docs/', root).pathname) ? url : null;
};
let shown = pathOf(location), turn = 0;
// Cache the original markup before enhancing it with filters and diagrams.
fetched.set(shown, Promise.resolve(document.documentElement.outerHTML));
drawPage();
async function go(url, back, scrollPosition) {
  if (unsaved() && !confirm('Leave without saving your changes?')) {
    if (back) history.forward();
    return;
  }
  const mine = ++turn;
  for (const link of $$('[aria-current]', sidenav)) link.removeAttribute('aria-current');
  sidenav.querySelector('.here')?.classList.remove('here');
  const here = $$('li > a, summary > a', sidenav).find(link => pathOf(link) === pathOf(url));
  if (here) {
    here.setAttribute('aria-current', 'page');
    here.closest('summary')?.classList.add('here');
    for (let section = here.closest('details'); section; section = section.parentElement.closest('details')) {
      section.open = true;
    }
  }
  let next;
  try {
    next = new DOMParser().parseFromString(await fetchPage(url), 'text/html');
    if (!next.querySelector('main > .prose') || !next.querySelector('.toc')) throw new Error('not a docs page');
  } catch {
    if (back) location.reload(); else location.assign(url);
    return;
  }
  if (mine !== turn) return;
  if (!back) {
    history.replaceState({ ...history.state, scrollPosition: scrollY }, '');
    history.pushState(null, '', url);
  }
  main.replaceChildren(...next.querySelector('main').childNodes);
  toc.replaceChildren(...next.querySelector('.toc').childNodes);
  document.title = next.title;
  if (back && history.state?.referenceOpen) revealReference(main.querySelector('details.reference'));
  drawPage(scrollPosition);
  shown = pathOf(url);
  for (const close of closeSearches) close();
  const target = url.hash && document.getElementById(decodeURIComponent(url.hash.slice(1)));
  if (scrollPosition != null || !target) scrollTo({ top: scrollPosition ?? 0, behavior: 'instant' });
  else target.scrollIntoView({ behavior: 'instant' });
  readToc();
  const heading = target || main.querySelector('h1') || main;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = docsLink(event.target);
  if (!url || (pathOf(url) === shown && url.hash)) return;
  event.preventDefault();
  if (pathOf(url) !== shown) return go(url);
  history.replaceState(null, '', url);
  scrollTo({ top: 0, behavior: 'instant' });
});
addEventListener('popstate', (event) => { if (pathOf(location) !== shown) go(new URL(location.href), true, event.state?.scrollPosition); });
let settled;
addEventListener('scroll', () => {
  clearTimeout(settled);
  settled = setTimeout(() => history.replaceState({ ...history.state, scrollPosition: scrollY }, ''), 150);
}, { passive: true });
// Loads a page ahead once the pointer rests on its link. Very long pages wait for the click.
const heavy = new Set($$('[data-heavy]', sidenav).map(pathOf));
let resting;
for (const type of ['pointerover', 'focusin']) document.addEventListener(type, (event) => {
  clearTimeout(resting);
  const url = docsLink(event.target);
  if (url && pathOf(url) !== shown && !heavy.has(pathOf(url))) resting = setTimeout(() => fetchPage(url).catch(() => {}), 60);
});

let index;
const load = () => (index ??= fetch(root + 'docs/search.json').then(response => response.json()).catch(() => {
  index = undefined;
  return null;
}));
const escape = text => text.replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[character]));
const closeSearches = [];
for (const box of $$('.search')) {
  const input = box.querySelector('input'), results = box.querySelector('.search-results');
  let active = -1, query = 0;
  function close() {
    query++;
    results.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    results.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    active = -1;
  }
  closeSearches.push(close);
  function select(hits, position) {
    active = position;
    hits.forEach((hit, index) => hit.setAttribute('aria-selected', String(index === active)));
    input.setAttribute('aria-activedescendant', hits[active].id);
    hits[active].scrollIntoView({ block: 'nearest' });
  }
  box.addEventListener('focusout', event => {
    if (!box.contains(event.relatedTarget)) close();
  });
  results.addEventListener('click', close);
  async function search(direction = 0) {
    close();
    const request = query;
    const words = [...new Set(input.value.toLowerCase().split(/\s+/).filter(Boolean))];
    if (!words.length) return;
    const hits = [];
    const pages = await load();
    if (request !== query) return;
    for (const page of pages ?? []) {
      const title = page.title.toLowerCase();
      const terms = words.filter(word => !title.includes(word));
      const documentText = page.text.toLowerCase();
      if (!terms.every(word => documentText.includes(word))) continue;
      // Prefer a section covering all non-title terms, then the strongest partial match.
      const sections = [['', '', 0], ...page.headings];
      let best;
      for (const [position, [id, heading, start]] of sections.entries()) {
        const body = page.text.slice(start, sections[position + 1]?.[2]);
        const text = body.toLowerCase();
        const found = terms.filter(word => text.includes(word));
        const inHeading = found.filter(word => heading.toLowerCase().includes(word));
        const rank = found.length * (terms.length + 1) + inHeading.length;
        if (best && rank <= best.rank) continue;
        const at = Math.max(0, text.indexOf(found[0] ?? words[0]) - 40);
        best = {
          rank, score: (words.length - terms.length) * 20 + inHeading.length * 8 + found.length,
          url: page.url + (id ? '#' + id : ''), title: heading ? page.title + ' · ' + heading : page.title,
          snippet: (at ? '…' : '') + body.slice(at, at + 120),
        };
      }
      hits.push(best);
    }
    hits.sort((first, second) => second.score - first.score);
    const mark = new RegExp(`(${words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    results.innerHTML = hits.slice(0, 8).map((hit, i) =>
      `<a class="hit" role="option" aria-selected="false" tabindex="-1" id="${results.id}-${i}" href="${hit.url}">` +
      `<b>${escape(hit.title)}</b><span>${escape(hit.snippet).replace(mark, '<mark>$1</mark>')}</span></a>`).join('')
      || `<p class="empty" role="option" aria-disabled="true">${pages ? 'No results' : 'Search unavailable. Try again.'}</p>`;
    results.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (direction && hits.length) {
      const options = $$('.hit', results);
      select(options, direction > 0 ? 0 : options.length - 1);
    }
  }
  input.addEventListener('focus', () => { load(); search(); });
  input.addEventListener('input', () => search());
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const hits = $$('.hit', results);
    if (event.key === 'Escape') {
      event.preventDefault();
      if (results.hidden && isOpen()) { pages(false); toggle.focus(); }
      else if (results.hidden) input.blur();
      else close();
      return;
    }
    if (event.key === 'Enter' && !results.hidden) {
      event.preventDefault();
      (hits[active] ?? hits[0])?.click();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (results.hidden) return search(event.key === 'ArrowDown' ? 1 : -1);
    if (!hits.length) return;
    select(hits, event.key === 'ArrowDown' ? (active + 1) % hits.length : (active < 1 ? hits.length - 1 : active - 1));
  });
  document.addEventListener('click', (event) => { if (!box.contains(event.target)) close(); });
}
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
  event.preventDefault();
  if (matchMedia('(max-width: 1000px)').matches) pages(true);
  document.querySelector('.search input').focus();
});
