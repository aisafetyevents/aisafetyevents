// Writes lib/cities.js, the list behind the "near a city" filter. Run it again only to refresh the list:
//   npm install --no-save all-the-cities && node scripts/cities.mjs
// Data: GeoNames (https://www.geonames.org), CC BY 4.0, through the npm package all-the-cities.
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const cities = createRequire(process.cwd() + '/')('all-the-cities');
const MIN = 10000;
const byCountry = {};
for (const c of cities.filter((x) => x.population >= MIN).sort((a, b) => b.population - a.population)) {
  const [lon, lat] = c.loc.coordinates;
  const name = c.name.replace(/[|;'\\]/g, (ch) => (ch === "'" ? '’' : ' '));
  (byCountry[c.country] ||= []).push([name, c.country === 'US' ? c.adminCode : '', lat.toFixed(2), lon.toFixed(2), Math.round(c.population / 1000)].join('|'));
}
const lines = Object.keys(byCountry).sort().map((k) => `  ${k}: '${byCountry[k].join(';')}',`);
await writeFile(new URL('../lib/cities.js', import.meta.url), `// Made by scripts/cities.mjs, not by hand. Cities with ${MIN} or more people: name|US state|latitude|longitude|thousands of people.
// Data: GeoNames (https://www.geonames.org), CC BY 4.0.
export default {
${lines.join('\n')}
};
`);
