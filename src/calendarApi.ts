import { BookingRecord, PropertyRecord } from './types';
import { WorkspaceAuthError } from './sheetsApi';
import { isBillable } from './utils';

export interface GoogleCalendarSummary {
  id: string;
  summary: string;
  primary?: boolean;
  accessRole?: string;
  backgroundColor?: string;
}

export interface GoogleCalendarEventItem {
  id: string;
  summary: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // exclusive YYYY-MM-DD
  otaBookingId?: string;
  htmlLink?: string;
}

async function calFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    throw new WorkspaceAuthError();
  }
  return res;
}

async function calErrorMessage(res: Response): Promise<string> {
  try {
    const data = await res.json();
    return data?.error?.message || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function listUserCalendars(token: string): Promise<GoogleCalendarSummary[]> {
  const res = await calFetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', token);
  if (!res.ok) throw new Error(await calErrorMessage(res));
  const data = await res.json();
  const items = Array.isArray(data.items) ? data.items : [];
  return items.map((c: Record<string, unknown>) => ({
    id: String(c.id || ''),
    summary: String(c.summaryOverride || c.summary || c.id || 'Calendar'),
    primary: Boolean(c.primary),
    accessRole: String(c.accessRole || ''),
    backgroundColor: String(c.backgroundColor || '#d4a24c'),
  }));
}

export async function createRoomCalendar(
  token: string,
  summary: string,
  description: string
): Promise<GoogleCalendarSummary> {
  const res = await calFetch('https://www.googleapis.com/calendar/v3/calendars', token, {
    method: 'POST',
    body: JSON.stringify({ summary, description, timeZone: 'Asia/Colombo' }),
  });
  if (!res.ok) throw new Error(await calErrorMessage(res));
  const c = await res.json();
  return {
    id: String(c.id || ''),
    summary: String(c.summary || summary),
    primary: false,
    accessRole: 'owner',
    backgroundColor: '#d4a24c',
  };
}

export async function listCalendarEvents(
  token: string,
  calendarId: string,
  timeMinIso: string,
  timeMaxIso: string
): Promise<GoogleCalendarEventItem[]> {
  const params = new URLSearchParams({
    timeMin: timeMinIso,
    timeMax: timeMaxIso,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
  });
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`;
  const res = await calFetch(url, token);
  if (!res.ok) throw new Error(await calErrorMessage(res));
  const data = await res.json();
  const items = Array.isArray(data.items) ? data.items : [];
  return items
    .filter((ev: Record<string, unknown>) => ev.status !== 'cancelled')
    .map((ev: Record<string, unknown>) => {
      const start = (ev.start || {}) as { date?: string; dateTime?: string };
      const end = (ev.end || {}) as { date?: string; dateTime?: string };
      const ext = (ev.extendedProperties || {}) as { private?: { otaBookingId?: string } };
      const startDate = start.date || String(start.dateTime || '').slice(0, 10);
      let endDate = end.date || String(end.dateTime || '').slice(0, 10);
      if (startDate && (!endDate || endDate <= startDate)) {
        const d = new Date(`${startDate}T00:00:00`);
        d.setDate(d.getDate() + 1);
        endDate = d.toISOString().slice(0, 10);
      }
      return {
        id: String(ev.id || ''),
        summary: String(ev.summary || '(Untitled Event)'),
        startDate,
        endDate,
        otaBookingId: ext.private?.otaBookingId,
        htmlLink: ev.htmlLink ? String(ev.htmlLink) : undefined,
      };
    })
    .filter((ev: GoogleCalendarEventItem) => Boolean(ev.startDate));
}

export async function syncBookingsToCalendar(
  token: string,
  calendarId: string,
  bookings: BookingRecord[],
  properties: PropertyRecord[]
): Promise<{ created: number; updated: number }> {
  const propMap = new Map(properties.map((p) => [p.id, p]));
  const active = bookings.filter((b) => isBillable(b.status) && b.checkIn && b.checkOut);

  // Inspect existing app-synced events on this calendar to avoid duplicates
  const existingMap = new Map<string, string>();
  const listRes = await calFetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?maxResults=500&singleEvents=true`,
    token
  );
  if (listRes.ok) {
    const data = await listRes.json();
    const items = Array.isArray(data.items) ? data.items : [];
    items.forEach((ev: Record<string, unknown>) => {
      const ext = (ev.extendedProperties || {}) as { private?: { otaBookingId?: string } };
      if (ext.private?.otaBookingId && ev.id) {
        existingMap.set(ext.private.otaBookingId, String(ev.id));
      }
    });
  }

  let created = 0;
  let updated = 0;

  for (const b of active) {
    const prop = propMap.get(b.propertyId);
    const body = {
      summary: `[${b.id}] ${b.guestName || 'Guest'} · ${prop ? prop.name : b.propertyId} · ${b.roomType}`,
      location: prop?.district || undefined,
      description: [
        `Booking ID: ${b.id}`,
        `OTA Source: ${b.ota}`,
        `Property: ${prop ? prop.name : b.propertyId} (${b.roomType})`,
        `Status: ${b.status} | Payout: ${b.payoutStatus}`,
        `Gross (LKR): ${b.grossLkr}`,
        b.notes ? `Notes: ${b.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      start: { date: b.checkIn },
      end: { date: b.checkOut },
      extendedProperties: {
        private: { otaBookingId: b.id },
      },
    };

    const existingEventId = existingMap.get(b.id);
    if (existingEventId) {
      const res = await calFetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(existingEventId)}`,
        token,
        { method: 'PUT', body: JSON.stringify(body) }
      );
      if (!res.ok) throw new Error(await calErrorMessage(res));
      updated += 1;
    } else {
      const res = await calFetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
        token,
        { method: 'POST', body: JSON.stringify(body) }
      );
      if (!res.ok) throw new Error(await calErrorMessage(res));
      created += 1;
    }
  }

  return { created, updated };
}
