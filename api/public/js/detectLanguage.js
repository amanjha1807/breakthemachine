// Works out which programming language a piece of code is written in, so nobody has
// to choose it from a list. The page uses it while you type, and the server uses it
// to pick the right scanners. It looks for signs that are typical of a language and
// adds up their points: the language with the most points wins.
export const LANGUAGE_NAMES = {
  javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', java: 'Java', c: 'C', cpp: 'C++', csharp: 'C#',
  go: 'Go', rust: 'Rust', php: 'PHP', ruby: 'Ruby', kotlin: 'Kotlin', swift: 'Swift', dart: 'Dart', r: 'R',
  sql: 'SQL', html: 'HTML', css: 'CSS', shell: 'Shell',
};

const SIGNS = {
  javascript: [
    [3, /\b(?:const|let|var)\s+[\w$[{][^=\n:]*=/], [3, /\bfunction\s*\*?\s*[\w$]*\s*\([^):]*\)\s*\{/], [2, /=>\s*[{(\w]/], [3, /\bconsole\.(?:log|error|warn)\(/],
    [4, /\brequire\(['"][^'"]+['"]\)|\bmodule\.exports\b/], [3, /^\s*import\s+[^;\n]*\bfrom\s+['"]/m], [3, /^\s*export\s+(?:default|const|function|class)\b/m],
    [3, /===|!==/], [3, /\bdocument\.\w+|\bwindow\.\w+|\baddEventListener\(/], [2, /\bJSON\.(?:parse|stringify)\(|\bMath\.\w+\(|\bnew Promise\(/], [2, /\b(?:app|router)\.(?:get|post|use|listen)\(/],
    [1, /\basync\s+(?:function\b|\()|\bawait\s/], [1, /`[^`]*\$\{/],
  ],
  // TypeScript is JavaScript with types: it gets the points of JavaScript too (see below).
  typescript: [
    [4, /^\s*(?:export\s+)?interface\s+\w+[^{\n]*\{[^}]*\w\??\s*:\s*[\w'"[{(]/m], [4, /^\s*(?:export\s+)?type\s+\w+(?:<[^>]*>)?\s*=/m],
    [4, /\b(?:const|let|var)\s+\w+\s*:\s*[\w<>[\]|{ ]+\s*=/], [4, /[(,]\s*\w+\??\s*:\s*(?:string|number|boolean|any|unknown|void|[A-Z]\w*(?:<[^>]*>)?)(?:\[\])?\s*[,)=]/],
    [4, /\)\s*:\s*(?:string|number|boolean|any|void|never|unknown|Promise<[^>]*>|[A-Z]\w*)(?:\[\])?\s*(?:\{|=>)/], [2, /\bas\s+(?:const|string|number|any|unknown)\b/], [3, /^\s*import\s+type\b/m],
  ],
  python: [
    [5, /^\s*(?:async\s+)?def\s+\w+\s*\([^)]*\)\s*(?:->\s*[^:\n]+)?:/m], [4, /^\s*(?:elif\b.*|except\b.*|else|try|finally):\s*(?:#.*)?$/m], [4, /^\s*from\s+[\w.]+\s+import\s/m], [3, /^\s*import\s+[\w.]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w.]+)*\s*$/m],
    [3, /^\s*(?:if|for|while|with)\s[^{};\n]*:\s*(?:#.*)?$/m], [4, /^\s*class\s+\w+(?:\([^)]*\))?:/m], [2, /(?<![\w.])print\s*\([^;\n]*\)\s*(?:#.*)?$/m], [4, /\bif\s+__name__\s*==/],
    [2, /\bself\.\w+/], [2, /\b(?:None|True|False)\b/], [2, /\bfor\s+\w+(?:\s*,\s*\w+)*\s+in\s+[^{\n]+:/], [2, /(?<![\w.])(?:range|len|input|int|str)\([^;{}\n]*\)\s*$/m], [2, /(?<!\w)f['"][^'"\n]*\{/], [2, /^\s*@\w+(?:\.\w+)*(?:\(.*\))?\s*\n\s*(?:async\s+)?def\b/m],
  ],
  java: [
    [6, /\bpublic\s+static\s+void\s+main\s*\(\s*(?:final\s+)?String/], [5, /\bSystem\.(?:out|err|in)\b/], [5, /^\s*import\s+(?:static\s+)?(?:java|javax|org|com)\.[\w.*]+;/m], [3, /^\s*package\s+[\w.]+;/m],
    [3, /\b(?:public|private|protected)\s+(?:static\s+|final\s+)*(?:class|interface|enum|void|int|String|boolean|double|long|List|Map)\b/], [3, /\bnew\s+(?:Scanner|ArrayList|HashMap|StringBuilder)\b/],
    [3, /@Override\b|\bthrows\s+\w+/], [2, /\bString\s+\w+\s*(?:=|;|,|\))/], [1, /\b(?:int|double|boolean|long)\s+\w+\s*=/],
  ],
  c: [
    [5, /^\s*#\s*include\s*<\w+\.h>/m], [3, /\b(?:printf|scanf|gets|fgets|strcpy|strcat|sprintf|puts)\s*\(/], [3, /\b(?:malloc|calloc|free|sizeof)\s*\(/], [3, /\bint\s+main\s*\(/],
    [2, /\bchar\s+\*?\w+\s*\[|\bstruct\s+\w+\s*(?:\{|\*)/], [1, /^\s*#\s*define\s/m], [1, /\b(?:int|char|float|double|void)\s+\*?\w+\s*[=;([]/],
  ],
  cpp: [
    [6, /^\s*#\s*include\s*<(?:iostream|string|vector|map|set|algorithm|memory|bits\/stdc\+\+\.h|unordered_map|queue|stack|fstream|sstream)>/m], [5, /\bstd::\w+/], [5, /\busing\s+namespace\s+\w+/], [4, /\b(?:cout|cerr)\s*<</], [4, /\bcin\s*>>/],
    [3, /\btemplate\s*</], [3, /\b(?:vector|map|unique_ptr|shared_ptr)\s*</], [2, /^\s*(?:public|private|protected)\s*:\s*$/m], [2, /\bint\s+main\s*\(/], [1, /\b\w+::\w+\(/],
  ],
  csharp: [
    [6, /^\s*using\s+System(?:\.[\w.]+)?;/m], [5, /\bConsole\.(?:Write|WriteLine|ReadLine)\s*\(/], [4, /^\s*namespace\s+[\w.]+\s*[;{]/m], [4, /\{\s*get;\s*(?:private\s+|init;|set;)?/], [3, /\bstatic\s+(?:async\s+Task|void)\s+Main\s*\(/],
    [2, /\b(?:public|private|internal)\s+(?:static\s+|async\s+|readonly\s+)*(?:string|int|bool|void|Task|IActionResult|class)\b/], [2, /\bstring\s+\w+\s*=|\bforeach\s*\(\s*var\b/],
  ],
  go: [[6, /^\s*package\s+\w+\s*$/m], [4, /^\s*func\s+(?:\(\w+\s+\*?\w+\)\s*)?\w+\s*\(/m], [4, /\bfmt\.\w+\(/], [3, /\w\s*:=\s/], [3, /\bif\s+err\s*!=\s*nil\b/], [2, /^\s*import\s+(?:\(|")/m], [2, /\bdefer\s+\w|\bgo\s+func\(|\bchan\s+\w/]],
  rust: [[4, /\bfn\s+\w+\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?:->\s*[^{]+)?\{/], [5, /\blet\s+mut\s+\w/], [5, /\b(?:println|print|format|vec|panic)!\s*[([]/], [3, /^\s*use\s+(?:std|crate|super)::/m], [3, /^\s*impl\b[^{]*\{/m], [2, /\.unwrap\(\)|&mut\s|&str\b/], [2, /\bmatch\s+[^{\n]+\{/]],
  php: [[8, /<\?php\b/i], [4, /\$_(?:GET|POST|REQUEST|SESSION|SERVER|COOKIE|FILES)\b/], [3, /^\s*\$\w+\s*=[^=]/m], [2, /\becho\s+["'$]/], [3, /\$\w+->\w+/], [2, /\bfunction\s+\w+\s*\([^)]*\$\w+/], [3, /\b(?:mysqli?_\w+|isset|array_\w+)\s*\(/]],
  ruby: [[4, /^\s*def\s+[\w.?!]+(?:\s*\([^)]*\))?\s*$/m], [2, /^\s*end\s*$/m], [3, /\bputs\s+\S/], [4, /\bdo\s*\|[^|\n]+\|/], [3, /^\s*require(?:_relative)?\s+['"]/m], [2, /^\s*(?:elsif|unless)\b/m], [3, /\battr_(?:accessor|reader|writer)\b/], [2, /#\{[^}]+\}/], [2, /^\s*class\s+[A-Z]\w*(?:\s*<\s*[\w:]+)?\s*$/m], [2, /\.(?:each|nil\?|empty\?)\b/]],
  kotlin: [[5, /\bfun\s+(?:<[^>]*>\s*)?[\w.]+\s*\([^)]*\)\s*(?::\s*[\w<>?]+\s*)?[{=]/], [3, /\bval\s+\w+\s*(?::\s*[\w<>?]+)?\s*=/], [2, /\bvar\s+\w+\s*:\s*(?:String|Int|Boolean|List)/], [3, /\bprintln\s*\((?!.*;)/], [4, /\bdata\s+class\b/], [2, /\bwhen\s*(?:\([^)]*\))?\s*\{|\?:|!!\./]],
  swift: [[4, /\bfunc\s+\w+\s*\([^():]*:[^()]*\)\s*(?:throws\s*)?(?:->\s*[\w[\]?<>]+\s*)?\{/], [5, /^\s*import\s+(?:Foundation|UIKit|SwiftUI)\b/m], [4, /\b(?:guard|if)\s+let\s+\w+/], [2, /\blet\s+\w+\s*:\s*(?:String|Int|Double|Bool|\[)/], [2, /"[^"\n]*\\\([^)]+\)/], [2, /\bfunc\s+\w+\s*\(\s*\)\s*(?:->[^{]+)?\{/]],
  dart: [[6, /^\s*import\s+'(?:package|dart):/m], [4, /\bvoid\s+main\s*\(\s*\)\s*(?:async\s*)?\{/], [4, /\bextends\s+State(?:less|ful)Widget\b|\bWidget\s+build\(/], [2, /\bfinal\s+\w+\s+\w+\s*=|\blate\s+\w+/]],
  r: [[5, /^\s*[\w.]+\s*<-\s*\S/m], [5, /<-\s*function\s*\(/], [4, /^\s*library\(\w+\)/m], [2, /\b(?:c|data\.frame|paste0?|ggplot)\s*\(/], [2, /%>%|\bTRUE\b|\bFALSE\b/]],
  sql: [[6, /^\s*(?:SELECT\b[\s\S]+?\bFROM|INSERT\s+INTO|UPDATE\s+\S+\s+SET|DELETE\s+FROM|CREATE\s+(?:TABLE|VIEW|INDEX|DATABASE|PROCEDURE)|ALTER\s+TABLE|DROP\s+TABLE|WITH\s+\w+\s+AS\s*\()/im], [2, /^\s*(?:WHERE|GROUP\s+BY|ORDER\s+BY|(?:LEFT|RIGHT|INNER)\s+JOIN|VALUES)\b/im]],
  html: [[8, /^\s*<!doctype\s+html/i], [5, /^\s*<(?:html|head|body|div|form|section|script|style|table|ul|p|h[1-6]|main|nav|header)\b[^>]*>/i], [2, /<\/(?:div|p|a|form|body|html|span|script|ul|table)>/i]],
  css: [[5, /(?:^|\}|\*\/)\s*(?:[.#]?[a-z][\w-]*|\*|:root)(?:[\s>+~,:.#[\]()="\w-]*)\{\s*[a-z-]+\s*:\s*[^;{}]+[;}]/i], [3, /\b(?:color|margin|padding|display|font-size|background|width|border)\s*:\s*[^;{}\n]+;/], [3, /^\s*@(?:media|import|keyframes|font-face)\b/m]],
  shell: [[8, /^#!\s*\/(?:usr\/)?(?:bin|local)\/(?:env\s+)?(?:ba|z|k)?sh\b/], [4, /^\s*if\s+\[{1,2}\s.*\]{1,2}\s*;?\s*(?:then)?\s*$/m], [3, /^\s*(?:fi|done|esac)\s*$/m], [3, /^\s*(?:sudo|apt(?:-get)?|cd|mkdir|rm|chmod|curl|export|grep)\s+[\w./~-]/m], [2, /^\s*echo\s+["'$\w]/m], [2, /\$\{?\w+\}?|\$\(/]],
};
const MIN_POINTS = 3;

export function detectLanguage(code) {
  const text = String(code ?? '').replace(/\r\n?/g, '\n').replace(/\n\s*\n/g, '\n').slice(0, 5000); // the start is enough, and it keeps typing quick
  const points = Object.fromEntries(Object.entries(SIGNS).map(([id, signs]) => [id, signs.reduce((sum, [n, re]) => sum + (re.test(text) ? n : 0), 0)]));
  if (points.typescript) points.typescript += points.javascript;
  if (points.cpp >= 4) points.cpp += points.c; // C++ programs also use a lot of C
  const [id, best] = Object.entries(points).sort((a, b) => b[1] - a[1])[0];
  return best >= MIN_POINTS ? id : null;
}

// "C++", "python 3" or "JavaScript (Node.js)", as an AI might write it, as one of our ids.
export function languageId(name) {
  const s = String(name ?? '').toLowerCase().replace(/\s*\(.*$/, '').replace(/[\s\d.]+$/, '').trim();
  const also = { js: 'javascript', ts: 'typescript', jsx: 'javascript', tsx: 'typescript', 'node.js': 'javascript', bash: 'shell', golang: 'go' };
  return Object.keys(LANGUAGE_NAMES).find(id => id === s || LANGUAGE_NAMES[id].toLowerCase() === s) ?? also[s] ?? null;
}
