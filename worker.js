// Cloudflare Worker: static files first, then the routes that still have to run.
import listedSnap from './data/listed-snapshot.json' with { type: 'json' };
import apiById from './data/api-by-id.json' with { type: 'json' };
import { useApiEvents } from './lib/api.js';
import { useSnapshot } from './lib/snapshot.js';
import { runHandler } from './lib/node-handler.js';
import ORGS from './orgs.js';
import about from './api/about.js';
import cities from './api/cities.js';
import count from './api/count.js';
import events from './api/events.js';
import groups from './api/groups.js';
import calendar from './api/events.ics.js';
import feedback from './api/feedback.js';
import page from './api/page.js';
import review from './api/review.js';
import submit from './api/submit.js';
import usage from './api/usage.js';
import v1 from './api/v1/events.js';

useSnapshot(listedSnap);
useApiEvents(apiById);

const ORG = new Set(ORGS.map((o) => o.slug));

function pageQuery(url) {
  const path = url.pathname.replace(/\/$/, '') || '/';
  if (path === '/action') return { action: '1' };
  if (path === '/developers') return { developers: '1' };
  if (path === '/embed' || path === '/embed.html') {
    return {
      embed: '1',
      city: url.searchParams.get('city') || '',
      country: url.searchParams.get('country') || '',
      place: url.searchParams.get('place') || '',
      org: url.searchParams.get('org') || '',
    };
  }
  if (path === '/sitemap.xml') return { sitemap: '1' };
  const event = /^\/event\/([^/]+?)(?:\.html)?$/.exec(path);
  if (event) return { event: decodeURIComponent(event[1]) };
  const org = /^\/by\/([^/]+?)(?:\.html)?$/.exec(path);
  if (org) return { org: decodeURIComponent(org[1]) };
  const place = /^\/in\/([^/]+?)(?:\/([^/]+?))?(?:\.html)?$/.exec(path);
  if (place) return { country: decodeURIComponent(place[1]), ...(place[2] ? { city: decodeURIComponent(place[2].replace(/\.html$/, '')) } : {}) };
  return null;
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '') || '/';

  if (path === '/api/events') return env.ASSETS.fetch(new URL('/events.json', url));
  if (path === '/api/about') return env.ASSETS.fetch(new URL('/about.json', url));
  if (path === '/api/v1/events' && ![...url.searchParams.keys()].length && (request.method === 'GET' || request.method === 'HEAD')) {
    const file = await env.ASSETS.fetch(new URL('/v1-events.json', url));
    const headers = new Headers(file.headers);
    headers.set('access-control-allow-origin', '*');
    headers.set('content-type', 'application/json; charset=utf-8');
    headers.set('cache-control', 'public, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=86400');
    return new Response(request.method === 'HEAD' ? null : file.body, { status: file.status, headers });
  }

  const api = {
    '/api/cities': cities,
    '/api/events.ics': calendar,
    '/api/v1/events': v1,
    '/api/submit': submit,
    '/api/feedback': feedback,
    '/api/count': count,
    '/api/review': review,
    '/api/usage': usage,
    '/api/alerts': page,
    '/api/page': page,
    '/api/about': about,
    '/api/events': events,
    '/api/groups': groups,
  }[path];
  if (api) {
    if (path === '/api/alerts' || path === '/api/page') {
      const reqUrl = new URL(request.url);
      if (path === '/api/alerts') reqUrl.searchParams.set('alerts', '1');
      request = new Request(reqUrl, request);
    }
    return runHandler(api, request);
  }

  if (path === '/alerts' || path.startsWith('/alerts/')) {
    const reqUrl = new URL(request.url);
    reqUrl.searchParams.set('alerts', '1');
    if (path.startsWith('/alerts/')) reqUrl.searchParams.set('page', path.slice('/alerts/'.length));
    return runHandler(page, new Request(reqUrl, request));
  }

  const slug = path.slice(1).toLowerCase();
  if (ORG.has(slug) && !path.slice(1).includes('/')) {
    return Response.redirect(`${url.origin}/?endorsedBy=${encodeURIComponent(path.slice(1))}`, 302);
  }

  const query = pageQuery(url);
  if (query) {
    const reqUrl = new URL(request.url);
    for (const [k, v] of Object.entries(query)) reqUrl.searchParams.set(k, v);
    return runHandler(page, new Request(reqUrl, request));
  }

  return env.ASSETS.fetch(request);
}

export default {
  fetch: route,
};
