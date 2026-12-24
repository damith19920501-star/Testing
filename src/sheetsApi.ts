import {
  BookingRecord,
  BookingStatus,
  DriveSpreadsheetFile,
  IcalRecord,
  OtaSource,
  PayoutStatus,
  PropertyRecord,
  SHEET_SCHEMAS,
} from './types';
import { buildAllIcalRows, calcNights, icalKey, normalizePropertyRow } from './utils';

export class WorkspaceAuthError extends Error {
  constructor(message = 'Google session expired. Please sign in again.') {
    super(message);
    this.name = 'WorkspaceAuthError';
  }
}

async function googleFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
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

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = await res.json();
    return data?.error?.message || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function listDriveSpreadsheets(token: string): Promise<DriveSpreadsheetFile[]> {
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=30&fields=${fields}`;
  const res = await googleFetch(url, token);
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  const data = await res.json();
  return Array.isArray(data.files) ? data.files : [];
}

export async function getSpreadsheetMeta(
  token: string,
  spreadsheetId: string
): Promise<{ spreadsheetId: string; title: string; url: string; sheetTitles: string[] }> {
  const fields = encodeURIComponent('spreadsheetId,properties.title,spreadsheetUrl,sheets.properties(title,sheetId)');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=${fields}`;
  const res = await googleFetch(url, token);
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  const data = await res.json();
  const sheetTitles: string[] = Array.isArray(data.sheets)
    ? data.sheets.map((s: { properties?: { title?: string } }) => s.properties?.title || '').filter(Boolean)
    : [];
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Google Spreadsheet',
    url: data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    sheetTitles,
  };
}

export async function createHubSpreadsheet(
  token: string,
  title: string
): Promise<{ spreadsheetId: string; title: string; url: string }> {
  const body = {
    properties: { title },
    sheets: [
      { properties: { title: 'Properties', gridProperties: { frozenRowCount: 1 } } },
      { properties: { title: 'Bookings', gridProperties: { frozenRowCount: 1 } } },
      { properties: { title: 'iCal_Links', gridProperties: { frozenRowCount: 1 } } },
    ],
  };

  const res = await googleFetch('https://sheets.googleapis.com/v4/spreadsheets', token, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  const created = await res.json();
  const spreadsheetId: string = created.spreadsheetId;

  // Seed header rows right away
  const headerPayload = {
    valueInputOption: 'USER_ENTERED',
    data: [
      { range: 'Properties!A1', values: [SHEET_SCHEMAS.Properties] },
      { range: 'Bookings!A1', values: [SHEET_SCHEMAS.Bookings] },
      { range: 'iCal_Links!A1', values: [SHEET_SCHEMAS.iCal_Links] },
    ],
  };
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    token,
    { method: 'POST', body: JSON.stringify(headerPayload) }
  );

  return {
    spreadsheetId,
    title: created.properties?.title || title,
    url: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

async function ensureRequiredTabs(token: string, spreadsheetId: string): Promise<string[]> {
  const meta = await getSpreadsheetMeta(token, spreadsheetId);
  const required: Array<keyof typeof SHEET_SCHEMAS> = ['Properties', 'Bookings', 'iCal_Links'];
  const missing = required.filter((t) => !meta.sheetTitles.includes(t));

  if (missing.length > 0) {
    const requests = missing.map((title) => ({
      addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } },
    }));
    const res = await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      token,
      { method: 'POST', body: JSON.stringify({ requests }) }
    );
    if (!res.ok) throw new Error(await parseErrorMessage(res));
  }
  return [...meta.sheetTitles, ...missing];
}

function rowsToObjects(values: unknown[][]): Record<string, string>[] {
  if (!Array.isArray(values) || values.length < 2) return [];
  const headers = values[0].map((h) => String(h ?? '').trim());
  const out: Record<string, string>[] = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (!row || row.every((cell) => String(cell ?? '').trim() === '')) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = String(row[idx] ?? '').trim();
    });
    out.push(obj);
  }
  return out;
}

