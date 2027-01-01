// Hourly alert mail and the Monday usage email. These need more CPU and more database calls than a free Worker allows,
// so GitHub Actions runs them in Node, against the same Neon database the site uses.
process.env.ALERTS_JOB = '1';
process.env.SITE_ENV = process.env.SITE_ENV || 'production';

const alerts = (await import('../lib/alerts-handler.js')).default;
const usage = (await import('../api/usage.js')).default;

function fakeRes() {
  const out = { status: 200, body: null };
  const res = {
    setHeader() { return res; },
    status(code) { out.status = code; return res; },
    json(value) { out.body = value; return res; },
    send(value) { out.body = value; return res; },
    end() { return res; },
  };
  return { out, res };
}

const hourly = fakeRes();
await alerts({ method: 'GET', query: { alerts: '1', job: 'hourly' }, headers: {} }, hourly.res);
if (hourly.out.status >= 400) {
  console.error('alerts job failed', hourly.out.status, hourly.out.body);
  process.exitCode = 1;
} else {
  console.log('alerts', hourly.out.body);
}

if (new Date().getUTCDay() === 1) {
  const weekly = fakeRes();
  await usage({ method: 'GET', query: {}, headers: {} }, weekly.res);
  if (weekly.out.status >= 400) {
    console.error('usage job failed', weekly.out.status, weekly.out.body);
    process.exitCode = 1;
  } else {
    console.log('usage', weekly.out.status);
  }
}
