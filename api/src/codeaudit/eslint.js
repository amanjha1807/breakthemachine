// Runs ESLint with the security plugin on JavaScript, fully offline. The code is
// only parsed, never executed. TypeScript and Python are left to the other scanners.
let enginePromise = null;

async function engine() {
  enginePromise ??= (async () => {
    try {
      const { ESLint } = await import('eslint');
      const security = (await import('eslint-plugin-security')).default;
      return new ESLint({
        overrideConfigFile: true,
        overrideConfig: [
          {
            files: ['**/*.js'],
            languageOptions: {
              ecmaVersion: 'latest',
              sourceType: 'module',
              globals: Object.fromEntries(
                ['setTimeout', 'setInterval', 'require', 'module', 'exports', 'process', 'window', 'document', 'console', 'Buffer', '__dirname']
                  .map(g => [g, 'readonly'])
              ),
              parserOptions: { ecmaFeatures: { jsx: true } },
            },
            plugins: { security },
            rules: {
              'no-eval': 'error',
              'no-implied-eval': 'error',
              'no-new-func': 'error',
              'no-script-url': 'error',
              'security/detect-child-process': 'warn',
              'security/detect-non-literal-fs-filename': 'warn',
              'security/detect-unsafe-regex': 'warn',
              'security/detect-possible-timing-attacks': 'warn',
              'security/detect-pseudoRandomBytes': 'warn',
              'security/detect-eval-with-expression': 'error',
              'security/detect-new-buffer': 'warn',
              'security/detect-buffer-noassert': 'warn',
              'security/detect-disable-mustache-escape': 'error',
              'security/detect-bidi-characters': 'error',
              'security/detect-non-literal-require': 'warn',
            },
          },
        ],
      });
    } catch {
      return null; // ESLint not installed: the rule scanner still runs
    }
  })();
  return enginePromise;
}

const MAP = {
  'no-eval': ['high', 'CWE-95', 'eval() runs text as code'],
  'no-implied-eval': ['high', 'CWE-95', 'String passed to setTimeout/setInterval runs as code'],
  'no-new-func': ['high', 'CWE-95', 'new Function() runs text as code'],
  'no-script-url': ['medium', 'CWE-79', 'javascript: URL can run scripts'],
  'security/detect-child-process': ['high', 'CWE-78', 'child_process used: check commands cannot include user input'],
  'security/detect-non-literal-fs-filename': ['medium', 'CWE-22', 'File path is not a fixed string'],
  'security/detect-unsafe-regex': ['medium', 'CWE-1333', 'Regular expression can take exponential time (ReDoS)'],
  'security/detect-possible-timing-attacks': ['medium', 'CWE-208', 'Secret compared with === can leak through timing'],
  'security/detect-pseudoRandomBytes': ['medium', 'CWE-338', 'pseudoRandomBytes is not cryptographically secure'],
  'security/detect-eval-with-expression': ['high', 'CWE-95', 'eval() with a variable'],
  'security/detect-new-buffer': ['low', 'CWE-119', 'new Buffer() is deprecated and unsafe'],
  'security/detect-buffer-noassert': ['medium', 'CWE-119', 'Buffer read without bounds check'],
  'security/detect-disable-mustache-escape': ['high', 'CWE-79', 'Template escaping turned off'],
  'security/detect-bidi-characters': ['high', 'CWE-1007', 'Hidden bidirectional characters (Trojan Source)'],
  'security/detect-non-literal-require': ['medium', 'CWE-829', 'require() with a variable path'],
};

export async function eslintAvailable() {
  return Boolean(await engine());
}

export async function scanWithEslint(code, language) {
  if (language !== 'javascript') return { ran: false, findings: [] };
  const eslint = await engine();
  if (!eslint) return { ran: false, findings: [] };
  const [result] = await eslint.lintText(code, { filePath: 'snippet.js' });
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  const findings = [];
  let parseError = null;
  for (const m of result.messages) {
    if (m.fatal || !m.ruleId) {
      parseError = m.message;
      continue;
    }
    const [severity, cwe, title] = MAP[m.ruleId] ?? ['low', null, m.message];
    findings.push({
      ruleId: `eslint:${m.ruleId}`,
      title,
      severity,
      cwe,
      line: m.line,
      why: m.message,
      fix: 'Review this line; see the rule documentation for the safe pattern.',
      snippet: lines[m.line - 1]?.trim().slice(0, 240) ?? '',
      source: 'eslint',
    });
  }
  return { ran: true, parseError, findings };
}
