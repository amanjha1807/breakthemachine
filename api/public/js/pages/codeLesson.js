// The report of the code teacher: every mistake with the idea behind it, then the
// improved code, and how that code works.
import { t } from '../i18n.js';
import { codeLang, tsCode } from '../codeText.js';
import { saveJson } from '../api.js';
import { h, icon, toast, alertBox, severityBadge } from '../dom.js';
import { LANGUAGE_NAMES } from '../detectLanguage.js';

const TYPE = { bug: ['bug', t('Bug')], security: ['shield', t('Security')], performance: ['clock', t('Slow code')], readability: ['file', t('Hard to read')] };
const split = code => String(code ?? '').replace(/\r\n?/g, '\n').split('\n');

// Compares two versions line by line: [' ' same, '-' old line, '+' new line].
// Returns null if the code is too long to compare quickly.
export function lineDiff(before, after) {
  const a = split(before);
  const b = split(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  if (x.length * y.length > 4_000_000) return null;
  // len[i][j]: how many lines x from i and y from j have in common.
  const len = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) len[i][j] = x[i] === y[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  }
  const out = a.slice(0, start).map(l => [' ', l]);
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { out.push([' ', x[i]]); i++; j++; }
    else if (i < x.length && (j === y.length || len[i + 1][j] >= len[i][j + 1])) out.push(['-', x[i++]]);
    else out.push(['+', y[j++]]);
  }
  return [...out, ...a.slice(a.length - end).map(l => [' ', l])];
}

export const languageLabel = id => LANGUAGE_NAMES[id] ?? t('Code');

const point = (title, text, cls = '') => (text ? h(`div.lesson-point${cls}`, h('b', title), h('div.pre-wrap', text)) : null);

function issueCard(f, n, lines) {
  const [ico, label] = TYPE[f.type] ?? TYPE.bug;
  const c = f.concept;
  const mine = f.source === 'teacher';
  return h('div.finding.lesson',
    h('div.finding-head', h('span.lesson-n', String(n)), h('span.finding-title', mine ? f.title : tsCode(f.title)),
      h('span.small.muted', t`Line ${f.line}`),
      h('span.row', { style: { marginLeft: 'auto', gap: '6px' } }, h('span.badge.outline', icon(ico), label), severityBadge(f.severity))),
    h('div.finding-body',
      h('pre', [-1, 0, 1].map(o => (lines[f.line - 1 + o] === undefined ? null
        : h(`div${o === 0 ? '.hl' : ''}`, h('span.ln', String(f.line + o)), lines[f.line - 1 + o])))),
      point(t('What is wrong'), mine ? f.wrong : tsCode(f.title)),
      point(t('What it causes'), mine ? f.impact : tsCode(f.why)),
      c?.explain ? h('div.concept',
        h('div.concept-head', icon('sparkle'), h('span', t('Learn the concept')), c.name ? h('b', c.name) : null),
        h('div.pre-wrap', c.explain),
        c.example ? h('div.concept-example', h('b', t('Think of it like this: ')), c.example) : null) : null,
      point(mine ? t('How we fixed it') : t('How to fix it'), mine ? f.fix : tsCode(f.fix), '.fixed'),
      f.cwe ? h('p.tiny.muted.mt-s', h('a', { href: `https://cwe.mitre.org/data/definitions/${f.cwe.replace('CWE-', '')}.html`, target: '_blank', rel: 'noopener noreferrer' }, t`Read more about ${f.cwe}`)) : null));
}

function improvedCard(r, original) {
  const { improved, check, cutOff } = r.lesson;
  if (!improved) {
    return alertBox('warning', t('No improved code this time'), cutOff
      ? t('Your code is too long for the AI model to rewrite in one go. Paste a smaller part to get the improved version.')
      : t('The AI model did not send it. Start the audit again.'));
  }
  if (split(original).join('\n').trimEnd() === improved) return null; // already good: nothing to show
  const diff = lineDiff(split(original).join('\n').trimEnd(), improved);
  const views = {
    code: () => h('pre.code-block.tall', split(improved).map((l, i) => h('div', h('span.ln', String(i + 1)), l))),
    diff: () => h('pre.diff.tall', diff.map(([s, l]) => h(`div${s === '-' ? '.del' : s === '+' ? '.add' : ''}`, h('span.sign', s === '-' ? '−' : s), l))),
  };
  const box = h('div.mt-s', views.code());
  const seg = h('div.seg', { role: 'group', 'aria-label': t('View') }, [['code', t('Improved code')], ...(diff ? [['diff', t('What changed')]] : [])].map(([k, label], i) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(i === 0) }, label);
    b.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      box.replaceChildren(views[k]());
    });
    return b;
  }));
  const [kind, note] = check?.broken ? ['critical', t('The improved code has a syntax error, so don\'t use it as it is. Start the audit again.')]
    : check && check.after > 0 ? ['warning', t`Our scanner still finds ${check.after} security problem(s) in the improved code. Go through it before you use it.`]
      : check?.before > 0 ? ['good', t`Security scan: ${check.before} problem(s) in your code, none in the improved code. Run it yourself too, because we never run code.`]
        : ['info', t('We never run code. Try the improved code yourself before you use it.')];
  return h('div.card',
    h('div.card-head', h('h2', t('Your code, improved')),
      h('div.right', h('button.btn.sm.no-print', { onclick: async () => { await navigator.clipboard.writeText(improved); toast(t('Copied.')); } }, t('Copy')))),
    h('div.card-body', seg, box, h('div.mt', alertBox(kind, null, note))));
}

export function renderLesson(r, explainAgain) {
  const { lesson } = r;
  const lines = split(r.code);
  const n = r.findings.length;
  const again = h('button.btn.secondary.sm.mt-s', { type: 'button', onclick: () => explainAgain(r.code, again) }, icon('refresh'), t('Explain it in my language'));
  return h('div.stack',
    h('div.card',
      h('div.card-head', h('h2', t('Your code lesson')),
        h('span.badge.outline', icon('code'), t`Language found: ${lesson.languageName ?? t('Other')}`),
        n ? h('span.badge.warning', t`${n} to fix`) : h('span.badge.good', icon('check'), t('No mistakes found')),
        h('div.right',
          h('button.btn.secondary.sm.no-print', { onclick: () => window.print() }, icon('printer'), 'PDF'),
          h('button.btn.secondary.sm.no-print', { onclick: () => saveJson({ ...r, files: undefined }, `code-lesson-${r._id}.json`) }, icon('download'), 'JSON'))),
      h('div.card-body', h('b', t('What this code does')), h('div.pre-wrap.mt-s', lesson.overview),
        h('p.tiny.muted.mt-s', t`Explained by ${lesson.model}. AI can make mistakes, so check anything that looks odd.`),
        explainAgain && (r.replyLang ?? 'en') !== codeLang ? h('div.no-print', again) : null)),
    n ? h('h2.lesson-title', t('What went wrong, and why')) : null,
    r.findings.map((f, i) => issueCard(f, i + 1, lines)),
    improvedCard(r, r.code),
    lesson.walkthrough.length ? h('div.card', h('div.card-head', h('h2', t('How the code works, part by part'))),
      h('div.card-body', h('ol.walk', lesson.walkthrough.map(w => h('li', w.part ? h('code', w.part) : null, h('div.pre-wrap', w.explain)))))) : null,
    lesson.remember.length ? h('div.card', h('div.card-head', h('h2', t('Remember for next time'))),
      h('div.card-body', h('ul.remember', lesson.remember.map(x => h('li', icon('check'), h('span', x)))))) : null);
}
