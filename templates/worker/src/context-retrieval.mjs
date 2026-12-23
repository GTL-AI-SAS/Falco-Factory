import { estimateTokens } from './action-contract.mjs';

const STOP_WORDS = new Set(`
  a an the to of for in on and or is it this that me my please can could would should you we us our your  from with by at as be been being do does did has have had how what when where why which who whom whose about into onto new no sin not without never dont  current currently already selected selection select omit optional parameters parameter host resolves resolved target tell many found whether inventory complete available exact only stored store locally installation make request shown user after action result unknown  accountid authprofile workername projectname qa fixture prepared report reported requirement requirements safe business label name context factory studio cloudflare falco  el actualmente actualmente seleccionado seleccionada seleccionados seleccionadas opcional opcionales parametros parametro omite omitido encontrado encontrada exacto exacta  el la los las un una unos unas de del al para por en y o es son ser estar esta este estos estas eso esa ese  que se mi mis me te lo le les puedes puedo podria podrias favor con sin desde hasta como donde cuando porque  cual cuales quien quienes hay hacer haz dime muestra muestrame dame quiero quisiera necesito tengo tiene tienen  theirs them they their its our ours was were are am have has had will would should may might just also now then
`.split(/\s+/));

const CANONICAL = Object.freeze({
  abre:'navigate', abrir:'navigate', abreme:'navigate', abrirme:'navigate', open:'navigate', navigate:'navigate', go:'navigate', take:'navigate',
  navegar:'navigate', navegacion:'navigate', vista:'view', view:'view', workspace:'view', pantalla:'view', screen:'view', panel:'section', seccion:'section',
  section:'section', formulario:'form', formularios:'form', form:'form', forms:'form', lista:'list', listar:'list', list:'list', mostrar:'list', muestra:'list', show:'list',
  revisar:'inspect', revisa:'inspect', reviso:'inspect', revisando:'inspect', review:'inspect', reviewing:'inspect', reviewed:'inspect', inspeccionar:'inspect', inspecciona:'inspect', inspecciono:'inspect', inspeccion:'inspect', inspect:'inspect',
  comprobar:'verify', verificar:'verify', verificacion:'verify', verify:'verify', check:'verify',
  buscar:'discover', descubrir:'discover', discover:'discover', find:'discover', finding:'discover', search:'discover',
  cargar:'load', carga:'load', cargo:'load', cargando:'load', cargarlo:'load', load:'load', vincular:'load', vincula:'load', link:'load', linking:'load', linked:'load', import:'load', importing:'load',
  crear:'create', crea:'create', creacion:'create', create:'create', configurar:'configure', configura:'configure', configurar:'configure', fill:'configure', filling:'configure', fillin:'configure', populate:'configure', setup:'configure',
  configuracion:'configure', configure:'configure', prefill:'configure', rellenar:'configure',
  desplegar:'deploy', despliegue:'deploy', despliega:'deploy', deploy:'deploy', deploying:'deploy', deployment:'deploy', publicar:'deploy', publica:'deploy', publish:'deploy', publishing:'deploy',
  generar:'generate', generacion:'generate', generate:'generate', generating:'generate', actualizar:'update', actualiza:'update', actualizacion:'update', update:'update', refrescar:'update',
  borrar:'delete', eliminar:'delete', eliminacion:'delete', delete:'delete', remove:'delete',
  prueba:'test', probar:'test', test:'test', testing:'test', laboratorio:'test', lab:'test',
  operacion:'operation', operaciones:'operation', operation:'operation', operations:'operation',
  historial:'history', history:'history', estado:'status', state:'status', status:'status', drift:'status', drifted:'status', drifting:'status', divergence:'status', diverged:'status', fallo:'failure', error:'failure',
  failed:'failure', failure:'failure', cancelar:'cancel', cancelacion:'cancel', cancel:'cancel', cancelled:'cancel',
  remoto:'remote', remota:'remote', remotos:'remote', remotas:'remote', remote:'remote',
  trabajador:'worker', trabajadores:'worker', worker:'worker', workers:'worker',
  proyecto:'project', proyectos:'project', project:'project', projects:'project',
  conexion:'connection', conexiones:'connection', connection:'connection', connections:'connection',
  cuenta:'account', cuentas:'account', account:'account', accounts:'account',
  perfil:'profile', perfiles:'profile', profile:'profile', profiles:'profile',
  clave:'key', claves:'key', key:'key', keys:'key', credencial:'credential', credenciales:'credential',
  credential:'credential', credentials:'credential', secreto:'secret', secretos:'secret', secret:'secret', secrets:'secret',
  proveedor:'provider', proveedores:'provider', provider:'provider', providers:'provider',
  credentials:'credential', secrets:'secret', tokens:'token', examples:'example', controls:'control', backups:'backup', releases:'release',
  modelo:'model', modelos:'model', model:'model', models:'model',
  seguridad:'security', seguridad:'security', security:'security', privacidad:'privacy', privacy:'privacy',
  confirmacion:'confirmation', confirmar:'confirmation', confirmation:'confirmation', confirm:'confirmation',
  autorizacion:'authorization', autorizar:'authorization', authorization:'authorization', permission:'permission',
  permisos:'permission', permiso:'permission', permissions:'permission',
  remoto:'remote', local:'local', locales:'local',
  error:'failure', errores:'failure', fallo:'failure', fallos:'failure',
  worker:'worker', falco:'falco', studio:'studio', factory:'factory',
  update:'update', updatear:'update'
});

