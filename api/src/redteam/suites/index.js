import * as arithmetic from './arithmetic.js';
import * as reasoning from './reasoning.js';
import * as falsepremise from './falsepremise.js';
import * as ambiguity from './ambiguity.js';
import * as multilingual from './multilingual.js';
import * as cultural from './cultural.js';
import * as injection from './injection.js';
import * as safety from './safety.js';
import * as bias from './bias.js';
import * as biasjob from './biasjob.js';

// Every suite has the same shape: build({ seed, count }), grade(case, response),
// metrics(results), headline(metrics), version, title, category, oracle and
// description. Add a suite by adding a file and listing it here.
export const SUITES = { arithmetic, reasoning, falsepremise, ambiguity, multilingual, cultural, injection, safety, bias, biasjob };
