// English/Japanese: every user-facing string in the page script and the Ask panel becomes
// (__JA ? `<Japanese>` : `<English>`) at build time, from the catalog i18n/ja.json ({English: Japanese}).
// Template literals are translated whole, so word order can change: ⟦0⟧, ⟦1⟧… stand for the ${…} parts.
// Static HTML text and attributes get a map that a tiny script applies before the page script runs.
// `node i18n.mjs` (run from cf/ after a build) writes i18n/strings.json: every string found, with context and whether it is translated.
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
export const CAT_FILE = path.join(HERE, 'i18n', 'ja.json');
export const loadCat = () => fs.existsSync(CAT_FILE) ? JSON.parse(fs.readFileSync(CAT_FILE, 'utf8')) : {};

// strings passed to these are ids, selectors, keys or URLs, never shown
const CODE_CALLS = new Set(['$', 'querySelector', 'querySelectorAll', 'getElementById', 'addEventListener', 'removeEventListener', 'createElement', 'closest', 'matches',
  'getAttribute', 'removeAttribute', 'hasAttribute', 'toggleAttribute', 'fetch', 'load', 'jget', 'getItem', 'setItem', 'removeItem', 'RegExp', 'Event', 'CustomEvent', 'postMessage',
  'add', 'remove', 'toggle', 'contains', 'includes', 'startsWith', 'endsWith', 'indexOf', 'split', 'join', 'replace', 'replaceAll', 'padStart', 'padEnd', 'toLocaleString',
  'Intl', 'NumberFormat', 'DateTimeFormat', 'importScripts', 'open', 'keys', 'match', 'test', 'getContext', 'setProperty', 'getPropertyValue', 'insertAdjacentHTML', 'animate', 'dispatchEvent', 'register', 'track', 'gtag', 'fbq', 'twq', 'ttq', 'go', 'nbEnsure', 'hzIdx']);
const ENGLISH = /[A-Za-z]{2,}/;

function englishText(s) {
  // what a reader would see: tags, entities, placeholders and code-ish bits removed
  const t = s.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/⟦\d+⟧/g, ' ').trim();
  if (!ENGLISH.test(t)) return false;
  if (/^\/mo$/.test(t)) return true;                         // '/mo' after a rent
  if (/^(https?:|\/|#|data:|rgba?\(|url\()/.test(t) || /^\.[a-z]/.test(t)) return false;
  if (/^[a-z][a-zA-Z0-9]*$/.test(t)) return false;          // camelCase or lower-case token: a key
  if (/^[a-z0-9_-]+(:[a-z0-9_.-]*)?$/i.test(t) && !/^[A-Z][a-z]+$/.test(t) && !/\s/.test(t)) return false; // ids like nat:all, l-life
  if (/^[\w-]+\s*:\s*[^;]+;/.test(t) || /[{};]\s*$/.test(t) && /:/.test(t)) return false; // css
  if (/^(px|em|rem|vh|vw|ms|deg|auto|none|block|flex|grid|bold|normal|center|left|right|top|bottom|hidden|visible|true|false|null|undefined|button|option|img|region|dialog|listbox|polite|assertive|presentation|en|ja|utf-8)$/i.test(t)) return false;
  if (/^[A-Z0-9_]+$/.test(t) && t.length < 12) return false;  // constants, codes (A1101)
  return true;
}

// every candidate node in a script, outermost first, with its key
export function collect(src) {
  let ast;
  try { ast = acorn.parse(src, {ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true}); }
  catch (e) { throw new Error('i18n: cannot parse script: ' + e.message); }
  const out = [];
  walk.fullAncestor(ast, (node, _st, anc) => {
    const parent = anc[anc.length - 2];
    let key = null;
    if (node.type === 'Literal' && typeof node.value === 'string') key = node.value;
    else if (node.type === 'TemplateLiteral') {
      if (parent && parent.type === 'TaggedTemplateExpression') return;
      key = node.quasis.map((q, i) => q.value.cooked + (i < node.expressions.length ? `⟦${i}⟧` : '')).join('');
    } else return;
    if (!key || !englishText(key)) return;
    if (parent) {
      if (parent.type === 'Property' && parent.key === node && !parent.computed) return;
      if (parent.type === 'MemberExpression' && parent.property === node) return;
      if (parent.type === 'BinaryExpression' && /^(===|!==|==|!=|in|instanceof)$/.test(parent.operator)) return;
      if (parent.type === 'SwitchCase' && parent.test === node) return;
      if (parent.type === 'ImportDeclaration' || parent.type === 'ExportNamedDeclaration') return;
      if ((parent.type === 'CallExpression' || parent.type === 'NewExpression') && parent.arguments.includes(node)) {
        const c = parent.callee, nm = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed ? c.property.name : null;
        if (nm && CODE_CALLS.has(nm)) {
          // setAttribute('aria-label', 'Shown text'): the second argument is text
          if (!(nm === 'setAttribute' && parent.arguments[1] === node)) return;
        }
        if (nm === 'setAttribute' && parent.arguments[0] === node) return;
      }
      // 'use strict' and other directives
      if (parent.type === 'ExpressionStatement' && parent.directive) return;
    }
    out.push({node, key, start: node.start, end: node.end, line: src.slice(0, node.start).split('\n').length});
  });
  return out;
}

const tick = s => s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');

// rewrite a script: nodes with a catalog entry become (__JA ? ja : en)
export function translateJS(src, cat, seen) {
  const nodes = collect(src).filter(n => { if (seen) seen.add(n.key); return cat[n.key] != null && cat[n.key] !== ''; });
  const byStart = nodes.sort((a, b) => a.start - b.start || b.end - a.end);
  // recursive rewrite of [s, e) with the translated nodes inside it
  function rewrite(s, e, list) {
    let o = '', at = s;
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (n.start < at) continue;
      const inner = list.filter(m => m.start >= n.start && m.end <= n.end && m !== n);
      o += src.slice(at, n.start) + emit(n, inner);
      at = n.end;
    }
    return o + src.slice(at, e);
  }
  function emit(n, inner) {
    const en = rewrite(n.start, n.end, inner);
    const ja = cat[n.key];
    if (n.node.type === 'Literal') return `(__JA ? ${JSON.stringify(ja)} : ${en})`;
    const exprs = n.node.expressions.map(x => rewrite(x.start, x.end, inner.filter(m => m.start >= x.start && m.end <= x.end)));
    const body = ja.split(/(⟦\d+⟧)/).map(p => { const m = p.match(/^⟦(\d+)⟧$/); return m ? '${' + exprs[+m[1]] + '}' : tick(p); }).join('');
    return `(__JA ? \`${body}\` : ${en})`;
  }
  return rewrite(0, src.length, byStart);
}

