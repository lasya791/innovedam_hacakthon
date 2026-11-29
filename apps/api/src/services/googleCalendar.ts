import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';
import { env } from '../lib/env';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_CAL_API = 'https://www.googleapis.com/calendar/v3';

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID.trim() && env.GOOGLE_CLIENT_SECRET.trim());
}

export function buildGoogleOAuthUrl(userId: string, redirectUri = env.GOOGLE_REDIRECT_URI): string {
  const state = jwt.sign({ userId, purpose: 'gcal_oauth' }, env.JWT_SECRET, { expiresIn: '15m' });
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email',
    state,
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

export function verifyGoogleOAuthState(state: string): { userId: string } {
  const payload = jwt.verify(state, env.JWT_SECRET) as { userId: string; purpose?: string };
  if (payload.purpose !== 'gcal_oauth' || !payload.userId) {
    throw new Error('Invalid OAuth state');
  }
  return { userId: payload.userId };
}

export async function exchangeGoogleCode(code: string, redirectUri = env.GOOGLE_REDIRECT_URI) {
  const body = new URLSearchParams({
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    throw new Error(`Google token exchange failed (${res.status}): ${await res.text()}`);
  }
  const tokens: any = await res.json();

  let googleEmail: string | null = null;
  try {
    const uRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (uRes.ok) {
      const profile: any = await uRes.json();
      googleEmail = profile.email ?? null;
    }
  } catch {
    // Email lookup optional
  }

  return {
    accessToken: String(tokens.access_token),
    refreshToken: tokens.refresh_token ? String(tokens.refresh_token) : null,
    tokenExpiresAt: tokens.expires_in
      ? new Date(Date.now() + Number(tokens.expires_in) * 1000)
      : null,
    googleEmail,
  };
}

async function getValidAccessToken(userId: string): Promise<string | null> {
  if (!isGoogleOAuthConfigured()) return null;
  const conn = await prisma.userCalendarConnection.findUnique({ where: { userId } });
  if (!conn) return null;

  const isExpiring =
    conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() < Date.now() + 60_000;
  if (!isExpiring) return conn.accessToken;
  if (!conn.refreshToken) return conn.accessToken;

  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: conn.refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) return null;

  const refreshed: any = await res.json();
  const nextExpiry = refreshed.expires_in
    ? new Date(Date.now() + Number(refreshed.expires_in) * 1000)
    : conn.tokenExpiresAt;

  await prisma.userCalendarConnection.update({
    where: { userId },
    data: {
      accessToken: String(refreshed.access_token),
      tokenExpiresAt: nextExpiry,
    },
  });
  return String(refreshed.access_token);
}

/**
 * Rule R4 Guard: Never export raw Confidential decision/milestone descriptions
 * out of OneStop into an external third-party Google Calendar.
 */
function buildR4SafeGooglePayload(evt: {
  title: string;
  description: string;
  startAt: Date;
  endAt: Date;
  visibility: string;
  status: string;
  team: string;
  sourceType: string;
}) {
  const isConf = evt.visibility === 'Confidential';
  const safeSummary =
    evt.status === 'CANCELLED'
      ? `[WITHDRAWN] ${isConf ? `[${evt.team}] Restricted Action Block` : evt.title}`
      : isConf
        ? `[${evt.team}] OneStop Coordinated Action (R4 Redacted)`
        : evt.title;

  const safeDescription = isConf
    ? `[Confidential Context Redacted per Rule R4] Coordinated ${evt.sourceType} schedule block inside OneStop (${evt.team}). Open OneStop with appropriate clearance to view details.`
    : evt.description;

  return {
    summary: safeSummary,
    description: safeDescription,
    status: evt.status === 'CANCELLED' ? 'cancelled' : 'confirmed',
    start: { dateTime: evt.startAt.toISOString() },
    end: { dateTime: evt.endAt.toISOString() },
  };
}

export async function pushWorkspaceEventToGoogle(eventId: string): Promise<{ synced: boolean }> {
  const evt = await prisma.workspaceCalendarEvent.findUnique({ where: { id: eventId } });
  if (!evt) return { synced: false };

  const token = await getValidAccessToken(evt.userId);
  if (!token) {
    await prisma.workspaceCalendarEvent.update({
      where: { id: evt.id },
      data: { syncState: 'PENDING_PUSH' },
    });
    return { synced: false };
  }

  const conn = await prisma.userCalendarConnection.findUnique({ where: { userId: evt.userId } });
  const calId = encodeURIComponent(conn?.calendarId || 'primary');
  const payload = buildR4SafeGooglePayload(evt);

  const method = evt.googleEventId ? 'PATCH' : 'POST';
  const url = evt.googleEventId
    ? `${GOOGLE_CAL_API}/calendars/${calId}/events/${encodeURIComponent(evt.googleEventId)}`
    : `${GOOGLE_CAL_API}/calendars/${calId}/events`;

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    return { synced: false };
  }

  const gEvt: any = await res.json();
  await prisma.workspaceCalendarEvent.update({
    where: { id: evt.id },
    data: {
      googleEventId: gEvt.id || evt.googleEventId,
      syncState: 'SYNCED',
    },
  });
  return { synced: true };
}