export async function pushAllToGoogleSheet(
  token: string,
  spreadsheetId: string,
  properties: PropertyRecord[],
  bookings: BookingRecord[],
  icals: IcalRecord[]
): Promise<{ properties: number; bookings: number; icals: number }> {
  await ensureRequiredTabs(token, spreadsheetId);

  // Clear existing ranges first so deleted rows don't linger
  const clearRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: ['Properties!A:Z', 'Bookings!A:Z', 'iCal_Links!A:Z'],
      }),
    }
  );
  if (!clearRes.ok) throw new Error(await parseErrorMessage(clearRes));

  const propRows = properties.map((p) =>
    SHEET_SCHEMAS.Properties.map((col) => {
      if (col === 'rooms') return (p.rooms || []).join(', ');
      return (p as unknown as Record<string, unknown>)[col] ?? '';
    })
  );

  const bkRows = bookings.map((b) =>
    SHEET_SCHEMAS.Bookings.map((col) => {
      if (col === 'nights') return calcNights(b.checkIn, b.checkOut);
      return (b as unknown as Record<string, unknown>)[col] ?? '';
    })
  );

  const allIcals = buildAllIcalRows(properties, icals);
  const icalRows = allIcals.map((ic) =>
    SHEET_SCHEMAS.iCal_Links.map((col) => {
      if (col === 'key') return icalKey(ic.propertyId, ic.roomType);
      return (ic as unknown as Record<string, unknown>)[col] ?? '';
    })
  );

  const writeRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: 'Properties!A1', values: [SHEET_SCHEMAS.Properties, ...propRows] },
          { range: 'Bookings!A1', values: [SHEET_SCHEMAS.Bookings, ...bkRows] },
          { range: 'iCal_Links!A1', values: [SHEET_SCHEMAS.iCal_Links, ...icalRows] },
        ],
      }),
    }
  );
  if (!writeRes.ok) throw new Error(await parseErrorMessage(writeRes));

  return { properties: properties.length, bookings: bookings.length, icals: allIcals.length };
}

export async function pullAllFromGoogleSheet(
  token: string,
  spreadsheetId: string
): Promise<{
  title: string;
  url: string;
  properties: PropertyRecord[];
  bookings: BookingRecord[];
  icals: IcalRecord[];
  tabsRead: string[];
}> {
  const meta = await getSpreadsheetMeta(token, spreadsheetId);
  const targetTabs = ['Properties', 'Bookings', 'iCal_Links'].filter((t) => meta.sheetTitles.includes(t));

  if (targetTabs.length === 0) {
    return {
      title: meta.title,
      url: meta.url,
      properties: [],
      bookings: [],
      icals: [],
      tabsRead: [],
    };
  }

  const rangeParams = targetTabs.map((t) => `ranges=${encodeURIComponent(`'${t}'!A:Z`)}`).join('&');
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${rangeParams}`,
    token
  );
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  const data = await res.json();
  const valueRanges: Array<{ range?: string; values?: unknown[][] }> = data.valueRanges || [];

  const getTabObjects = (tabName: string): Record<string, string>[] => {
    const found = valueRanges.find((vr) => (vr.range || '').replace(/'/g, '').startsWith(`${tabName}!`));
    return rowsToObjects(found?.values || []);
  };

  const validOta = new Set<OtaSource>(['Booking.com', 'Agoda', 'Airbnb', 'Expedia', 'Direct']);
  const validStatus = new Set<BookingStatus>(['Confirmed', 'Completed', 'Cancelled', 'No-Show']);
  const validPayout = new Set<PayoutStatus>(['Pending', 'Invoiced', 'Paid']);

  const properties = getTabObjects('Properties')
    .map((o) => normalizePropertyRow(o))
    .filter((x): x is PropertyRecord => x !== null);

  const bookings: BookingRecord[] = getTabObjects('Bookings')
    .filter((o) => o.id && o.propertyId && o.checkIn && o.checkOut)
    .map((o) => ({
      id: o.id,
      propertyId: o.propertyId,
      roomType: o.roomType || 'Standard Room',
      guestName: o.guestName || '',
      ota: validOta.has(o.ota as OtaSource) ? (o.ota as OtaSource) : 'Booking.com',
      checkIn: o.checkIn.slice(0, 10),
      checkOut: o.checkOut.slice(0, 10),
      grossLkr: Number(o.grossLkr) || 0,
      otaFeePct: Number(o.otaFeePct) || 0,
      commissionPct: Number(o.commissionPct) || 15,
      status: validStatus.has(o.status as BookingStatus) ? (o.status as BookingStatus) : 'Confirmed',
      payoutStatus: validPayout.has(o.payoutStatus as PayoutStatus) ? (o.payoutStatus as PayoutStatus) : 'Pending',
      overrideReason: o.overrideReason || '',
      notes: o.notes || '',
    }));

  const icals: IcalRecord[] = getTabObjects('iCal_Links')
    .filter((o) => o.propertyId && o.roomType)
    .map((o) => ({
      propertyId: o.propertyId,
      roomType: o.roomType,
      googleCalId: o.googleCalId || '',
      bookingIcsUrl: o.bookingIcsUrl || '',
      agodaIcsUrl: o.agodaIcsUrl || '',
    }));

  return { title: meta.title, url: meta.url, properties, bookings, icals, tabsRead: targetTabs };
}