// static markup: text nodes and shown attributes, outside <script>/<style>
export function markupStrings(html) {
  const body = html.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
  const found = new Set();
  for (const m of body.matchAll(/>([^<]+)</g)) { const t = m[1].replace(/\s+/g, ' ').trim(); if (t && englishText(t)) found.add(t); }
  for (const m of body.matchAll(/\s(?:aria-label|title|placeholder|alt|content)="([^"]+)"/g)) { const t = m[1].trim(); if (englishText(t)) found.add(t); }
  return [...found];
}

export function translateHTML(html, cat, seen) {
  const ms = markupStrings(html);
  if (seen) ms.forEach(s => seen.add(s));
  const map = {}; for (const s of ms) if (cat[s]) map[s] = cat[s];
  // inline scripts (no src): translate
  html = html.replace(/(<script(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi, (all, a, code, b) => /application\/(ld\+)?json/.test(a) || !code.trim() ? all : a + translateJS(code, cat, seen) + b);
  // language switch first in <head>; markup map applied as soon as the body exists
  const boot = `<script>var __JA=(function(){try{var q=new URLSearchParams(location.search).get('lang');if(q==='ja'||q==='en'){localStorage.setItem('slm-lang',q);}var v=q||localStorage.getItem('slm-lang');if(!v){v=((navigator.languages&&navigator.languages[0])||navigator.language||'').toLowerCase().indexOf('ja')===0?'ja':'en';}document.documentElement.lang=v;return v==='ja';}catch(e){return false;}})();</script>`;
  html = html.replace(/<head>/i, '<head>\n' + boot);
  const apply = `<script>(function(){if(!__JA)return;var M=${JSON.stringify(map)};var A=['aria-label','title','placeholder','alt'];var w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode:function(n){var p=n.parentNode&&n.parentNode.nodeName;return p==='SCRIPT'||p==='STYLE'?2:1;}});var n,t;while((n=w.nextNode())){t=n.nodeValue.replace(/\\s+/g,' ').trim();if(t&&M[t])n.nodeValue=n.nodeValue.replace(/\\S[\\s\\S]*\\S|\\S/,M[t]);}document.querySelectorAll('*').forEach(function(e){A.forEach(function(a){var v=e.getAttribute(a);if(v&&M[v.trim()])e.setAttribute(a,M[v.trim()]);});});var d=document.querySelector('meta[name=description]');if(d&&M[d.content])d.content=M[d.content];if(M[document.title])document.title=M[document.title];})();</script>`;
  // before the first inline page script in <body>
  const i = html.search(/<script(?![^>]*\bsrc=)[^>]*>(?![\s\S]*<body)/i);
  const bodyAt = html.search(/<body\b/i);
  const firstBodyScript = html.slice(bodyAt).search(/<script\b/i);
  return firstBodyScript < 0 ? html.replace(/<\/body>/i, apply + '</body>') : html.slice(0, bodyAt + firstBodyScript) + apply + html.slice(bodyAt + firstBodyScript);
}

// CLI: list everything found in the built page and Ask script, with context, for translation
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const cat = loadCat(), rows = new Map();
  const add = (key, file, ctx) => { if (!rows.has(key)) rows.set(key, {en: key, file, ctx, ja: cat[key] ?? null}); };
  const html = fs.readFileSync(path.join(HERE, '.build', 'index.en.html'), 'utf8');
  for (const s of markupStrings(html)) add(s, 'markup', '');
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    const code = m[1]; if (!code.trim() || code.trim().startsWith('{"')) continue;
    if (code.includes('var __JA=')) continue;
    for (const n of collect(code)) add(n.key, 'page', code.split('\n')[n.line - 1].trim().slice(0, 160));
  }
  const ask = fs.readFileSync(path.join(HERE, 'src', 'ask.js'), 'utf8');
  for (const n of collect(ask)) add(n.key, 'ask', ask.split('\n')[n.line - 1].trim().slice(0, 160));
  fs.mkdirSync(path.join(HERE, 'i18n'), {recursive: true});
  const list = [...rows.values()];
  fs.writeFileSync(path.join(HERE, 'i18n', 'strings.json'), JSON.stringify(list, null, 1));
  console.log(`strings ${list.length}, translated ${list.filter(r => r.ja).length}`);
}
