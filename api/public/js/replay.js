import { api } from './api.js';
import { h, icon } from './dom.js';

// "Verify replay file": upload an exported run, the server re-builds the questions
// from the seed and re-grades the stored answers. No model is called.
export function replayVerifier() {
  const out = h('div.replay-out');
  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => input.files[0] && check(input.files[0]) });
  const zone = h('div.dropzone', { tabindex: 0, role: 'button', 'aria-label': 'Choose a replay file to verify',
    onclick: () => input.click(),
    onkeydown: e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.click()),
    ondragover: e => { e.preventDefault(); zone.classList.add('over'); },
    ondragleave: () => zone.classList.remove('over'),
    ondrop: e => { e.preventDefault(); zone.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) check(f); } },
    h('div.ico', icon('upload')),
    h('b', 'Drop a replay file here or click to choose'),
    h('div.small.muted.mt-s', 'The .json file from "Export replay file". Checked on the server, nothing is stored and no AI model is called.'),
    input);

  async function check(file) {
    input.value = '';
    out.replaceChildren(h('div.replay-res', h('div.small.muted', `Checking ${file.name}…`)));
    let body;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('File is larger than 5 MB.');
      body = JSON.parse(await file.text());
    } catch (e) {
      return out.replaceChildren(result(false, file.name, { problems: [e instanceof SyntaxError ? 'This is not a valid JSON file.' : e.message], checks: {} }));
    }
    try {
      const r = await api('/replay/verify', { method: 'POST', body });
      out.replaceChildren(result(r.ok, file.name, r));
    } catch (e) {
      out.replaceChildren(result(false, file.name, { problems: [e.message], checks: {} }));
    }
  }

  return h('div.stack', zone, out);
}

function result(ok, name, r) {
  const c = r.checks ?? {};
  const row = (pass, label, detail) => pass === null ? null : h('div.replay-check', h(`span.rc-ico.${pass ? 'ok' : 'bad'}`, icon(pass ? 'check' : 'x')), h('div', h('b', label), h('div.small.muted', detail)));
  const info = r.run ? [
    ['Test suite', r.run.suiteVersion ? `${r.run.title} (${r.run.suiteVersion})` : r.run.title],
    ['Model', r.run.model ?? '–'],
    ...(r.judge ? [['AI judge', r.judge.model ?? r.judge.label ?? '–']] : []),
    r.run.seed === null ? ['Size', r.run.count] : ['Seed / size', `${r.run.seed} / ${r.run.count}`],
    ['Re-graded', `${r.recomputed?.failed ?? '–'} of ${r.recomputed?.cases ?? '–'} cases failed${r.recomputed?.noAnswer ? ` · ${r.recomputed.noAnswer} without an answer` : ''}${typeof r.recomputed?.headline?.rate === 'number' ? ` · break rate ${(r.recomputed.headline.rate * 100).toFixed(1)}%` : ''}`],
    ['Run at', r.run.createdAt ? new Date(r.run.createdAt).toLocaleString() : '–'],
  ] : [];
  return h(`div.replay-res.${ok ? 'ok' : 'bad'}`,
    h('div.replay-verdict', h('span.rv-ico', icon(ok ? 'shieldCheck' : 'alert')),
      h('div', h('div.rv-title', ok ? 'REPRODUCED' : 'MISMATCH'),
        h('div.small', ok ? (r.judge ? 'Every published number matches the stored answers and marks. The AI judge’s marks are its opinion: they were counted again, not judged again.' : 'Every published number matches a fresh re-grade of the stored answers.') : 'This file does not reproduce. See what differs below.'))),
    h('div.small.muted.mt-s', name),
    r.run ? h('div.replay-checks.mt',
      row(c.prompts, 'Same questions', 'The seed regenerates exactly the questions in the file'),
      row(c.dataset, 'Same dataset', 'Dataset fingerprint (SHA-256) is unchanged'),
      row(c.metrics, 'Same numbers', r.judge ? 'Counting the stored marks again gives the published break rate' : 'Re-grading the stored answers gives the published break rate')) : null,
    info.length ? h('dl.kv.mt', ...info.flatMap(([k, v]) => [h('dt', k), h('dd', v)])) : null,
    r.problems?.length ? h('ul.replay-problems.mt', r.problems.map(p => h('li', p))) : null);
}
