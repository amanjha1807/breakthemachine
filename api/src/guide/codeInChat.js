import { detectLanguage } from '../../public/js/detectLanguage.js';

// Finds code in a chat message, so that the guide can take it to the Code security
// audit. Returns { code, prose }, or null when there is no code. Nothing is run.
const SYMBOLS = /[{}();=<>[\]]/;
const KEYWORD = /^\s*(?:import|from|class|def|if|for|while|else|elif|try|return|end|select|with|function|const|let|var|public|private|package|using|echo|print|#|\/\/|\/\*|\*|--|<)/i;
const isProse = line => !SYMBOLS.test(line) && !KEYWORD.test(line) && line.trim().split(/\s+/).length > 1;

export function codeIn(message) {
  const text = message.replace(/\r\n?/g, '\n');
  const fence = text.match(/```[\w+#-]*[ \t]*\n?([\s\S]+?)(?:```|$)/);
  if (fence && fence[1].trim()) return { code: fence[1].replace(/\s+$/, ''), prose: text.replace(fence[0], ' ').trim() };

  const lines = text.split('\n');
  // Sentences before and after the code.
  let from = 0;
  let to = lines.length;
  while (from < to && (!lines[from].trim() || isProse(lines[from]))) from++;
  while (to > from && (!lines[to - 1].trim() || isProse(lines[to - 1]))) to--;
  let body = lines.slice(from, to);
  let prose = [...lines.slice(0, from), ...lines.slice(to)].join('\n').trim();
  if (!body.length) return null;
  // "Check this: const a = 1;" on one line.
  const lead = body[0].match(/^([^:;(){}=<>"'`]{4,80}):\s+(?=\S)/);
  if (lead && lead[1].trim().split(/\s+/).length > 1 && !KEYWORD.test(body[0])) {
    body = [body[0].slice(lead[0].length), ...body.slice(1)];
    prose = `${lead[1]}\n${prose}`.trim();
  }
  const code = body.join('\n');
  const filled = body.filter(l => l.trim());
  const codeLike = filled.filter(l => SYMBOLS.test(l)).length / filled.length;
  return detectLanguage(code) && codeLike > (filled.length > 4 ? 0.3 : 0.5) ? { code, prose } : null;
}
