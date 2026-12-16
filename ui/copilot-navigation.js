const WORKSPACE_IDS = Object.freeze({
  create: 'createView',
  manage: 'manageView',
  connections: 'connectionsView'
});

const WORKSPACE_LABELS = Object.freeze({
  create: ['create', 'create new', 'crear', 'crear nuevo'],
  manage: ['manage', 'manage workers', 'workers', 'gestionar', 'gestionar workers'],
  connections: ['connections', 'cloudflare connections', 'conexiones', 'conexiones cloudflare']
});

const CANDIDATE_SELECTOR = [
  '[data-falco-anchor]',
  '[data-falco-nav-label]',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'section[aria-label]',
  '[role="region"][aria-label]'
].join(',');

const STOP_WORDS = new Set([
  'a', 'al', 'and', 'are', 'at', 'de', 'del', 'donde', 'esta', 'el', 'en', 'for', 'go', 'is', 'la', 'las', 'lleva',
  'lo', 'los', 'me', 'my', 'of', 'open', 'please', 'por', 'show', 'take', 'the', 'there', 'to', 'where',
  'with', 'ir', 'abre', 'abrir', 'busca', 'buscar', 'llevar', 'llevame', 'muestra', 'muestrame', 'muéstrame', 'navega', 'navegar', 'scroll', 'up', 'down',
  'seccion', 'sección', 'panel', 'apartado', 'hasta', 'quiero'
]);

