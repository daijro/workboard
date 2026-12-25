const bundle = new URL('./mermaid.js', import.meta.url);

let ready;
let generation = 0;
function loadMermaid() {
  return ready ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = bundle;
    script.onload = () => resolve(window.mermaid);
    script.onerror = reject;
    document.head.append(script);
  });
}

export async function renderDiagrams() {
  const request = ++generation;
  const drawings = [...document.querySelectorAll('.drawing')];
  if (!drawings.length) return;
  let mermaid;
  try {
    [mermaid] = await Promise.all([loadMermaid(), document.fonts.ready]);
  } catch {
    ready = undefined;
    for (const drawing of drawings) drawing.dataset.error = 'true';
    return;
  }
  if (request !== generation) return;
  const style = getComputedStyle(document.body);
  const color = name => style.getPropertyValue('--' + name).trim();
  const text = color('text'), line = color('muted'), accent = color('ice'), panel = color('s2');
  mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
    theme: 'base', htmlLabels: false, fontFamily: color('font'),
    themeVariables: {
      darkMode: document.documentElement.dataset.theme === 'dark',
      background: color('bg'), primaryColor: panel, primaryTextColor: text,
      primaryBorderColor: accent, lineColor: line, textColor: text,
      secondaryColor: color('s1'), tertiaryColor: panel, edgeLabelBackground: color('s1'),
      actorBkg: panel, actorBorder: accent, actorTextColor: text, actorLineColor: line,
      signalColor: color('soft'), signalTextColor: text, labelTextColor: text,
      noteBkgColor: panel, noteTextColor: text, noteBorderColor: color('gold'),
      stateBkg: panel, stateLabelColor: text, transitionColor: line, transitionLabelColor: text,
      labelColor: text, fontSize: '14px',
    },
    sequence: { actorMargin: 28, width: 115, height: 44, mirrorActors: false },
    flowchart: { curve: 'linear', nodeSpacing: 20, rankSpacing: 30, padding: 11 },
  });
  for (const [index, drawing] of drawings.entries()) {
    if (request !== generation) return;
    const source = drawing.dataset.source ??= drawing.textContent;
    try {
      const overview = drawing.closest('.prose').querySelector(':scope > .reference');
      const compact = '---\nconfig:\n  flowchart:\n    padding: 5\n    rankSpacing: 18\n---\n';
      const { svg } = await mermaid.render(`graph-${request}-${index}`, overview ? compact + source : source);
      if (request !== generation) return;
      drawing.innerHTML = svg;
      delete drawing.dataset.error;
      const graphic = drawing.querySelector('svg');
      const width = graphic.viewBox.baseVal.width;
      if (!overview) graphic.style.minWidth = Math.min(695, Math.round(width * 0.85)) + 'px';
      drawing.setAttribute('aria-label', graphic.querySelector('title')?.textContent || 'Diagram');
    } catch (error) {

      drawing.dataset.error = 'true';
    }
  }
}
