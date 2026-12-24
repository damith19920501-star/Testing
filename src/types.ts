export type CurrencyCode = 'LKR' | 'USD' | 'EUR';
export type OtaSource = 'Booking.com' | 'Agoda' | 'Airbnb' | 'Expedia' | 'Direct';
export type PropertyStatus = 'Onboarding' | 'Live' | 'Paused';
export type BookingStatus = 'Confirmed' | 'Completed' | 'Cancelled' | 'No-Show';
export type PayoutStatus = 'Pending' | 'Invoiced' | 'Paid';
export type TabKey = 'overview' | 'properties' | 'bookings' | 'settlement' | 'sync';

export interface PropertyRecord {
  id: string;
  name: string;
  owner: string;
  whatsapp: string;
  district: string;
  rooms: string[];
  commissionPct: number;
  status: PropertyStatus;
  bookingUrl: string;
  agodaUrl: string;
  airbnbUrl: string;
  expediaUrl: string;
  notes: string;
}

export interface BookingRecord {
  id: string;
  propertyId: string;
  roomType: string;
  guestName: string;
  ota: OtaSource;
  checkIn: string;
  checkOut: string;
  grossLkr: number;
  otaFeePct: number;
  commissionPct: number;
  status: BookingStatus;
  payoutStatus: PayoutStatus;
  overrideReason: string;
  notes: string;
}

export interface IcalRecord {
  propertyId: string;
  roomType: string;
  googleCalId: string;
  bookingIcsUrl: string;
  agodaIcsUrl: string;
}

export interface AppSettings {
  currency: CurrencyCode;
  rates: { USD: number; EUR: number };
  agencyName: string;
  bankRef: string;
  spreadsheetId: string;
  spreadsheetName: string;
  spreadsheetUrl: string;
  lastSyncedAt: string;
  syncUrl: string;
  syncToken: string;
}

export interface SyncLogEntry {
  time: string;
  level: 'info' | 'ok' | 'warn' | 'error';
  message: string;
}

export interface AppState {
  properties: PropertyRecord[];
  bookings: BookingRecord[];
  icals: IcalRecord[];
  settings: AppSettings;
  syncLog: SyncLogEntry[];
}

export interface ConflictPair {
  a: BookingRecord;
  b: BookingRecord;
  overlapStart: string;
  overlapEnd: string;
}

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export const STORAGE_KEY = 'ota_control_hub_v2';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.acls',
  'https://www.googleapis.com/auth/calendar.acls.readonly',
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/calendar.calendarlist',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.calendars',
  'https://www.googleapis.com/auth/calendar.calendars.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.events.freebusy',
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.events.owned.readonly',
  'https://www.googleapis.com/auth/calendar.events.public.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.settings.readonly',
];

export const OTA_SOURCES: OtaSource[] = ['Booking.com', 'Agoda', 'Airbnb', 'Expedia', 'Direct'];

export const OTA_COLORS: Record<string, string> = {
  'Booking.com': '#4f8ef7',
  Agoda: '#e07a52',
  Airbnb: '#e55972',
  Expedia: '#e5b832',
  Direct: '#34a86e',
};

export const DEFAULT_OTA_FEES: Record<OtaSource, number> = {
  'Booking.com': 15,
  Agoda: 18,
  Airbnb: 14,
  Expedia: 18,
  Direct: 0,
};

export const ONBOARDING_CHECKLIST_ITEMS = [
  { id: 'br_bank', label: 'Owner NIC / BR & bank payout account details' },
  { id: 'photos', label: 'High-resolution photos (exterior, rooms, bathrooms, views)' },
  { id: 'inventory', label: 'Room types, max occupancy, bed setup & base LKR rates' },
  { id: 'policies', label: 'Check-in / check-out times, cancellation & house rules' },
  { id: 'extranet', label: 'Existing OTA listing URLs or extranet manager access' },
  { id: 'agreement', label: 'Signed zero-upfront commission agreement (pay per confirmed booking)' },
];

export const SHEET_SCHEMAS = {
  Properties: [
    'id',
    'name',
    'owner',
    'whatsapp',
    'district',
    'rooms',
    'commissionPct',
    'status',
    'bookingUrl',
    'agodaUrl',
    'airbnbUrl',
    'expediaUrl',
    'notes',
  ],
  Bookings: [
    'id',
    'propertyId',
    'roomType',
    'guestName',
    'ota',
    'checkIn',
    'checkOut',
    'nights',
    'grossLkr',
    'otaFeePct',
    'commissionPct',
    'status',
    'payoutStatus',
    'overrideReason',
    'notes',
  ],
  iCal_Links: [
    'key',
    'propertyId',
    'roomType',
    'googleCalId',
    'bookingIcsUrl',
    'agodaIcsUrl',
  ],
};

export const GAS_TEMPLATE = `/**
 * OTA Commission & Booking Control Hub — Google Apps Script Bridge (Optional)
 * Sheet Tabs (auto-created): Properties, Bookings, iCal_Links
 */
const SECRET_TOKEN = "CHANGE_ME_TO_A_STRONG_TOKEN";
const SCHEMAS = {
  Properties: ${JSON.stringify(SHEET_SCHEMAS.Properties)},
  Bookings: ${JSON.stringify(SHEET_SCHEMAS.Bookings)},
  iCal_Links: ${JSON.stringify(SHEET_SCHEMAS.iCal_Links)}
};

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.token !== SECRET_TOKEN) return jsonOut({ ok: false, error: "Unauthorized token" });
    if (p.action === "ping") return jsonOut({ ok: true, message: "Connected", timestamp: new Date().toISOString() });
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    return jsonOut({
      ok: true,
      properties: readSheet(ss, "Properties"),
      bookings: readSheet(ss, "Bookings"),
      icals: readSheet(ss, "iCal_Links"),
      timestamp: new Date().toISOString()
    });
  } catch (err) { return jsonOut({ ok: false, error: String(err) }); }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (body.token !== SECRET_TOKEN) return jsonOut({ ok: false, error: "Unauthorized token" });
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const counts = {};
    if (Array.isArray(body.properties)) counts.properties = writeSheet(ss, "Properties", body.properties);
    if (Array.isArray(body.bookings)) counts.bookings = writeSheet(ss, "Bookings", body.bookings);
    if (Array.isArray(body.icals)) counts.icals = writeSheet(ss, "iCal_Links", body.icals);
    return jsonOut({ ok: true, message: "Sync complete", counts: counts });
  } catch (err) { return jsonOut({ ok: false, error: String(err) }); }
}

function ensureSheet(ss, name) {
  let sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, SCHEMAS[name].length).setValues([SCHEMAS[name]]).setFontWeight("bold");
  return sh;
}
function readSheet(ss, name) {
  const sh = ensureSheet(ss, name), last = sh.getLastRow(), cols = SCHEMAS[name];
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, cols.length).getValues().filter(r => r[0] !== "").map(r => {
    const o = {}; cols.forEach((c, i) => o[c] = r[i]); return o;
  });
}
function writeSheet(ss, name, rows) {
  const sh = ensureSheet(ss, name), cols = SCHEMAS[name];
  sh.clearContents();
  const data = [cols].concat(rows.map(item => cols.map(c => Array.isArray(item[c]) ? item[c].join(", ") : (item[c] ?? ""))));
  sh.getRange(1, 1, data.length, cols.length).setValues(data);
  sh.getRange(1, 1, 1, cols.length).setFontWeight("bold");
  return rows.length;
}
function jsonOut(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}`;
