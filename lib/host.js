// Production is the live site. Preview copies and local runs must not mail strangers or count visits.
export function isProduction() {
  return process.env.SITE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}
