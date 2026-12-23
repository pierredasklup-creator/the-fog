// Copy the browser-safe core and the three.js runtime into site/. Run after editing core/src.
import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const s = p => join(root, p);
mkdirSync(s('site/js/core'), { recursive: true });
for (const f of ['util.js', 'adapter.js', 'metrics.js', 'agents.js', 'portrait.js']) cpSync(s('core/src/' + f), s('site/js/core/' + f));
mkdirSync(s('site/vendor/addons/controls'), { recursive: true });
cpSync(s('node_modules/three/build/three.module.min.js'), s('site/vendor/three.module.min.js'));
cpSync(s('node_modules/three/examples/jsm/controls/OrbitControls.js'), s('site/vendor/addons/controls/OrbitControls.js'));
console.log('site/js/core and site/vendor updated');