const clean = (value, max = 160) => String(value ?? '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max);

export function normalizeNavigationText(value) {
  return clean(value, 240)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(token => token && !STOP_WORDS.has(token))
    .join(' ');
}

function attr(element, name) {
  return element?.getAttribute?.(name) ?? '';
}

function splitAliases(value) {
  return String(value ?? '').split(/[|;]/).map(item => clean(item, 100)).filter(Boolean);
}

function firstHeading(element) {
  return element?.querySelector?.('h1,h2,h3,h4,h5,h6') ?? null;
}

function candidateLabels(element) {
  const explicit = clean(attr(element, 'data-falco-nav-label'), 120);
  const aria = clean(attr(element, 'aria-label'), 120);
  const heading = clean(firstHeading(element)?.textContent, 120);
  const text = clean(element?.textContent, 120);
  const id = clean(element?.id, 100).replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  const aliases = splitAliases(attr(element, 'data-falco-nav-aliases'));
  const primary = explicit || aria || heading || text;
  return [...new Set([primary, ...aliases, id].filter(Boolean))];
}

function isInsideExplicitAnchor(element) {
  if (attr(element, 'data-falco-anchor')) return false;
  let parent = element?.parentElement;
  while (parent) {
    if (attr(parent, 'data-falco-anchor')) return true;
    parent = parent.parentElement;
  }
  return false;
}

function isCandidate(element) {
  if (!element || isInsideExplicitAnchor(element)) return false;
  const tag = String(element.tagName ?? '').toLowerCase();
  return Boolean(
    attr(element, 'data-falco-anchor') ||
    attr(element, 'data-falco-nav-label') ||
    /^h[1-6]$/.test(tag) ||
    (tag === 'section' && attr(element, 'aria-label')) ||
    (attr(element, 'role') === 'region' && attr(element, 'aria-label'))
  );
}

function scoreLabel(target, label, { anchor = false, alias = false } = {}) {
  const query = normalizeNavigationText(target);
  const normalized = normalizeNavigationText(label);
  if (!query || !normalized) return 0;
  if (query === normalized) return anchor ? 104 : alias ? 102 : 100;
  if (normalized.startsWith(query) || normalized.includes(` ${query}`)) return 88;
  if (query.startsWith(normalized) || query.includes(` ${normalized}`)) return 82;
  const queryTokens = new Set(query.split(' '));
  const labelTokens = new Set(normalized.split(' '));
  const overlap = [...queryTokens].filter(token => labelTokens.has(token)).length;
  const ratio = overlap / Math.max(queryTokens.size, labelTokens.size);
  if (queryTokens.size > 1 && overlap >= 2 && ratio >= 0.55) return 58 + Math.round(ratio * 30);
  if (queryTokens.size === 1 && overlap === 1 && queryTokens.values().next().value.length >= 5) return 64;
  return 0;
}

export function scoreNavigationCandidate(target, candidate) {
  const labels = Array.isArray(candidate?.labels) ? candidate.labels : [];
  let best = 0;
  let matchedLabel = '';
  for (const label of labels) {
    const isAlias = candidate.aliases?.includes(label) === true;
    const score = scoreLabel(target, label, { anchor: Boolean(candidate.anchor), alias: isAlias });
    if (score > best) {
      best = score;
      matchedLabel = label;
    }
  }
  return { score: best, matchedLabel };
}

function viewForElement(element, documentRef) {
  let current = element;
  while (current) {
    for (const [view, id] of Object.entries(WORKSPACE_IDS)) {
      if (current.id === id) return view;
    }
    current = current.parentElement;
  }
  const active = activeWorkspace(documentRef);
  return active || 'global';
}

function activeWorkspace(documentRef) {
  for (const [view, id] of Object.entries(WORKSPACE_IDS)) {
    const root = documentRef?.getElementById?.(id);
    if (root && !root.hidden && attr(root, 'aria-hidden') !== 'true') return view;
  }
  return '';
}

function workspaceRoot(element, documentRef) {
  let current = element;
  while (current) {
    if (Object.values(WORKSPACE_IDS).includes(current.id)) return current;
    current = current.parentElement;
  }
  return documentRef?.body ?? null;
}

function hiddenAncestor(element, stopAt) {
  let current = element;
  while (current) {
    if (current.hidden || current.inert || attr(current, 'aria-hidden') === 'true') return current;
    const style = current.style;
    if (style?.display === 'none' || style?.visibility === 'hidden') return current;
    const tag = String(current.tagName ?? '').toLowerCase();
    if (tag === 'details' && current !== element && current.open !== true) return current;
    if (current === stopAt) break;
    current = current.parentElement;
  }
  return null;
}

function closedDetailsAncestor(element, stopAt) {
  let current = element;
  while (current && current !== stopAt) {
    if (current !== element && String(current.tagName ?? '').toLowerCase() === 'details' && current.open !== true) return current;
    current = current.parentElement;
  }
  return null;
}

function isVisible(element, documentRef, stopAt = null) {
  if (!element || hiddenAncestor(element, stopAt ?? documentRef?.body)) return false;
  if (typeof element.getClientRects === 'function' && element.getClientRects().length === 0) {
    // A detached/fake DOM may not implement layout; real browser elements do.
    if (element.isConnected === false) return false;
    if (element.ownerDocument?.defaultView) return false;
  }
  return true;
}

function labelsAlongAncestors(element, stopAt) {
  const labels = [];
  let current = element;
  while (current) {
    labels.push(...candidateLabels(current));
    if (current === stopAt) break;
    current = current.parentElement;
  }
  return labels;
}

function scopeMatches(candidate, scope, documentRef) {
  if (!scope) return true;
  const normalized = normalizeNavigationText(scope);
  if (!normalized) return true;
  const view = candidate.view;
  if (WORKSPACE_LABELS[view]?.some(label => normalizeNavigationText(label) === normalized)) return true;
  const root = workspaceRoot(candidate.element, documentRef);
  return labelsAlongAncestors(candidate.element, root).some(label => {
    const item = normalizeNavigationText(label);
    return item === normalized || item.includes(normalized) || normalized.includes(item);
  });
}

function getCandidates(documentRef) {
  const elements = [...(documentRef?.querySelectorAll?.(CANDIDATE_SELECTOR) ?? [])].filter(isCandidate);
  return elements.map(element => {
    const aliases = splitAliases(attr(element, 'data-falco-nav-aliases'));
    const labels = candidateLabels(element);
    return {
      element,
      anchor: Boolean(attr(element, 'data-falco-anchor')),
      aliases,
      labels,
      view: viewForElement(element, documentRef),
      anchorId: attr(element, 'data-falco-anchor')
    };
  }).filter(candidate => candidate.labels.length);
}

function rankCandidates(target, candidates, scope, documentRef, activeView) {
  return candidates
    .filter(candidate => scopeMatches(candidate, scope, documentRef))
    .map(candidate => {
      const match = scoreNavigationCandidate(target, candidate);
      const visible = isVisible(candidate.element, documentRef, workspaceRoot(candidate.element, documentRef));
      const currentViewBoost = candidate.view === activeView && visible ? 2 : 0;
      return { ...candidate, ...match, visible, score: match.score + currentViewBoost };
    })
    .filter(candidate => candidate.score >= 64)
    .sort((a, b) => b.score - a.score || Number(b.visible) - Number(a.visible));
}

function waitForPaint(windowRef) {
  const raf = windowRef?.requestAnimationFrame?.bind(windowRef);
  if (!raf) return Promise.resolve();
  return new Promise(resolve => raf(() => raf(resolve)));
}

function nearestScrollableAncestor(element, windowRef) {
  let current = element?.parentElement;
  while (current && current !== element.ownerDocument?.body && current !== element.ownerDocument?.documentElement) {
    const style = windowRef?.getComputedStyle?.(current);
    const overflow = `${style?.overflowY ?? ''} ${style?.overflow ?? ''}`;
    if (/(auto|scroll|overlay)/i.test(overflow) && current.scrollHeight > current.clientHeight + 2) return current;
    current = current.parentElement;
  }
  return null;
}

function scrollToElement(element, alignment, windowRef) {
  const behavior = windowRef?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'instant' : 'smooth';
  const container = nearestScrollableAncestor(element, windowRef);
  if (!container) {
    element.scrollIntoView?.({ behavior, block: alignment, inline: 'nearest' });
    return 'document';
  }

  // Bring the nested panel into the document viewport, then scroll only that panel.
  container.scrollIntoView?.({ behavior, block: 'nearest', inline: 'nearest' });
  const targetRect = element.getBoundingClientRect?.();
  const containerRect = container.getBoundingClientRect?.();
  if (targetRect && containerRect) {
    const current = Number(container.scrollTop) || 0;
    const relativeTop = targetRect.top - containerRect.top;
    const targetHeight = targetRect.height || element.offsetHeight || 0;
    let next = current;
    if (alignment === 'start') next += relativeTop - 12;
    else if (alignment === 'end') next += relativeTop - container.clientHeight + targetHeight + 12;
    else if (alignment === 'center') next += relativeTop - (container.clientHeight - targetHeight) / 2;
    else if (relativeTop < 0) next += relativeTop - 12;
    else if (relativeTop + targetHeight > container.clientHeight) next += relativeTop + targetHeight - container.clientHeight + 12;
    if (typeof container.scrollTo === 'function') container.scrollTo({ top: Math.max(0, next), behavior });
    else container.scrollTop = Math.max(0, next);
  }
  return 'nested-panel';
}

function highlightElement(element, windowRef) {
  if (!element?.classList?.add) return false;
  const previous = windowRef?.__falcoNavigationHighlight;
  previous?.classList?.remove?.('falco-navigation-target');
  element.classList.add('falco-navigation-target');
  if (windowRef) windowRef.__falcoNavigationHighlight = element;
  const timer = windowRef?.setTimeout?.bind(windowRef) ?? setTimeout;
  timer(() => {
    element.classList.remove('falco-navigation-target');
    if (windowRef?.__falcoNavigationHighlight === element) windowRef.__falcoNavigationHighlight = null;
  }, 2400);
  return true;
}

function fallbackIds(element) {
  return String(attr(element, 'data-falco-nav-fallback') ?? '')
    .split(/[|,]/)
    .map(value => value.trim())
    .filter(value => /^[a-zA-Z][a-zA-Z0-9_-]{0,80}$/.test(value));
}

function labelForResult(element) {
  const explicit = clean(attr(element, 'data-falco-nav-label'), 120);
  const aria = clean(attr(element, 'aria-label'), 120);
  const heading = clean(firstHeading(element)?.textContent, 120);
  const text = clean(element?.textContent, 120);
  return explicit || aria || heading || text || clean(element?.id, 100);
}

function scopeErrorMessage(target, ranked) {
  if (!ranked.length) return `No encontré un destino visible de Studio que coincida con “${target}”. Prueba con el título de la sección o indica el espacio de trabajo.`;
  const choices = [...new Set(ranked.slice(0, 4).map(item => item.labels[0]).filter(Boolean))];
  return `Encontré varios destinos posibles para “${target}”: ${choices.join('; ')}. ¿Cuál quieres abrir?`;
}

export function createCopilotUiNavigator({
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  navigateWorkspace = () => false
} = {}) {
  if (!documentRef || typeof navigateWorkspace !== 'function') throw new TypeError('UI navigation requires the local Studio document and workspace navigator.');

  async function activateView(view) {
    if (!view || view === 'global' || activeWorkspace(documentRef) === view) return true;
    if (!Object.hasOwn(WORKSPACE_IDS, view)) return false;
    if (navigateWorkspace(view) !== true) return false;
    await waitForPaint(windowRef);
    await waitForPaint(windowRef);
    return activeWorkspace(documentRef) === view;
  }

  async function navigateTo({ target, scope, expand = false } = {}) {
    const requested = clean(target, 120);
    const requestedScope = clean(scope, 80);
    if (!requested || requested.length > 120) return { ok:false, code:'navigation_target_invalid', message:'Indica el título o nombre de la sección que quieres localizar.' };
    if (scope !== undefined && (typeof scope !== 'string' || requestedScope !== scope.trim())) {
      return { ok:false, code:'navigation_scope_invalid', message:'El ámbito de navegación debe ser texto simple de hasta 80 caracteres.' };
    }
    if (typeof expand !== 'boolean') return { ok:false, code:'navigation_expand_invalid', message:'El indicador expand debe ser booleano.' };

    const activeView = activeWorkspace(documentRef);
    let ranked = rankCandidates(requested, getCandidates(documentRef), requestedScope, documentRef, activeView);
    if (!ranked.length) return { ok:false, code:'navigation_target_not_found', message:scopeErrorMessage(requested, ranked) };

    const topScore = ranked[0].score;
    const top = ranked.filter(item => topScore - item.score <= 3);
    const distinct = [...new Map(top.map(item => [item.element, item])).values()];
    if (distinct.length > 1) {
      return { ok:false, code:'navigation_target_ambiguous', message:scopeErrorMessage(requested, distinct) };
    }

    let selected = distinct[0];
    if (!(await activateView(selected.view))) {
      return { ok:false, code:'navigation_blocked', message:'Studio bloqueó el cambio de espacio de trabajo. No se desplazó ni se modificó ningún contenido.' };
    }
    await waitForPaint(windowRef);

    const root = workspaceRoot(selected.element, documentRef);
    const collapsed = closedDetailsAncestor(selected.element, root);
    if (collapsed && !expand) {
      const summary = collapsed.querySelector?.(':scope > summary') ?? collapsed.querySelector?.('summary');
      if (summary) scrollToElement(summary, 'center', windowRef);
      return { ok:false, code:'navigation_target_collapsed', message:`“${requested}” está dentro de un panel plegado. He llevado la vista a su encabezado; pide que lo abra si quieres entrar.` };
    }
    if (collapsed && expand) {
      let current = selected.element;
      while (current && current !== root) {
        if (String(current.tagName ?? '').toLowerCase() === 'details') current.open = true;
        current = current.parentElement;
      }
      await waitForPaint(windowRef);
    } else if (String(selected.element.tagName ?? '').toLowerCase() === 'details' && expand) {
      selected.element.open = true;
      await waitForPaint(windowRef);
    }

    let navigationStatus = 'located';
    let expanded = Boolean(expand && (collapsed || String(selected.element.tagName ?? '').toLowerCase() === 'details'));
    if (!isVisible(selected.element, documentRef, root)) {
      const ids = fallbackIds(selected.element);
      let fallback = null;
      for (const id of ids) {
        const candidate = documentRef.getElementById?.(id);
        if (!candidate) continue;
        const candidateView = viewForElement(candidate, documentRef);
        if (!(await activateView(candidateView))) continue;
        const candidateRoot = workspaceRoot(candidate, documentRef);
        if (isVisible(candidate, documentRef, candidateRoot)) { fallback = candidate; break; }
      }
      if (!fallback) {
        return { ok:false, code:'navigation_target_unavailable', message:`Encontré “${requested}”, pero esa sección no está disponible en el estado actual de Studio. Selecciona primero el proyecto o activa el flujo que la muestra.` };
      }
      selected = {
        ...selected,
        element: fallback,
        view: viewForElement(fallback, documentRef)
      };
      navigationStatus = 'fallback';
    }

    const alignment = 'center';
    const scrollContainer = scrollToElement(selected.element, alignment, windowRef);
    const highlighted = highlightElement(selected.element, windowRef);
    const label = labelForResult(selected.element);
    const view = selected.view === 'global' ? 'global' : selected.view;
    const data = { label, view, navigationStatus, expanded };
    if (navigationStatus === 'fallback') {
      return {
        ok:true,
        data,
        message:`“${requested}” no está visible ahora. He abierto ${label} en ${view}; el destino aparece cuando se active su estado correspondiente. No inicié ninguna operación.`
      };
    }
    return {
      ok:true,
      data,
      message:`He localizado ${label} en ${view}, he desplazado ${scrollContainer === 'nested-panel' ? 'su panel' : 'la vista'} hasta el destino y lo he resaltado${expanded ? ' tras desplegar el panel' : ''}. No se modificó ningún dato ni se inició ninguna operación.`
    };
  }

  return Object.freeze({ navigateTo });
}