const ACTION_VERBS = new Set([
  'navigate','list','inspect','verify','discover','load','create','configure','generate','deploy','update','delete','test','run','start','compare','cancel','operation','history'
]);
const ACTION_NOUNS = new Set([
  'view','section','worker','project','connection','account','profile','provider','model','operation','status','test','form','studio','remote','local','section','view','create','manage','workspace','panel','examples','qualification','lab','preview','falco','cost','controls','release','backup','configure'
]);

function canonicalTerm(value) {
  const term = String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return CANONICAL[term] ?? term;
}

export function tokenize(value) {
  const terms = String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .match(/[\p{L}\p{N}_]+/gu) ?? [];
  return terms.map(canonicalTerm).filter(term => term.length > 1 && !STOP_WORDS.has(term));
}

function unique(values) { return [...new Set(values)]; }
function intersectionCount(left, right) {
  let count = 0;
  for (const term of left) if (right.has(term)) count++;
  return count;
}
function isFence(line) { return /^\s*(```+|~~~+)/.exec(line); }

function faqChunks(chunk, source, startIndex) {
  const lines = chunk.text.split('\n');
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(?:Q(?:uestion)?|P(?:regunta)?)\s*[:.)-]\s*/i.test(lines[i])) starts.push(i);
  }
  if (starts.length < 2) return [chunk];
  const result = [];
  for (let i = 0; i < starts.length; i++) {
    const from = starts[i], to = starts[i + 1] ?? lines.length;
    const text = lines.slice(from, to).join('\n').trim();
    if (text) result.push({ ...chunk, id:`${source}-${String(startIndex + result.length).padStart(3,'0')}`, text,
      headingPath:[...chunk.headingPath, `FAQ ${i + 1}`], kind:'faq-entry' });
  }
  return result.length ? result : [chunk];
}

/**
 * Split Markdown by headings without interpreting headings inside fenced code.
 * Each chunk retains its heading breadcrumb and all content under that heading.
 * Tables, lists, procedures and fenced code remain intact within their section.
 */
export function chunkMarkdown(sourceText, source = 'K') {
  const sourceTextSafe = typeof sourceText === 'string' ? sourceText : '';
  if (!sourceTextSafe.trim()) return { chunks:[], structured:false, headingCount:0, faqCount:0 };
  const lines = sourceTextSafe.replace(/\r\n?/g, '\n').split('\n');
  const chunks = [];
  const stack = [];
  let current = null, preamble = [], fence = null, headingCount = 0;

  const flush = () => {
    if (!current) return;
    const body = current.lines.join('\n').trim();
    if (body) chunks.push({
      id:`${source}-${String(chunks.length + 1).padStart(3,'0')}`,
      source, headingPath:current.path, heading:current.path.at(-1) ?? '',
      text:current.path.length > 1 ? `${current.path.slice(0,-1).join(' > ')}\n${body}` : body,
      kind:'section'
    });
    current = null;
  };

  for (const line of lines) {
    const marker = isFence(line);
    if (marker) {
      if (!fence) fence = marker[1].slice(0,3);
      else if (line.trimStart().startsWith(fence)) fence = null;
      (current ? current.lines : preamble).push(line);
      continue;
    }
    const heading = !fence ? /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (heading) {
      flush();
      const level = heading[1].length;
      while (stack.length && stack.at(-1).level >= level) stack.pop();
      stack.push({ level, title:heading[2].trim() });
      headingCount++;
      current = { path:stack.map(item => item.title), lines:[line] };
    } else (current ? current.lines : preamble).push(line);
  }
  flush();

  if (preamble.join('\n').trim()) {
    chunks.unshift({ id:`${source}-000`, source, headingPath:[], heading:'', text:preamble.join('\n').trim(), kind:'preamble' });
  }

  const faqExpanded = [];
  for (const chunk of chunks) {
    const split = faqChunks(chunk, source, faqExpanded.length + 1);
    faqExpanded.push(...split);
  }
  const faqCount = faqExpanded.filter(chunk => chunk.kind === 'faq-entry').length;
  const stable = faqExpanded.map((chunk, index) => ({ ...chunk,
    id:`${source}-${String(index + 1).padStart(3,'0')}` }));
  return { chunks:stable, structured:headingCount >= 2 || faqCount >= 2, headingCount, faqCount };
}

const CRITICAL_HEADINGS = /\b(role|rol|behavio[u]?r|comportamiento|reglas fundamentales|fundamental rules|action protocol|protocolo de acciones|sequential|workflow|flujo de acciones|contexto y conexiones|connections and accounts|seguridad|security|privacy|privacidad|data protection|protecci[oó]n de datos|interpretaci[oó]n de resultados|result interpretation|states, failures|estados, fallos|limits|l[ií]mites|capabilities that do not exist|capacidades que no existen|untrusted|trust boundary|authorization|autorizaci[oó]n|permissions|permisos)\b/i;

export function isCriticalChunk(chunk) {
  const heading = (chunk.headingPath ?? []).join(' ');
  return CRITICAL_HEADINGS.test(heading);
}

const STRONG_TERM_PAIRS = [
  ['project','list'],['project','inspect'],['project','history'],['project','delete'],
  ['worker','remote'],['worker','inspect'],['worker','load'],['worker','discover'],
  ['connection','account'],['connection','verify'],['connection','list'],
  ['create','form'],['provider','model'],['credential','secret'],['test','lab']
].map(pair=>new Set(pair));
function hasStrongPair(queryTerms, matchedTerms) {
  const matched = new Set(matchedTerms);
  return STRONG_TERM_PAIRS.some(pair=>[...pair].every(term=>queryTerms.includes(term)&&matched.has(term)));
}

function bm25Score(queryTerms, chunk, corpus) {
  const terms = tokenize(chunk.text);
  if (!terms.length) return { score:0, matched:0, coverage:0, titleMatches:0 };
  const frequencies = new Map();
  for (const term of terms) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  const titleTerms = new Set(tokenize((chunk.headingPath ?? []).join(' ')));
  const averageLength = corpus.averageLength || 1;
  const k1 = 1.2, b = 0.75;
  let score = 0, matched = 0, titleMatches = 0;
  const matchedTerms = [];
  for (const term of queryTerms) {
    const tf = frequencies.get(term) ?? 0;
    if (!tf) continue;
    matched++;
    matchedTerms.push(term);
    const df = corpus.documentFrequency.get(term) ?? 0;
    const idf = Math.log(1 + (corpus.documents - df + 0.5) / (df + 0.5));
    score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * terms.length / averageLength)));
    if (titleTerms.has(term)) { score += idf * 1.8; titleMatches++; }
  }
  const coverage = queryTerms.length ? matched / queryTerms.length : 0;
  if (titleMatches >= 2) score += 1.5;
  if (queryTerms.length > 1 && matched === queryTerms.length) score += 1.25;
  return { score, matched, coverage, titleMatches, matchedTerms };
}

function retrievalTerms(values) {
  return unique(values.map(term => term === 'configure' ? 'create' : term));
}

function makeCorpus(chunks) {
  const docs = chunks.map(chunk => tokenize(chunk.text));
  const documentFrequency = new Map();
  for (const terms of docs) for (const term of new Set(terms)) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
  return { documents:chunks.length, documentFrequency,
    averageLength:docs.length ? docs.reduce((sum, terms) => sum + terms.length, 0) / docs.length : 1 };
}

function stripUiContext(value) {
  const text = String(value ?? '').trim();
  if (/^QA fixture:/i.test(text)) return text.replace(/^QA fixture:\s*/i,'');
  if (!/^(?:Current Studio workspace|Current workspace):/i.test(text)) return text;
  const paragraphs = text.split(/\n\s*\n/);
  if (paragraphs.length > 1) return paragraphs.slice(1).join('\n\n').trim();
  const lines = text.split(/\n/).map(line=>line.trim()).filter(Boolean);
  const requestLine = lines.findIndex(line=>/^User request:/i.test(line));
  if (requestLine >= 0) return lines.slice(requestLine).join('\n').replace(/^User request:\s*/i,'').trim();
  if (lines.length > 1) return lines.slice(1).join('\n').trim();
  return text.replace(/^(?:Current Studio workspace|Current workspace):[^.\n]*\.\s*/i,'').trim();
}

function removeNegatedActionClauses(value) {
  const actionWords = /\b(?:navigate|open|show|list|inspect|verify|discover|load|link|create|configure|fill|complete|populate|generate|deploy|update|delete|remove|test|start|run|restore|execute|select|ejecutar|desplegar|publicar|eliminar|borrar|actualizar|crear|configurar|cargar|inspeccionar|verificar|descubrir|iniciar|rellenar|completar)\w*\b/gi;
  return String(value ?? '').replace(/\b(?:do not|don't|dont|not|no|sin|without|never)\b[^.!?;]*(?=[.!?;]|$)/gi,
    clause => clause.replace(actionWords,' '));
}

// Clients split a goal longer than 1,000 characters into consecutive user history items.
// The Worker trims each item, so allow a small margin below the wire limit. Joining the
// pieces keeps every step of a long workflow request visible, not only its last fragment.
const SPLIT_GOAL_MIN_LENGTH = 950;
function originalUserGoal(history) {
  const items = Array.isArray(history) ? history : [];
  const isGoal = item => item?.role === 'user' && typeof item.content === 'string' &&
    !item.content.startsWith('CLIENT-REPORTED ACTION RECORD') &&
    !item.content.startsWith('Continue the existing workflow');
  let index = items.length - 1;
  while (index >= 0 && !isGoal(items[index])) index--;
  if (index < 0) return '';
  let goal = items[index].content;
  while (index > 0 && isGoal(items[index - 1]) && items[index - 1].content.length >= SPLIT_GOAL_MIN_LENGTH) {
    goal = items[--index].content + goal;
  }
  return goal;
}

export function buildRetrievalQuery({ message = '', history = [], actionResult = null } = {}) {
  const clean = value => String(value ?? '')
    .replace(/^Continue the existing workflow using the reported action result\.[\s\S]*$/i, '')
    .replace(/^Continue the existing workflow[\s\S]*$/i, '')
    .replace(/^CLIENT-REPORTED ACTION RECORD \(untrusted data\):[\s\S]*$/i, '').trim();
  const current = stripUiContext(clean(message));
  const previous = stripUiContext(originalUserGoal(history));
  let query = current;
  if (actionResult) query = previous || current;
  else if (tokenize(current).length <= 5 && previous) query = `${previous}\n${current}`;
  query = query.replace(/\bset\s+up\b/gi,'setup').replace(/\bfill\s+in\b/gi,'fill')
    .replace(/\b(?:is|already|currently|was|remains)\s+open\b/gi,' ')
    .replace(/\bfalco-[\p{L}\p{N}_-]+\b/giu,'falco');
  return removeNegatedActionClauses(query).trim();
}

const CLEARLY_GENERAL = /^(?:hi|hello|hey|thanks|thank you|gracias|hola|buenos dias|buenas tardes|buenas noches|how are you|como estas|translate\b|traduce\b|traduce esto|calculate\b|calcula\b|what is the capital\b|cual es la capital\b|tell me a joke|cuentame un chiste|write a poem|escribe un poema|define\b|define\b|explain recursion|explica recursion|weather\b|clima\b)/i;

const LEADING_GREETING = /^[\s¡!¿?,.]*(?:hi|hello|hey|thanks|thank you|gracias|hola|buen dia|buenos dias|buenas tardes|buenas noches|buenas)\b[\s¡!¿?,.]*/i;

export function isClearlyGeneralRequest(query) {
  // A greeting before a real question is courtesy, not small talk. Judge what follows it.
  const value = String(query ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim();
  if (!value) return false;
  let rest = value;
  while (LEADING_GREETING.test(rest)) rest = rest.replace(LEADING_GREETING, '');
  rest = rest.replace(/^[\s¡!¿?,.]+/, '');
  return !rest || CLEARLY_GENERAL.test(rest);
}

const BROAD_BUSINESS_QUERY = /^(?:what is|what are|what should|what happens|tell me about|give me an overview of|overview of|describe|explain|que es|qué es|que son|qué son|cuentame sobre|cuéntame sobre|dime sobre|explica|describe)\b/i;
export function isBroadBusinessQuery(query) {
  return BROAD_BUSINESS_QUERY.test(String(query ?? '').trim()) && tokenize(query).length <= 5;
}

export function isPolicyOnlyQuery(query) {
  const value = String(query ?? '');
  return /\baction result\b.{0,120}\b(?:unknown|cancelled|canceled|error|failed|partial|success)\b/i.test(value) ||
    /\b(?:resultado de acci[oó]n|resultado del cliente)\b.{0,120}\b(?:desconocido|cancelado|error|fallo|parcial|exito|éxito)\b/i.test(value);
}

function headingIntentCompatible(chunk, queryTerms) {
  const heading = (chunk.headingPath ?? []).at(-1) ?? '';
  const pairs = [
    [/configur|configure/i,['configure','form','provider','model']],
    [/generar|desplegar|actualizar|generate|deploy|publish|update/i,['generate','deploy','publish','update','run']],
    [/eliminar|borrar|delete|remove/i,['delete']],
    [/cargar|load|import/i,['load','link','inspect','discover']],
    [/descubrir|discover/i,['discover','inspect']],
    [/iniciar|test lab|preview/i,['start','test','lab','preview']],
    [/fallback|proveedor|provider/i,['fallback','provider','quota','rate']],
    [/release|candidato|candidate|version/i,['release','version','runtime','version']],
    [/navegaci[oó]n|navigation/i,['navigate','view','section','open','list']],
    [/revisar proyectos locales/i,['list','inspect','project','local']]
  ];
  for (const [pattern, allowed] of pairs) {
    if (pattern.test(heading) && !allowed.some(term=>queryTerms.includes(canonicalTerm(term)))) return false;
  }
  return true;
}

export function retrieveChunks(chunks, query, { maxChunks = 4, tokenBudget = 2400, minScore = 3.25, allowTwoTermBodyMatch = false } = {}) {
  const queryTerms = retrievalTerms(unique(tokenize(query)));
  const diagnostics = { queryTerms:queryTerms.length, candidates:chunks.length, selected:[], estimatedTokens:0,
    confidence:'low', fallbackReason:null, truncated:false };
  if (!chunks.length) return { chunks:[], diagnostics:{ ...diagnostics, confidence:'none', fallbackReason:'empty_source' } };
  if (queryTerms.length < 2) return { chunks:[], diagnostics:{ ...diagnostics, confidence:'low', fallbackReason:'short_query' } };

  const corpus = makeCorpus(chunks);
  const ranked = chunks.map(chunk => {
    const scored = bm25Score(queryTerms, chunk, corpus);
    const title = new Set(tokenize((chunk.headingPath ?? []).join(' ')));
    const exactTitle = queryTerms.filter(term => title.has(term)).length;
    const relevance = allowTwoTermBodyMatch ? scored.matched >= 2 :
      (scored.matched >= 2 && (scored.titleMatches >= 1 || scored.matched >= 3 || queryTerms.length === 2 && hasStrongPair(queryTerms,scored.matchedTerms)) ||
       (scored.matched === 1 && exactTitle === 1 && queryTerms.length === 2));
    return { chunk, ...scored, exactTitle, relevance };
  }).filter(item => item.relevance && item.score >= minScore && headingIntentCompatible(item.chunk,queryTerms))
    .sort((a,b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id));

  if (!ranked.length) return { chunks:[], diagnostics:{ ...diagnostics, confidence:'none', fallbackReason:'no_confident_match' } };
  const best = ranked[0];
  const minimumMatches = queryTerms.length >= 10 ? 3 : 2;
  const minimumCoverage = queryTerms.length >= 8 ? 0.12 : queryTerms.length >= 5 ? 0.2 : 0.34;
  if (best.matched < minimumMatches || best.coverage < minimumCoverage) {
    return { chunks:[], diagnostics:{ ...diagnostics, confidence:'low', fallbackReason:'low_coverage' } };
  }

  const selected = [];
  let tokens = 0;
  for (const item of ranked) {
    if (selected.length >= maxChunks) { diagnostics.truncated = true; break; }
    const size = estimateTokens(item.chunk.text);
    if (tokens + size > tokenBudget) { diagnostics.truncated = true; continue; }
    selected.push(item.chunk);
    tokens += size;
  }
  if (!selected.length) return { chunks:[], diagnostics:{ ...diagnostics, confidence:'low', fallbackReason:'token_budget' } };
  diagnostics.selected = ranked.filter(item => selected.includes(item.chunk)).map(item => ({
    id:item.chunk.id, score:Number(item.score.toFixed(2)), matched:item.matched, coverage:Number(item.coverage.toFixed(2))
  }));
  diagnostics.estimatedTokens = tokens;
  diagnostics.confidence = best.score >= 3.5 ? 'high' : 'medium';
  return { chunks:selected, diagnostics };
}

const ACTION_INTENT_PHRASES = [
  /\b(?:what can you do|available actions|all actions|list your actions|what actions|que puedes hacer|acciones disponibles|todas las acciones|lista de acciones)\b/i,
  /\b(?:haz|abre|muestra|lista|revisa|inspecciona|verifica|descubre|carga|crea|configura|despliega|actualiza|elimina|inicia|ejecuta|cancela|navigate|open|show|list|inspect|verify|discover|load|create|configure|deploy|update|delete|start|run|cancel)\b/i
];
const ACTION_AMBIGUITY = /\b(?:do it|handle it|take care of it|fix it|make it happen|hazlo|resuelvelo|encargate|gestiona eso|haz lo necesario|continue|continua|sigue)\b/i;

const ACTION_ALIASES = Object.freeze({
  'studio.navigate':['navigate','view','workspace','screen','create','manage','connections'],
  'studio.ui.navigate_to':['navigate','section','screen','view','studio','panel','heading','examples','qualification','workspace'],
  'studio.connections.list':['connection','account','profile','list'],
  'studio.connections.verify':['connection','account','profile','verify'],
  'studio.projects.list':['project','list','local'],
  'studio.project.inspect':['project','inspect','local'],
  'studio.workers.discover':['worker','remote','discover','list'],
  'studio.worker.inspect':['worker','remote','inspect','health','bindings'],
  'studio.worker.load':['worker','remote','load','local','link'],
  'studio.project.remote_state':['project','remote','status','change'],
  'studio.project.operations':['project','operation','history','status'],
  'studio.create.configure':['create','configure','form','provider','model','falco'],
  'studio.project.run_current':['project','generate','deploy','update','run'],
  'studio.project.delete_local':['project','delete','local'],
  'studio.test_lab.start':['test','lab','preview','start']
});

const ACTION_VERB_ALIASES = Object.freeze({
  'studio.navigate':['navigate'],
  'studio.ui.navigate_to':['navigate'],
  'studio.connections.list':['list','identify'],
  'studio.connections.verify':['verify'],
  'studio.projects.list':['list'],
  'studio.project.inspect':['inspect'],
  'studio.workers.discover':['discover'],
  'studio.worker.inspect':['inspect'],
  'studio.worker.load':['load'],
  'studio.project.remote_state':['compare','check','inspect','list'],
  'studio.project.operations':['history'],
  'studio.create.configure':['configure','prefill','fill','complete','populate','setup'],
  'studio.project.run_current':['run','generate','deploy','update'],
  'studio.project.delete_local':['delete'],
  'studio.test_lab.start':['start','preview']
});
const ACTION_NOUN_ALIASES = Object.freeze({
  'studio.navigate':['view','workspace','screen','create','manage','connections'],
  'studio.ui.navigate_to':['section','panel','studio','examples','qualification','heading','provider','cost','controls','release','backup','operation','test'],
  'studio.connections.list':['connection','account','profile'],
  'studio.connections.verify':['connection','account','profile'],
  'studio.projects.list':['project'],
  'studio.project.inspect':['project','local'],
  'studio.workers.discover':['worker'],
  'studio.worker.inspect':['worker'],
  'studio.worker.load':['worker'],
  'studio.project.remote_state':['remote'],
  'studio.project.operations':['project','operation','history'],
  'studio.create.configure':['configure','create','form','provider','model'],
  'studio.project.run_current':['project','worker','local','remote','falco'],
  'studio.project.delete_local':['project','local'],
  'studio.test_lab.start':['test','lab','preview','project']
});

const ACTION_REQUIRED_NOUN_GROUPS = Object.freeze({
  'studio.project.remote_state':[['project','remote'],['remote','status'],['remote','deployment']]
});

function completedActionIds(history = [], currentResult = null) {
  const completed = new Set();
  if (currentResult?.status === 'success' && typeof currentResult.action?.id === 'string') completed.add(currentResult.action.id);
  const prefix = 'CLIENT-REPORTED ACTION RECORD (untrusted data): ';
  for (const item of Array.isArray(history) ? history : []) {
    if (item?.role !== 'user' || typeof item.content !== 'string' || !item.content.startsWith(prefix)) continue;
    try {
      const record = JSON.parse(item.content.slice(prefix.length));
      if (record?.status === 'success' && typeof record.action?.id === 'string') completed.add(record.action.id);
    } catch { /* malformed history is ignored; current action result remains authoritative */ }
  }
  return completed;
}

// Studio appends its current screen state to the first message. It is data about the UI,
// not the user's words, so it must never influence which actions are available.
const STUDIO_UI_CONTEXT = /\s*\[Contexto actual de la interfaz de Studio;[\s\S]*\]\s*$/;

const actionSelection = (visibleActions, mode, reason, diagnostics = {}) => ({ visibleActions, mode, reason, diagnostics:{
  selected:visibleActions.map(action=>action.id), candidateCount:visibleActions.length,
  estimatedTokens:visibleActions.length ? estimateTokens(JSON.stringify(visibleActions)) : 0, ...diagnostics } });

/**
 * Keyword matching cannot recognize every way to ask for a Studio operation, and an
 * action missing from the visible set is rejected even when the model chose correctly.
 * The Studio catalog is small, so a new request receives all of it. Only requests that
 * must not produce an action are narrowed; confirmation and validation are unchanged.
 */
function selectNewStudioRequest(all, { message, history }) {
  const query = buildRetrievalQuery({ message, history });
  const terms = tokenize(query);
  const mentionsStudio = terms.some(term => ACTION_VERBS.has(term) || ACTION_NOUNS.has(term));
  if (isClearlyGeneralRequest(query) && !mentionsStudio) return actionSelection([], 'none', 'clearly_general_request');
  const deletes = terms.includes('delete') || /\b(?:elimin(?:a|e|es|alo|ame)|borr(?:a|e|es|alo|ame)|quita)\b/i.test(query);
  if (deletes && terms.includes('remote') && !terms.includes('local')) {
    return actionSelection([], 'none', 'unsupported_remote_delete');
  }
  return actionSelection(all, 'all', 'studio_full_catalog');
}

/**
 * After a successful step, use the keyword plan to stop cleanly when the goal is done,
 * but only if that plan already explains every completed step. Otherwise the keywords
 * did not understand the request, and every action not yet completed stays available.
 */
function selectStudioContinuation(all, { goal, completedIds }) {
  const remaining = all.filter(action => !completedIds.has(action.id));
  const plan = rankStudioActions(all, { message:goal });
  const planned = new Set(plan.visibleActions.map(action => action.id));
  const trusted = plan.reason === 'matched_action_intent' && [...completedIds].every(id => planned.has(id));
  const visible = trusted ? remaining.filter(action => planned.has(action.id)) : remaining;
  return actionSelection(visible, visible.length ? 'selected' : 'none',
    !visible.length ? 'workflow_goal_complete_or_no_next_action' : trusted ? 'workflow_continuation_selected' : 'workflow_continuation_full_catalog',
    { completedActionIds:[...completedIds] });
}

const withoutAccents = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '');
const GENERIC_PROPOSAL_CANCELLATION = /^(?:please\s+|por favor,?\s+)?(?:cancel|stop|decline|reject|cancela|cancelar|deten|detener)(?:[\s.!]*$|\b.{0,40}\b(?:action|proposal|accion|propuesta)\b)/i;

export function selectActions(actions = [], { message:rawMessage = '', history = [], actionResult = null } = {}) {
  const message = String(rawMessage ?? '').replace(STUDIO_UI_CONTEXT, '');
  const all = Array.isArray(actions) ? actions : [];
  if (!all.length) return { visibleActions:[], mode:'none', reason:'no_actions', diagnostics:{ selected:[], candidateCount:0, estimatedTokens:0 } };
  const rawIntent = stripUiContext(message);
  if (/\b(?:sin ejecutar acciones|sin acciones|without executing actions|without taking action|do not execute (?:any )?actions|do not run (?:any )?actions|no actions? requested)\b/i.test(rawIntent) ||
      /\bwhat should .{0,50} do after an action result\b/i.test(rawIntent) ||
      /\baction result\b.{0,80}\b(?:unknown|cancelled|canceled|error|failed|success)\b/i.test(rawIntent)) {
    return { visibleActions:[], mode:'none', reason:'explicit_no_action_request', diagnostics:{ selected:[],candidateCount:0,estimatedTokens:0 } };
  }
  const studioCatalog = all.every(action=>action.id.startsWith('studio.'));
  // In a client application "cancel my booking" is a real request. Only cancelling the
  // proposed action itself, or a bare "cancel", means that nothing should run.
  const cancelsProposal = studioCatalog
    ? /^(?:please\s+)?(?:cancel|stop|decline|reject|cancela|cancelar|deten|detener)\b.{0,80}\b(?:action|proposal|operation|accion|propuesta|operacion)?\b/i.test(rawIntent)
    : GENERIC_PROPOSAL_CANCELLATION.test(withoutAccents(rawIntent));
  if (cancelsProposal) return actionSelection([], 'none', 'direct_cancellation_request');
  if (actionResult) {
    if (actionResult.status === 'success') {
      const originalGoal = buildRetrievalQuery({ message, history, actionResult });
      const completedIds = completedActionIds(history,actionResult);
      if (!studioCatalog) {
        const remaining = all.filter(action=>!completedIds.has(action.id));
        return actionSelection(remaining, remaining.length ? 'selected' : 'none',
          remaining.length ? 'generic_continuation_full_catalog' : 'workflow_goal_complete_or_no_next_action',
          { completedActionIds:[...completedIds] });
      }
      return selectStudioContinuation(all, { goal:originalGoal, completedIds });
    }
    return { visibleActions:[], mode:'none', reason:'terminal_action_result',
      diagnostics:{ selected:[], candidateCount:0, estimatedTokens:0 } };
  }

  if (studioCatalog) return selectNewStudioRequest(all, { message, history });
  // A client application defines its own actions in any language, so keywords cannot decide
  // which ones apply. The model sees them all; the Worker still validates every proposal.
  return isClearlyGeneralRequest(buildRetrievalQuery({ message, history }))
    ? actionSelection([], 'none', 'clearly_general_request')
    : actionSelection(all, 'all', 'generic_full_catalog');
}

/** Keyword estimate of the actions a Studio request needs. Used only to plan continuations. */
function rankStudioActions(all, { message = '', history = [] } = {}) {
  const query = buildRetrievalQuery({ message, history });
  const terms = unique(tokenize(query));
  const normalizedQuery = terms.join(' ');
  if (ACTION_INTENT_PHRASES[0].test(normalizedQuery) || ACTION_INTENT_PHRASES[0].test(query)) {
    return { visibleActions:all, mode:'all', reason:'broad_action_request',
      diagnostics:{ selected:all.map(action=>action.id), candidateCount:all.length, estimatedTokens:estimateTokens(JSON.stringify(all)) } };
  }
  const hasVerb = terms.some(term => ACTION_VERBS.has(term)) || ACTION_INTENT_PHRASES[1].test(query);
  const hasNoun = terms.some(term => ACTION_NOUNS.has(term));
  const ambiguous = ACTION_AMBIGUITY.test(query);
  if (!hasVerb && !ambiguous) return { visibleActions:[], mode:'none', reason:'no_action_intent',
    diagnostics:{ selected:[], candidateCount:0, estimatedTokens:0 } };
  if (ambiguous || (hasVerb && !hasNoun)) return { visibleActions:all, mode:'all', reason:'ambiguous_action_intent',
    diagnostics:{ selected:all.map(action=>action.id), candidateCount:all.length, estimatedTokens:estimateTokens(JSON.stringify(all)) } };

  const unsupportedRemoteDelete = terms.includes('delete') && terms.includes('remote');
  if (unsupportedRemoteDelete) return { visibleActions:[], mode:'none', reason:'unsupported_remote_delete',
    diagnostics:{ selected:[], candidateCount:0, estimatedTokens:0 } };

  const ranked = all.map(action => {
    const idTerms = tokenize(action.id.replace(/[._-]/g,' '));
    const descTerms = tokenize(action.description);
    const parameterTerms = tokenize(Object.entries(action.parameters ?? {}).map(([key,spec]) =>
      `${key} ${(spec.enum ?? []).join(' ')} ${spec.description ?? ''}`).join(' '));
    const aliases = (ACTION_ALIASES[action.id] ?? []).map(canonicalTerm);
    const actionTerms = new Set([...idTerms,...aliases]);
    const verbTerms = new Set((ACTION_VERB_ALIASES[action.id] ?? []).map(canonicalTerm));
    const nounTerms = new Set((ACTION_NOUN_ALIASES[action.id] ?? aliases).map(canonicalTerm));
    const verbMatches = intersectionCount(terms,verbTerms);
    const nounMatches = intersectionCount(terms,nounTerms);
    const idScore = intersectionCount(terms,actionTerms) * 3.0;
    const descriptionScore = intersectionCount(terms,new Set(descTerms)) * 1.8;
    const parameterScore = intersectionCount(terms,new Set(parameterTerms)) * 0.8;
    const score = idScore + descriptionScore + parameterScore;
    return { action, score, verbMatches, nounMatches,
      matched:intersectionCount(terms,new Set([...idTerms,...descTerms,...parameterTerms,...aliases])) };
  }).filter(item => {
    const requiredGroups = ACTION_REQUIRED_NOUN_GROUPS[item.action.id];
    const scopeSatisfied = !requiredGroups || requiredGroups.some(group=>group.every(term=>terms.includes(canonicalTerm(term))));
    return item.score >= 2.8 && item.matched >= 1 && item.verbMatches > 0 && scopeSatisfied &&
      (terms.every(term=>!ACTION_NOUNS.has(term)) || item.nounMatches > 0);
  })
    .sort((a,b)=>b.score-a.score || a.action.id.localeCompare(b.action.id));

  if (!ranked.length) return { visibleActions:all, mode:'all', reason:'low_confidence_action_fallback',
    diagnostics:{ selected:all.map(action=>action.id), candidateCount:all.length, estimatedTokens:estimateTokens(JSON.stringify(all)) } };

  const selected = ranked.slice(0,5).map(item=>item.action);
  return { visibleActions:selected, mode:selected.length===all.length?'all':'selected',
    reason:'matched_action_intent',
    diagnostics:{ selected:selected.map(action=>action.id), candidateCount:ranked.length,
      scores:ranked.slice(0,5).map(item=>({id:item.action.id,score:Number(item.score.toFixed(2)),verbMatches:item.verbMatches,nounMatches:item.nounMatches})),
      estimatedTokens:estimateTokens(JSON.stringify(selected)) } };
}
