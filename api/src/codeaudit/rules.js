// Deterministic security rules for AI-written code. Plain regular expressions
// over each line (plus a few whole-file checks), so every finding points to an
// exact line and the same code always gives the same report.
//
// Severity: critical > high > medium > low. CWE ids link each finding to the
// public weakness catalogue (https://cwe.mitre.org).

const JS = ['javascript', 'typescript'];
const PY = ['python'];
const ALL = [...JS, ...PY, 'other'];

const USER_INPUT_JS = /\breq\.(?:params|query|body|headers|cookies)\b/;
const USER_INPUT_PY = /\brequest\.(?:args|form|json|values|get_json|data|cookies|headers)\b|\binput\s*\(/;

export const LINE_RULES = [
  // ---- Secrets (any language) ----
  {
    id: 'hardcoded-secret',
    title: 'Hard-coded secret',
    severity: 'critical',
    cwe: 'CWE-798',
    langs: ALL,
    test: l =>
      /\b\w*(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret)\w*['"]?\s*[:=]\s*['"`][^'"`\s]{6,}['"`]/i.test(l) &&
      !/process\.env|os\.environ|getenv|example|changeme|your[_-]|<|placeholder|\*\*\*/i.test(l),
    why: 'A secret written in the code is visible to anyone who can read the code or its history.',
    fix: 'Load it from an environment variable or a secrets manager, and rotate the exposed value.',
  },
  {
    id: 'provider-key',
    title: 'Cloud or API key in code',
    severity: 'critical',
    cwe: 'CWE-798',
    langs: ALL,
    test: l => /\b(?:sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|AIza[0-9A-Za-z_-]{35}|xox[bap]-[A-Za-z0-9-]{10,})\b|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(l),
    why: 'This looks like a real provider key. Leaked keys are found and abused by bots within minutes.',
    fix: 'Revoke the key now, then load a new one from an environment variable.',
  },

  // ---- Injection ----
  {
    id: 'sql-injection',
    title: 'SQL built from strings (SQL injection)',
    severity: 'critical',
    cwe: 'CWE-89',
    langs: ALL,
    test: l =>
      /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^;]*\b(?:FROM|INTO|SET|WHERE)\b/i.test(l) &&
      (/['"]\s*\+\s*[\w.[\]]+|\+\s*['"]/.test(l) || /`[^`]*\$\{/.test(l) || /\bf['"]/.test(l) || /%\s*\(?[\w.]+\)?\s*\)?\s*$/.test(l) || /['"]\s*%\s*\(?\w/.test(l) || /\.format\(/.test(l)),
    why: 'User input pasted into a SQL string can change the query and read or delete any data.',
    fix: 'Use parameterised queries (placeholders such as ? or $1, or %s with a parameter tuple).',
  },
  {
    id: 'nosql-injection',
    title: 'Request data used directly as a database filter',
    severity: 'high',
    cwe: 'CWE-943',
    langs: JS,
    test: l => /\.(?:find|findOne|findOneAndUpdate|updateOne|updateMany|deleteOne|deleteMany|countDocuments)\s*\(\s*req\.(?:body|query)\b/.test(l),
    why: 'An attacker can send operators such as {"$ne": null} and match records they should not see.',
    fix: 'Validate input with a schema (e.g. Zod) and build the filter from known fields only.',
  },
  {
    id: 'command-injection',
    title: 'Shell command built from input (command injection)',
    severity: 'critical',
    cwe: 'CWE-78',
    langs: ALL,
    test: l =>
      (/\b(?:exec|execSync|spawnSync)\s*\(\s*(?:`[^`]*\$\{|['"][^'"]*['"]\s*\+|[a-zA-Z_][\w.]*\s*\+)/.test(l)) ||
      /\bos\.system\s*\(\s*(?:f['"]|['"][^'"]*['"]\s*\+|[\w.]+\s*\+)/.test(l) ||
      /\bsubprocess\.\w+\([^)]*shell\s*=\s*True/.test(l),
    why: 'Input placed in a shell command can run any program on the server.',
    fix: 'Use execFile / spawn with an argument array (or subprocess with a list and shell=False), and validate input.',
  },
  {
    id: 'code-eval',
    title: 'Dynamic code execution (eval)',
    severity: 'high',
    cwe: 'CWE-95',
    langs: ALL,
    // In JavaScript exec() is child_process (covered above); in Python it runs code.
    test: (l, lang) =>
      /(?<![\w.])eval\s*\(/.test(l) || /\bnew\s+Function\s*\(/.test(l) || (lang === 'python' && /(?<![\w.])exec\s*\(/.test(l)),
    why: 'eval runs any text as code. If the text can come from a user, they control the server.',
    fix: 'Remove eval. Parse data with JSON.parse / ast.literal_eval, or map allowed actions to functions.',
  },
  {
    id: 'unsafe-deserialization',
    title: 'Unsafe deserialisation',
    severity: 'high',
    cwe: 'CWE-502',
    langs: PY,
    test: l => /\bpickle\.loads?\s*\(|\bmarshal\.loads?\s*\(/.test(l) || (/\byaml\.load\s*\(/.test(l) && !/SafeLoader|safe_load/.test(l)),
    why: 'Loading pickle or unsafe YAML from untrusted data can run attacker code.',
    fix: 'Use json, or yaml.safe_load. Never unpickle data from users or the network.',
  },

  // ---- Access control ----
  {
    id: 'idor',
    title: 'Record fetched by ID without an owner check (IDOR)',
    severity: 'high',
    cwe: 'CWE-639',
    langs: JS,
    test: l =>
      (/\.(?:findById|findByPk|findByIdAndUpdate|findByIdAndDelete)\s*\(\s*req\.params\.\w+/.test(l) ||
        /\.(?:findOne|deleteOne|updateOne|findOneAndUpdate|findOneAndDelete)\s*\(\s*\{\s*_?id\s*:\s*req\.params\.\w+\s*\}/.test(l)) &&
      !/\b(?:userId|owner|ownerId|user_id|createdBy|tenantId)\b/.test(l),
    why: 'Any signed-in user can change the ID in the URL and read or edit another user\'s data.',
    fix: 'Filter by the owner too, e.g. findOne({ _id: req.params.id, userId: req.user.id }), and return 404 if not found.',
  },
  {
    id: 'mass-assignment',
    title: 'Whole request body saved to the database (mass assignment)',
    severity: 'medium',
    cwe: 'CWE-915',
    langs: JS,
    test: l => /\.(?:create|insertOne|update|updateOne|findByIdAndUpdate|findOneAndUpdate|save)\s*\([^)]*\breq\.body\s*[),]/.test(l) || /new\s+[A-Z]\w*\(\s*req\.body\s*\)/.test(l),
    why: 'A user can add fields such as "role":"admin" or "balance" and they will be saved.',
    fix: 'Validate the body and copy only the allowed fields.',
  },
  {
    id: 'sensitive-response',
    title: 'Full user record sent in a response',
    severity: 'medium',
    cwe: 'CWE-200',
    langs: JS,
    test: l => /\bres\.(?:json|send)\s*\(\s*(?:user|users|account|customer|profile)\s*\)/.test(l),
    why: 'Database records often include password hashes, emails, tokens or internal fields.',
    fix: 'Return only the fields the client needs (e.g. { id, name }), or exclude secrets in the query.',
  },
  {
    id: 'jwt-none',
    title: 'JWT accepted without proper verification',
    severity: 'critical',
    cwe: 'CWE-347',
    langs: ALL,
    test: l => /algorithms\s*[:=]\s*\[\s*['"]none['"]/i.test(l) || /\bjwt\.decode\s*\(/.test(l) && /\b(?:auth|user|token|req)\b/i.test(l) || /verify_signature['"]?\s*:\s*False/.test(l),
    why: 'jwt.decode does not check the signature, so anyone can forge a token.',
    fix: 'Use jwt.verify with a secret and a fixed algorithm list such as ["HS256"].',
  },

  // ---- Web ----
  {
    id: 'xss-html',
    title: 'HTML built from data (cross-site scripting)',
    severity: 'high',
    cwe: 'CWE-79',
    langs: JS,
    test: l =>
      (/\.(?:innerHTML|outerHTML)\s*\+?=\s*(?!['"][^'"$]*['"]\s*;?\s*$)/.test(l)) ||
      /dangerouslySetInnerHTML/.test(l) ||
      /\bdocument\.write\s*\(/.test(l) ||
      (/\bres\.send\s*\(/.test(l) && USER_INPUT_JS.test(l)),
    why: 'Text from users placed into HTML can run scripts in other users\' browsers and steal sessions.',
    fix: 'Use textContent, or escape the value / sanitise it with a library such as DOMPurify.',
  },
  {
    id: 'open-redirect',
    title: 'Redirect to a user-supplied URL',
    severity: 'medium',
    cwe: 'CWE-601',
    langs: ALL,
    test: l => /\b(?:res\.redirect|redirect)\s*\(\s*(?:req\.(?:query|params|body)|request\.args)/.test(l),
    why: 'Attackers can send links on your domain that forward victims to a phishing site.',
    fix: 'Redirect only to relative paths or to an allow-list of known URLs.',
  },
  {
    id: 'path-traversal',
    title: 'File path built from user input (path traversal)',
    severity: 'high',
    cwe: 'CWE-22',
    langs: ALL,
    test: l =>
      (/\b(?:readFile|readFileSync|createReadStream|writeFile|writeFileSync|sendFile|unlink|unlinkSync|download)\s*\(/.test(l) && USER_INPUT_JS.test(l)) ||
      (/\b(?:open|send_file|send_from_directory)\s*\(/.test(l) && USER_INPUT_PY.test(l)),
    why: 'Input such as ../../etc/passwd can read or overwrite files outside the intended folder.',
    fix: 'Resolve the path, check it stays inside a fixed base folder, or map IDs to file names.',
  },
  {
    id: 'cors-any',
    title: 'CORS allows every website',
    severity: 'low',
    cwe: 'CWE-942',
    langs: ALL,
    test: l => /origin\s*:\s*['"]\*['"]|Access-Control-Allow-Origin['"]?\s*,\s*['"]\*['"]|origin\s*:\s*true\b|CORS\(\s*app\s*\)/.test(l),
    why: 'Any website can call this API from a visitor\'s browser.',
    fix: 'List the exact origins that may call the API.',
  },

  // ---- Crypto and transport ----
  {
    id: 'tls-disabled',
    title: 'TLS certificate checking turned off',
    severity: 'high',
    cwe: 'CWE-295',
    langs: ALL,
    test: l => /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED['"]?\]?\s*=\s*['"]?0|verify\s*=\s*False|ssl\._create_unverified_context|CERT_NONE/.test(l),
    why: 'Anyone on the network can intercept and change the traffic (man-in-the-middle).',
    fix: 'Remove the override. If you use a private CA, pass its certificate instead.',
  },
  {
    id: 'weak-hash',
    title: 'Weak hash (MD5 or SHA-1)',
    severity: 'medium',
    cwe: 'CWE-328',
    langs: ALL,
    test: l => /createHash\s*\(\s*['"](?:md5|sha1)['"]|hashlib\.(?:md5|sha1)\s*\(|\bmd5\s*\(/i.test(l),
    why: 'MD5 and SHA-1 are broken. For passwords, any fast hash can be cracked quickly.',
    fix: 'Use bcrypt, scrypt or Argon2 for passwords, and SHA-256 or better elsewhere.',
  },
  {
    id: 'insecure-random',
    title: 'Predictable random number used for a secret',
    severity: 'medium',
    cwe: 'CWE-338',
    langs: ALL,
    test: l => /Math\.random\s*\(|\brandom\.(?:random|randint|choice|choices|randrange)\s*\(/.test(l) && /\b(?:token|otp|password|passwd|secret|session|reset|key|salt|nonce|code)\w*\b/i.test(l),
    why: 'Math.random and Python random are predictable, so tokens and OTPs can be guessed.',
    fix: 'Use crypto.randomBytes / crypto.randomInt (Node) or the secrets module (Python).',
  },
  {
    id: 'plaintext-password',
    title: 'Password compared or stored in plain text',
    severity: 'high',
    cwe: 'CWE-256',
    langs: ALL,
    test: l => /\bpassword\b\s*(?:===?|!==?)\s*(?:req\.body\.password|user\.password|password)\b/i.test(l) || /\buser\.password\s*(?:===?|==)\s*/i.test(l),
    why: 'Plain-text passwords are exposed in any data leak, and simple comparison leaks timing.',
    fix: 'Store a bcrypt or Argon2 hash and compare with bcrypt.compare.',
  },

  // ---- Operations ----
  {
    id: 'debug-mode',
    title: 'Debug mode enabled',
    severity: 'medium',
    cwe: 'CWE-489',
    langs: PY,
    test: l => /\.run\([^)]*debug\s*=\s*True|DEBUG\s*=\s*True/.test(l),
    why: 'Debug pages show source code and can allow running code on the server.',
    fix: 'Turn debug off in production; read it from an environment variable.',
  },
  {
    id: 'log-secret',
    title: 'Secret written to the logs',
    severity: 'low',
    cwe: 'CWE-532',
    langs: ALL,
    test: l => /\b(?:console\.(?:log|info|debug)|print|logger\.\w+|logging\.\w+)\s*\([^)]*\b(?:password|passwd|token|secret|otp|api_?key)\b/i.test(l),
    why: 'Logs are read by many people and tools; secrets in them leak.',
    fix: 'Log an ID or a masked value instead.',
  },
];

const AUTH_MW = /\b(?:auth\w*|authenticate\w*|requireAuth|isAuth\w*|protect|ensureLoggedIn|verifyToken|checkAuth|requireUser|passport\.authenticate|jwtAuth|login_required)\b/;
const SENSITIVE_ROUTE = /['"`][^'"`]*(?::\w*id\b|\/users?\b|\/admin|\/accounts?\b|\/orders?\b|\/profile|\/payments?\b|\/me\b)[^'"`]*['"`]/i;

// Whole-file checks that need more than one line of context.
export function fileRules(lines, language) {
  const out = [];
  const code = lines.join('\n');

  if (JS.includes(language)) {
    // Routes to user data with no authentication middleware.
    const globalAuth = /\b(?:app|router)\.use\s*\(\s*[^)]*\b(?:auth\w*|authenticate\w*|requireAuth|protect|verifyToken|passport)/.test(code);
    if (!globalAuth) {
      lines.forEach((l, i) => {
        const m = l.match(/\b(?:app|router)\.(?:get|post|put|patch|delete)\s*\((.*)$/);
        if (m && SENSITIVE_ROUTE.test(m[1]) && !AUTH_MW.test(m[1])) {
          out.push({
            ruleId: 'missing-auth',
            title: 'Route to user data has no authentication',
            severity: 'high',
            cwe: 'CWE-306',
            line: i + 1,
            why: 'Anyone on the internet can call this route without signing in.',
            fix: 'Add an authentication middleware to the route (or router.use(authenticate)) and check the user owns the record.',
          });
        }
      });
    }

    // Async Express handlers with no error handling crash or hang on errors.
    const asyncHandler = lines.findIndex(l => /\basync\s*\(\s*req\s*,\s*res\b/.test(l));
    if (asyncHandler >= 0 && !/\btry\s*\{/.test(code) && !/\bnext\s*\(\s*\w+\s*\)/.test(code) && !/asyncHandler|express-async-errors/.test(code)) {
      out.push({
        ruleId: 'unhandled-async',
        title: 'Async route has no error handling',
        severity: 'low',
        cwe: 'CWE-755',
        line: asyncHandler + 1,
        why: 'A database error becomes an unhandled rejection: the request hangs or the server prints internal details.',
        fix: 'Wrap the handler body in try/catch and call next(err), or use a shared async wrapper.',
      });
    }

    // Login or OTP routes with no rate limiting invite password guessing.
    const loginLine = lines.findIndex(l => /\.(?:post)\s*\(\s*['"`][^'"`]*(?:login|signin|otp|verify|reset)/i.test(l));
    if (loginLine >= 0 && !/rate-?limit|rateLimit|limiter|slowDown|throttle/i.test(code)) {
      out.push({
        ruleId: 'no-rate-limit',
        title: 'Login or OTP route without rate limiting',
        severity: 'medium',
        cwe: 'CWE-307',
        line: loginLine + 1,
        why: 'Attackers can try thousands of passwords or OTP codes per minute.',
        fix: 'Add a rate limiter (e.g. express-rate-limit) to this route.',
      });
    }
  }

  if (PY.includes(language)) {
    const routeLine = lines.findIndex(l => /@\w+\.(?:route|get|post|put|delete)\s*\(\s*['"][^'"]*<\w*id>/.test(l));
    if (routeLine >= 0 && !/login_required|jwt_required|Depends\(|current_user|permission_classes|IsAuthenticated/.test(code)) {
      out.push({
        ruleId: 'missing-auth',
        title: 'Route to a record has no authentication',
        severity: 'high',
        cwe: 'CWE-306',
        line: routeLine + 1,
        why: 'Anyone can call this route without signing in, and change the ID to read other records.',
        fix: 'Require a signed-in user (e.g. @login_required) and check the record belongs to them.',
      });
    }
  }
  return out;
}

export const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

// Runs every rule on the code. Returns findings sorted by severity, then line.
export function scanWithRules(code, language) {
  const lines = String(code).replace(/\r\n?/g, '\n').split('\n');
  const findings = [];
  lines.forEach((raw, i) => {
    const l = raw.length > 2000 ? raw.slice(0, 2000) : raw;
    // Skip comment-only lines, so documentation does not trigger rules.
    if (/^\s*(?:\/\/|#|\*|\/\*)/.test(l)) return;
    for (const r of LINE_RULES) {
      if (!r.langs.includes(language) && language !== 'other') continue;
      if (r.test(l, language)) {
        findings.push({ ruleId: r.id, title: r.title, severity: r.severity, cwe: r.cwe, line: i + 1, why: r.why, fix: r.fix });
      }
    }
  });
  findings.push(...fileRules(lines, language));
  return findings
    .map(f => ({ ...f, snippet: lines[f.line - 1]?.trim().slice(0, 240) ?? '', source: 'rules' }))
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.line - b.line);
}