export async function deleteWorkspaceEventFromGoogle(userId: string, googleEventId: string) {
  const token = await getValidAccessToken(userId);
  if (!token || !googleEventId) return;
  const conn = await prisma.userCalendarConnection.findUnique({ where: { userId } });
  const calId = encodeURIComponent(conn?.calendarId || 'primary');
  await fetch(
    `${GOOGLE_CAL_API}/calendars/${calId}/events/${encodeURIComponent(googleEventId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  ).catch(() => {});
}

/**
 * Rule R5: When a reversal withdraws prior decision dispatches, mark any mirrored
 * WorkspaceCalendarEvent rows as CANCELLED and propagate cancellation to Google Calendar.
 */
export async function cancelCalendarEventsForDecision(decisionId: string) {
  const linked = await prisma.workspaceCalendarEvent.findMany({
    where: { sourceType: 'DISPATCH_TODO', sourceRefId: decisionId, status: { not: 'CANCELLED' } },
  });
  for (const evt of linked) {
    await prisma.workspaceCalendarEvent.update({
      where: { id: evt.id },
      data: { status: 'CANCELLED' },
    });
    if (evt.googleEventId) {
      await pushWorkspaceEventToGoogle(evt.id).catch(() => {});
    }
  }
}

/**
 * Bidirectional Sync Engine:
 * 1. Push any local PENDING_PUSH events out to Google Calendar (R4-safe).
 * 2. Pull changes from Google Calendar via incremental syncToken (creates, updates, cancellations)
 *    into WorkspaceCalendarEvent without altering PS02 training/test tables.
 */
export async function runTwoWayGoogleSync(userId: string, userName: string, userTeam: string) {
  const token = await getValidAccessToken(userId);
  const conn = await prisma.userCalendarConnection.findUnique({ where: { userId } });
  if (!token || !conn) {
    return {
      connected: false,
      pushedCount: 0,
      pulledCount: 0,
      message: 'Google OAuth account not connected; local Workspace Calendar stays synced.',
    };
  }

  let pushedCount = 0;
  const pendingOutbound = await prisma.workspaceCalendarEvent.findMany({
    where: { userId, syncState: 'PENDING_PUSH' },
  });
  for (const evt of pendingOutbound) {
    const r = await pushWorkspaceEventToGoogle(evt.id);
    if (r.synced) pushedCount += 1;
  }

  const calId = encodeURIComponent(conn.calendarId || 'primary');
  const buildListUrl = (syncToken?: string | null) => {
    const qs = new URLSearchParams({ singleEvents: 'true', maxResults: '100' });
    if (syncToken) {
      qs.set('syncToken', syncToken);
    } else {
      const min = new Date(Date.now() - 14 * 86400 * 1000).toISOString();
      const max = new Date(Date.now() + 90 * 86400 * 1000).toISOString();
      qs.set('timeMin', min);
      qs.set('timeMax', max);
    }
    return `${GOOGLE_CAL_API}/calendars/${calId}/events?${qs.toString()}`;
  };

  let gRes = await fetch(buildListUrl(conn.syncToken), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (gRes.status === 410) {
    // Expired syncToken -> clear and run clean windowed pull
    gRes = await fetch(buildListUrl(null), {
      headers: { Authorization: `Bearer ${token}` },
    });
  }
  if (!gRes.ok) {
    throw new Error(`Google Calendar pull failed (${gRes.status})`);
  }

  const data: any = await gRes.json();
  let pulledCount = 0;
  for (const item of data.items || []) {
    if (!item.id) continue;
    const isCancelled = item.status === 'cancelled';
    const existing = await prisma.workspaceCalendarEvent.findUnique({
      where: { googleEventId: item.id },
    });

    if (isCancelled) {
      if (existing) {
        await prisma.workspaceCalendarEvent.update({
          where: { id: existing.id },
          data: { status: 'CANCELLED', syncState: 'SYNCED' },
        });
        pulledCount += 1;
      }
      continue;
    }

    const rawStart = item.start?.dateTime || (item.start?.date ? `${item.start.date}T09:00:00Z` : null);
    const rawEnd = item.end?.dateTime || (item.end?.date ? `${item.end.date}T10:00:00Z` : null);
    if (!rawStart || !rawEnd) continue;

    if (existing) {
      // Respect R4: do not overwrite an internal Confidential title/description with redacted echo
      await prisma.workspaceCalendarEvent.update({
        where: { id: existing.id },
        data: {
          ...(existing.visibility !== 'Confidential'
            ? {
                title: item.summary || existing.title,
                description: item.description ?? existing.description,
              }
            : {}),
          startAt: new Date(rawStart),
          endAt: new Date(rawEnd),
          status: 'CONFIRMED',
          syncState: 'SYNCED',
        },
      });
    } else {
      await prisma.workspaceCalendarEvent.create({
        data: {
          userId,
          team: userTeam || 'General',
          title: item.summary || '(Untitled Google Event)',
          description: item.description || '',
          startAt: new Date(rawStart),
          endAt: new Date(rawEnd),
          allDay: Boolean(item.start?.date && !item.start?.dateTime),
          visibility: 'Internal',
          sourceType: 'GOOGLE_CALENDAR',
          status: 'CONFIRMED',
          googleEventId: item.id,
          syncState: 'SYNCED',
          createdByName: userName,
        },
      });
    }
    pulledCount += 1;
  }

  await prisma.userCalendarConnection.update({
    where: { userId },
    data: {
      ...(data.nextSyncToken ? { syncToken: data.nextSyncToken } : {}),
      lastSyncedAt: new Date(),
    },
  });

  return { connected: true, pushedCount, pulledCount };
}

function escapeIcs(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function toIcsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildIcsFeed(
  events: Array<{
    id: string;
    title: string;
    description: string;
    startAt: Date;
    endAt: Date;
    status: string;
    visibility: string;
    team: string;
  }>
): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//OneStop//Workspace Calendar//EN',
    'CALSCALE:GREGORIAN',
  ];
  for (const e of events) {
    const isConf = e.visibility === 'Confidential';
    const summary = isConf
      ? `[${e.team}] OneStop Coordinated Block (R4)`
      : e.status === 'CANCELLED'
        ? `[CANCELLED] ${e.title}`
        : e.title;
    const desc = isConf
      ? 'Confidential context redacted per Rule R4.'
      : e.description;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${e.id}@onestop.local`);
    lines.push(`DTSTAMP:${toIcsDate(new Date())}`);
    lines.push(`DTSTART:${toIcsDate(e.startAt)}`);
    lines.push(`DTEND:${toIcsDate(e.endAt)}`);
    lines.push(`SUMMARY:${escapeIcs(summary)}`);
    if (desc) lines.push(`DESCRIPTION:${escapeIcs(desc)}`);
    lines.push(`STATUS:${e.status === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED'}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
