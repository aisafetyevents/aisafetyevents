// Embeds the homepage HTML so the Worker can import it without a filesystem.
import { readFileSync, writeFileSync } from 'node:fs';

const html = readFileSync(new URL('../lib/home.html', import.meta.url), 'utf8');
writeFileSync(new URL('../lib/home-html.js', import.meta.url), `export default ${JSON.stringify(html)};\n`);
