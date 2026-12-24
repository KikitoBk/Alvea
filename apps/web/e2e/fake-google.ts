import { expect, type Page } from '@playwright/test';

export type Event = Record<string, unknown> & { id: string };
export const DENTIST: Event = {
  id: 'dent',
  status: 'confirmed',
  summary: 'Dentiste',
  location: '3 rue des Lilas',
  description: '<p>Apporter la <b>radio</b></p>https://meet.example.test/abc',
  htmlLink: 'https://www.google.com/calendar/event?eid=dent',
  start: { dateTime: '2026-12-16T14:30:00+01:00', timeZone: 'Europe/Paris' },
  end: { dateTime: '2026-12-16T15:00:00+01:00', timeZone: 'Europe/Paris' },
};
export const TEAM: Event = {
  id: 'team',
  status: 'confirmed',
  summary: 'Point d’équipe',
  htmlLink: 'https://www.google.com/calendar/event?eid=team',
  start: { dateTime: '2026-09-07T10:00:00+02:00', timeZone: 'Europe/Paris' },
  end: { dateTime: '2026-09-07T10:30:00+02:00', timeZone: 'Europe/Paris' },
  recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
};
/** That Monday's is on Tuesday. */
export const MOVED: Event = {
  ...TEAM,
  id: 'team_20261221T090000Z',
  recurringEventId: 'team',
  recurrence: undefined,
  originalStartTime: { dateTime: '2026-12-21T10:00:00+01:00', timeZone: 'Europe/Paris' },
  start: { dateTime: '2026-12-22T11:00:00+01:00', timeZone: 'Europe/Paris' },
  end: { dateTime: '2026-12-22T11:30:00+01:00', timeZone: 'Europe/Paris' },
};
const HOLIDAYS: Event = { id: 'vac', status: 'confirmed', summary: 'Vacances', start: { date: '2026-12-24' }, end: { date: '2026-12-28' } };

/** Google and its two agendas, and our relay with its keys, or without. */
export async function google(page: Page, { on = true } = {}) {
  const g = { on, old: false, accepts: true, refreshed: 0, expired: false, forgets: false, news: [] as Event[], calls: [] as URL[], all: [DENTIST, TEAM, MOVED, HOLIDAYS] };
  await page.route('https://supabase.test/functions/v1/alvea', (route) => {
    const ask = route.request().postDataJSON() as { service: string; path?: string; body?: Record<string, string> };
    if (ask.service === 'status') return route.fulfill({ json: { tmdb: false, steam: false, steam_search: false, igdb: false, mal: null, push: false, ...(g.old ? {} : { google: g.on ? 'client.apps.googleusercontent.com' : null }) } });
    if (ask.service !== 'google' || ask.path !== 'token') return route.fulfill({ status: 501, json: { error: 'non' } });
    if (ask.body!.grant_type === 'refresh_token') {
      g.refreshed++;
      return g.expired ? route.fulfill({ status: 400, json: { error: 'invalid_grant' } }) : route.fulfill({ json: { access_token: `a${g.refreshed + 1}`, expires_in: 3600 } });
    }
    return route.fulfill({ json: { access_token: 'a1', refresh_token: 'r', expires_in: 3600, scope: 'https://www.googleapis.com/auth/calendar.readonly' } });
  });
  await page.route('https://accounts.google.com/o/oauth2/v2/auth**', (route) => {
    const q = new URL(route.request().url()).searchParams;
    expect(q.get('scope')).toBe('https://www.googleapis.com/auth/calendar.readonly');
    expect(q.get('code_challenge_method')).toBe('S256');
    return route.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}?${g.accepts ? 'code=le-code' : 'error=access_denied'}&state=${q.get('state')}` } });
  });
  await page.route('https://www.googleapis.com/calendar/v3/**', (route) => {
    const url = new URL(route.request().url());
    g.calls.push(url);
    if (g.expired) return route.fulfill({ status: 401, json: {} });
    if (url.pathname.endsWith('/calendarList'))
      return route.fulfill({ json: { items: [{ id: 'moi@example.test', summary: 'moi@example.test', primary: true, accessRole: 'owner' }, { id: 'equipe@group.calendar.google.com', summary: 'Équipe', accessRole: 'reader' }, { id: 'occupe@example.test', summary: 'Occupé seulement', accessRole: 'freeBusyReader' }] } });
    if (!url.pathname.includes('moi%40example.test')) return route.fulfill({ json: { items: [], nextSyncToken: 's' } });
    if (url.searchParams.has('syncToken')) {
      if (g.forgets) {
        g.forgets = false;
        return route.fulfill({ status: 410, json: {} });
      }
      return route.fulfill({ json: { items: g.news.splice(0), nextSyncToken: 's2' } });
    }
    return route.fulfill({ json: { items: g.all, nextSyncToken: 's1' } });
  });
  return g;
}
