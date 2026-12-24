import {
  AppState,
  BookingRecord,
  BookingStatus,
  ConflictPair,
  CurrencyCode,
  IcalRecord,
  ONBOARDING_CHECKLIST_ITEMS,
  OtaSource,
  PayoutStatus,
  PropertyRecord,
  PropertyStatus,
  STORAGE_KEY,
} from './types';

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function currentMonthStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

export function dateInMonth(ym: string, day: number): string {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const clamped = Math.max(1, Math.min(last, day));
  return `${y}-${pad2(m)}-${pad2(clamped)}`;
}

export function addDaysIso(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return toIsoDate(d);
}

export function calcNights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0;
  const a = new Date(`${checkIn}T00:00:00`);
  const b = new Date(`${checkOut}T00:00:00`);
  const diff = Math.round((b.getTime() - a.getTime()) / 86400000);
  return diff > 0 ? diff : 0;
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

export function formatMonthLabel(year: number, monthIdx: number): string {
  return new Date(year, monthIdx, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function cleanWaPhone(phone: string): string {
  return String(phone || '').replace(/[^\d]/g, '');
}

export function safeUrl(url: string | undefined): string {
  if (!url) return '';
  const trimmed = String(url).trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

export function icalKey(propertyId: string, roomType: string): string {
  return `${propertyId}::${roomType}`;
}

export function isBillable(status: string): boolean {
  return status === 'Confirmed' || status === 'Completed';
}

export function formatMoney(
  lkrAmount: number,
  currency: CurrencyCode,
  rates: { USD: number; EUR: number }
): string {
  let val = Number(lkrAmount) || 0;
  if (currency === 'USD') val = val / (Number(rates.USD) || 298);
  if (currency === 'EUR') val = val / (Number(rates.EUR) || 322);
  const abs = Math.abs(val);
  const decimals = currency === 'LKR' ? 0 : 2;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${val < 0 ? '-' : ''}${currency} ${formatted}`;
}

export function getBookingFinancials(b: Pick<BookingRecord, 'checkIn' | 'checkOut' | 'grossLkr' | 'otaFeePct' | 'commissionPct' | 'status'>) {
  const gross = Number(b.grossLkr) || 0;
  const otaFeePct = Number(b.otaFeePct) || 0;
  const commPct = Number(b.commissionPct) || 0;
  const otaFeeAmt = Math.round(gross * (otaFeePct / 100));
  const rawCommAmt = Math.round(gross * (commPct / 100));
  const earnedComm = isBillable(b.status) ? rawCommAmt : 0;
  const netOwner = isBillable(b.status) ? gross - otaFeeAmt - earnedComm : 0;
  const nights = calcNights(b.checkIn, b.checkOut);
  return { gross, otaFeePct, commPct, otaFeeAmt, rawCommAmt, earnedComm, netOwner, nights };
}

export function detectAllConflicts(bookings: BookingRecord[]): {
  pairs: ConflictPair[];
  conflictingIds: Set<string>;
} {
  const active = bookings.filter((b) => isBillable(b.status) && b.checkIn && b.checkOut);
  const pairs: ConflictPair[] = [];
  const conflictingIds = new Set<string>();

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (
        a.propertyId === b.propertyId &&
        a.roomType.trim().toLowerCase() === b.roomType.trim().toLowerCase() &&
        a.checkIn < b.checkOut &&
        b.checkIn < a.checkOut
      ) {
        pairs.push({
          a,
          b,
          overlapStart: a.checkIn > b.checkIn ? a.checkIn : b.checkIn,
          overlapEnd: a.checkOut < b.checkOut ? a.checkOut : b.checkOut,
        });
        conflictingIds.add(a.id);
        conflictingIds.add(b.id);
      }
    }
  }
  return { pairs, conflictingIds };
}

export function detectConflictsForCandidate(
  bookings: BookingRecord[],
  candidate: Pick<BookingRecord, 'propertyId' | 'roomType' | 'checkIn' | 'checkOut' | 'status'>,
  ignoreId: string
): BookingRecord[] {
  if (!isBillable(candidate.status) || !candidate.checkIn || !candidate.checkOut) return [];
  return bookings.filter((existing) => {
    if (existing.id === ignoreId) return false;
    if (!isBillable(existing.status)) return false;
    if (existing.propertyId !== candidate.propertyId) return false;
    if (existing.roomType.trim().toLowerCase() !== candidate.roomType.trim().toLowerCase()) return false;
    return candidate.checkIn < existing.checkOut && existing.checkIn < candidate.checkOut;
  });
}

export function buildEmptyState(): AppState {
  return {
    properties: [],
    bookings: [],
    icals: [],
    settings: {
      currency: 'LKR',
      rates: { USD: 298, EUR: 322 },
      agencyName: 'LankaStay OTA Partners',
      bankRef: '',
      spreadsheetId: '',
      spreadsheetName: '',
      spreadsheetUrl: '',
      lastSyncedAt: '',
      syncUrl: '',
      syncToken: '',
    },
    syncLog: [],
  };
}

export function buildSampleData(): {
  properties: PropertyRecord[];
  bookings: BookingRecord[];
  icals: IcalRecord[];
} {
  const now = new Date();
  const ym = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevYm = `${prevDate.getFullYear()}-${pad2(prevDate.getMonth() + 1)}`;

  const properties: PropertyRecord[] = [
    {
      id: 'PROP-BT01',
      name: 'Ruhunu Sanctuary Villa',
      owner: 'Kasun Perera',
      whatsapp: '+94771234567',
      district: 'Buttala, Monaragala',
      rooms: ['Deluxe Cabana', 'Family Villa'],
      commissionPct: 15,
      status: 'Live',
      bookingUrl: 'https://www.booking.com/hotel/lk/ruhunu-sanctuary-villa.html',
      agodaUrl: 'https://www.agoda.com/ruhunu-sanctuary-villa/hotel/buttala-lk.html',
      airbnbUrl: '',
      expediaUrl: '',
      notes: 'Near Yala northern corridor. Owner settles on the 3rd of each month.',
    },
    {
      id: 'PROP-KN02',
      name: 'Peradeniya Mist Boutique',
      owner: 'Nimali Jayawardena',
      whatsapp: '+94712345678',
      district: 'Kandy, Central',
      rooms: ['Hillview King', 'Garden Suite'],
      commissionPct: 12,
      status: 'Live',
      bookingUrl: 'https://www.booking.com/hotel/lk/peradeniya-mist-boutique.html',
      agodaUrl: 'https://www.agoda.com/peradeniya-mist-boutique/hotel/kandy-lk.html',
      airbnbUrl: 'https://www.airbnb.com/rooms/49201822',
      expediaUrl: '',
      notes: 'Breakfast included in base rate. 2pm check-in, 11am check-out.',
    },
    {
      id: 'PROP-EL03',
      name: 'Nine Arch Ridge Bungalow',
      owner: 'Chaminda Bandara',
      whatsapp: '+94769876543',
      district: 'Ella, Badulla',
      rooms: ['Valley Loft', 'Tea Estate Suite'],
      commissionPct: 15,
      status: 'Live',
      bookingUrl: 'https://www.booking.com/hotel/lk/nine-arch-ridge.html',
      agodaUrl: '',
      airbnbUrl: 'https://www.airbnb.com/rooms/58492011',
      expediaUrl: 'https://www.expedia.com/Ella-Hotels-Nine-Arch-Ridge.h882190.Hotel',
      notes: 'High European winter demand. Coordinate late train arrivals.',
    },
    {
      id: 'PROP-BT04',
      name: 'Kumbuk River Eco Retreat',
      owner: 'Ruwan Wickramasinghe',
      whatsapp: '+94775551234',
      district: 'Buttala, Monaragala',
      rooms: ['River Tent', 'Treehouse Chalet'],
      commissionPct: 14,
      status: 'Onboarding',
      bookingUrl: '',
      agodaUrl: '',
      airbnbUrl: '',
      expediaUrl: '',
      notes: 'Awaiting final bedroom photos and bank confirmation.',
    },
    {
      id: 'PROP-EL05',
      name: 'Ella Cloud Terraces',
      owner: 'Dilani Fernando',
      whatsapp: '+94703339876',
      district: 'Ella, Badulla',
      rooms: ['Panorama Room'],
      commissionPct: 15,
      status: 'Paused',
      bookingUrl: 'https://www.booking.com/hotel/lk/ella-cloud-terraces.html',
      agodaUrl: '',
      airbnbUrl: '',
      expediaUrl: '',
      notes: 'Temporarily closed for roof renovation.',
    },
  ];

  const bookings: BookingRecord[] = [
    {
      id: 'BK-1001', propertyId: 'PROP-BT01', roomType: 'Family Villa', guestName: 'Lukas & Anna Weber',
      ota: 'Booking.com', checkIn: dateInMonth(ym, 2), checkOut: dateInMonth(ym, 5),
      grossLkr: 144000, otaFeePct: 15, commissionPct: 15, status: 'Completed', payoutStatus: 'Paid',
      overrideReason: '', notes: 'Early safari packed breakfast',
    },
    {
      id: 'BK-1002', propertyId: 'PROP-BT01', roomType: 'Deluxe Cabana', guestName: 'Claire Moreau',
      ota: 'Booking.com', checkIn: dateInMonth(ym, 8), checkOut: dateInMonth(ym, 12),
      grossLkr: 112000, otaFeePct: 15, commissionPct: 15, status: 'Confirmed', payoutStatus: 'Pending',
      overrideReason: '', notes: 'Airport transfer requested',
    },
    {
      id: 'BK-1003', propertyId: 'PROP-KN02', roomType: 'Hillview King', guestName: 'David & Sarah Chen',
      ota: 'Agoda', checkIn: dateInMonth(ym, 4), checkOut: dateInMonth(ym, 7),
      grossLkr: 96000, otaFeePct: 18, commissionPct: 12, status: 'Completed', payoutStatus: 'Invoiced',
      overrideReason: '', notes: '',
    },
    {
      id: 'BK-1004', propertyId: 'PROP-BT01', roomType: 'Deluxe Cabana', guestName: 'Rajesh Patel',
      ota: 'Agoda', checkIn: dateInMonth(ym, 10), checkOut: dateInMonth(ym, 13),
      grossLkr: 84000, otaFeePct: 18, commissionPct: 15, status: 'Confirmed', payoutStatus: 'Pending',
      overrideReason: '', notes: 'Needs iCal block verification',
    },
    {
      id: 'BK-1005', propertyId: 'PROP-EL03', roomType: 'Tea Estate Suite', guestName: 'Hannah Lindqvist',
      ota: 'Airbnb', checkIn: dateInMonth(ym, 6), checkOut: dateInMonth(ym, 10),
      grossLkr: 168000, otaFeePct: 14, commissionPct: 15, status: 'Completed', payoutStatus: 'Paid',
      overrideReason: '', notes: '5-star review received',
    },
    {
      id: 'BK-1006', propertyId: 'PROP-EL03', roomType: 'Valley Loft', guestName: 'Marco Rossi',
      ota: 'Airbnb', checkIn: dateInMonth(ym, 14), checkOut: dateInMonth(ym, 18),
      grossLkr: 152000, otaFeePct: 14, commissionPct: 15, status: 'Confirmed', payoutStatus: 'Pending',
      overrideReason: '', notes: '',
    },
    {
      id: 'BK-1007', propertyId: 'PROP-EL03', roomType: 'Valley Loft', guestName: 'Olivia Bennett',
      ota: 'Expedia', checkIn: dateInMonth(ym, 16), checkOut: dateInMonth(ym, 19),
      grossLkr: 126000, otaFeePct: 18, commissionPct: 15, status: 'Confirmed', payoutStatus: 'Pending',
      overrideReason: '', notes: 'Check upgrade to Tea Estate Suite',
    },
    {
      id: 'BK-1008', propertyId: 'PROP-KN02', roomType: 'Garden Suite', guestName: 'Kenji Takahashi',
      ota: 'Booking.com', checkIn: dateInMonth(ym, 11), checkOut: dateInMonth(ym, 14),
      grossLkr: 108000, otaFeePct: 15, commissionPct: 12, status: 'Cancelled', payoutStatus: 'Pending',
      overrideReason: '', notes: 'Cancelled outside penalty window',
    },
    {
      id: 'BK-1009', propertyId: 'PROP-KN02', roomType: 'Hillview King', guestName: 'Elena Kowalski',
      ota: 'Airbnb', checkIn: dateInMonth(ym, 19), checkOut: dateInMonth(ym, 22),
      grossLkr: 102000, otaFeePct: 14, commissionPct: 12, status: 'Confirmed', payoutStatus: 'Pending',
      overrideReason: '', notes: 'Arriving via Kandy train',
    },
    {
      id: 'BK-1010', propertyId: 'PROP-BT01', roomType: 'Family Villa', guestName: 'Wickrama Family',
      ota: 'Direct', checkIn: dateInMonth(ym, 22), checkOut: dateInMonth(ym, 25),
      grossLkr: 135000, otaFeePct: 0, commissionPct: 15, status: 'Confirmed', payoutStatus: 'Invoiced',
      overrideReason: '', notes: 'Agency referral',
    },
    {
      id: 'BK-1011', propertyId: 'PROP-KN02', roomType: 'Garden Suite', guestName: 'Tomasz Nowak',
      ota: 'Expedia', checkIn: dateInMonth(ym, 20), checkOut: dateInMonth(ym, 23),
      grossLkr: 99000, otaFeePct: 18, commissionPct: 12, status: 'No-Show', payoutStatus: 'Pending',
      overrideReason: '', notes: 'Guest missed Colombo flight',
    },
    {
      id: 'BK-1012', propertyId: 'PROP-EL03', roomType: 'Tea Estate Suite', guestName: 'Sophie Laurent',
      ota: 'Booking.com', checkIn: dateInMonth(ym, 24), checkOut: dateInMonth(ym, 27),
      grossLkr: 138000, otaFeePct: 15, commissionPct: 15, status: 'Confirmed', payoutStatus: 'Pending',
      overrideReason: '', notes: '',
    },
    {
      id: 'BK-1013', propertyId: 'PROP-BT01', roomType: 'Deluxe Cabana', guestName: 'James Holloway',
      ota: 'Booking.com', checkIn: dateInMonth(prevYm, 18), checkOut: dateInMonth(prevYm, 21),
      grossLkr: 84000, otaFeePct: 15, commissionPct: 15, status: 'Completed', payoutStatus: 'Paid',
      overrideReason: '', notes: 'Settled prior month',
    },
  ];

  const icals: IcalRecord[] = [
    {
      propertyId: 'PROP-BT01',
      roomType: 'Deluxe Cabana',
      googleCalId: 'bt01.deluxecabana@group.calendar.google.com',
      bookingIcsUrl: 'https://admin.booking.com/hotel/hoteladmin/ical.html?t=bt01-deluxe',
      agodaIcsUrl: 'https://ycs.agoda.com/mldc/en-us/app/ical/bt01-deluxe.ics',
    },
    {
      propertyId: 'PROP-BT01',
      roomType: 'Family Villa',
      googleCalId: 'bt01.familyvilla@group.calendar.google.com',
      bookingIcsUrl: 'https://admin.booking.com/hotel/hoteladmin/ical.html?t=bt01-family',
      agodaIcsUrl: 'https://ycs.agoda.com/mldc/en-us/app/ical/bt01-family.ics',
    },
    {
      propertyId: 'PROP-KN02',
      roomType: 'Hillview King',
      googleCalId: 'kn02.hillview@group.calendar.google.com',
      bookingIcsUrl: 'https://admin.booking.com/hotel/hoteladmin/ical.html?t=kn02-hillview',
      agodaIcsUrl: 'https://ycs.agoda.com/mldc/en-us/app/ical/kn02-hillview.ics',
    },
    {
      propertyId: 'PROP-EL03',
      roomType: 'Valley Loft',
      googleCalId: 'el03.valleyloft@group.calendar.google.com',
      bookingIcsUrl: 'https://admin.booking.com/hotel/hoteladmin/ical.html?t=el03-valley',
      agodaIcsUrl: '',
    },
  ];

  return { properties, bookings, icals };
}

export function loadPersistedState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('ota_control_hub_v1');
    if (!raw) return buildEmptyState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const base = buildEmptyState();
    return {
      properties: Array.isArray(parsed.properties) ? parsed.properties : [],
      bookings: Array.isArray(parsed.bookings) ? parsed.bookings : [],
      icals: Array.isArray(parsed.icals) ? parsed.icals : [],
      settings: { ...base.settings, ...(parsed.settings || {}) },
      syncLog: Array.isArray(parsed.syncLog) ? parsed.syncLog : [],
    };
  } catch {
    return buildEmptyState();
  }
}

export function savePersistedState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors silently
  }
}

export function buildAllIcalRows(properties: PropertyRecord[], icals: IcalRecord[]): IcalRecord[] {
  const map = new Map<string, IcalRecord>();
  properties.forEach((p) => {
    (p.rooms || []).forEach((room) => {
      map.set(icalKey(p.id, room), {
        propertyId: p.id,
        roomType: room,
        googleCalId: '',
        bookingIcsUrl: '',
        agodaIcsUrl: '',
      });
    });
  });
  icals.forEach((ic) => {
    map.set(icalKey(ic.propertyId, ic.roomType), { ...ic });
  });
  return Array.from(map.values()).sort((a, b) =>
    `${a.propertyId}${a.roomType}`.localeCompare(`${b.propertyId}${b.roomType}`)
  );
}

export function buildWhatsAppInvoiceText(params: {
  agencyName: string;
  bankRef: string;
  invCode: string;
  monthLabel: string;
  prop: PropertyRecord | null;
  includeConfirmed: boolean;
  rows: BookingRecord[];
  nights: number;
  gross: number;
  otaFees: number;
  commission: number;
  netOwner: number;
  currency: CurrencyCode;
  rates: { USD: number; EUR: number };
}): string {
  const m = (n: number) => formatMoney(n, params.currency, params.rates);
  const lines = [
    `*${params.agencyName}*`,
    `Monthly OTA Commission Statement`,
    `Ref: ${params.invCode} | Period: ${params.monthLabel}`,
    `Property: ${params.prop ? `${params.prop.name} (${params.prop.district})` : 'All Portfolio Properties'}`,
    '',
    params.prop ? `Hello ${params.prop.owner},` : 'Hello Team,',
    `Here is your billable OTA booking summary (${params.includeConfirmed ? 'Completed & Confirmed' : 'Completed only'}):`,
    '',
  ];
  if (params.rows.length === 0) {
    lines.push('No billable bookings recorded for this period.');
  } else {
    params.rows.forEach((b) => {
      const f = getBookingFinancials(b);
      lines.push(
        `- ${b.id} | ${formatShortDate(b.checkIn)}-${formatShortDate(b.checkOut)} | ${b.roomType} (${b.ota}) | Gross ${m(f.gross)} | Comm ${m(f.earnedComm)} [${b.payoutStatus}]`
      );
    });
  }
  lines.push(
    '',
    `Billable Stays: ${params.rows.length} (${params.nights} nights)`,
    `Gross Booking Value: ${m(params.gross)}`,
    `OTA Fees Deducted: ${m(params.otaFees)}`,
    `*Agency Commission Owed: ${m(params.commission)}*`,
    `Estimated Net to Owner: ${m(params.netOwner)}`,
    '',
    `Payment Ref: ${params.bankRef || 'Bank details provided on confirmation'}`,
    'Zero upfront fees — commission applies only to active bookings.'
  );
  return lines.join('\n');
}

export function buildOnboardingMessage(params: {
  agencyName: string;
  hotel: string;
  owner: string;
  district: string;
  commPct: string;
  checked: Record<string, boolean>;
}): string {
  const done = ONBOARDING_CHECKLIST_ITEMS.filter((i) => params.checked[i.id]).length;
  const lines = [
    `Hello ${params.owner || 'there'},`,
    `Welcome to *${params.agencyName}*! We are excited to list *${params.hotel || 'your property'}*${params.district ? ` (${params.district})` : ''} on Booking.com, Agoda, Airbnb & Expedia.`,
    '',
    `Key terms: *Zero upfront setup cost* — our ${params.commPct || '15'}% commission applies only on confirmed/completed bookings.`,
    '',
    `Onboarding Checklist (${done}/${ONBOARDING_CHECKLIST_ITEMS.length} ready):`,
    ...ONBOARDING_CHECKLIST_ITEMS.map((item) => `${params.checked[item.id] ? '[x]' : '[ ]'} ${item.label}`),
    '',
    'Please reply here with the remaining items so we can push your listings live.',
  ];
  return lines.join('\n');
}

export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseBookingsCsv(text: string): BookingRecord[] {
  const lines = text.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const validOta = new Set<OtaSource>(['Booking.com', 'Agoda', 'Airbnb', 'Expedia', 'Direct']);
  const validStatus = new Set<BookingStatus>(['Confirmed', 'Completed', 'Cancelled', 'No-Show']);
  const validPayout = new Set<PayoutStatus>(['Pending', 'Invoiced', 'Paid']);

  const records: BookingRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (cols[idx] || '').trim();
    });
    if (!obj.id || !obj.propertyId || !obj.checkIn || !obj.checkOut) continue;
    const ota = validOta.has(obj.ota as OtaSource) ? (obj.ota as OtaSource) : 'Booking.com';
    const status = validStatus.has(obj.status as BookingStatus) ? (obj.status as BookingStatus) : 'Confirmed';
    const payoutStatus = validPayout.has(obj.payoutStatus as PayoutStatus) ? (obj.payoutStatus as PayoutStatus) : 'Pending';
    records.push({
      id: obj.id,
      propertyId: obj.propertyId,
      roomType: obj.roomType || 'Standard Room',
      guestName: obj.guestName || '',
      ota,
      checkIn: obj.checkIn.slice(0, 10),
      checkOut: obj.checkOut.slice(0, 10),
      grossLkr: Number(obj.grossLkr) || 0,
      otaFeePct: Number(obj.otaFeePct) || 0,
      commissionPct: Number(obj.commissionPct) || 15,
      status,
      payoutStatus,
      overrideReason: obj.overrideReason || '',
      notes: obj.notes || '',
    });
  }
  return records;
}

export function normalizePropertyRow(p: Record<string, unknown>): PropertyRecord | null {
  const id = String(p.id || '').trim();
  if (!id) return null;
  const statusVal = String(p.status || 'Onboarding');
  const status: PropertyStatus =
    statusVal === 'Live' || statusVal === 'Paused' || statusVal === 'Onboarding' ? statusVal : 'Onboarding';
  const rawRooms = p.rooms;
  const rooms = Array.isArray(rawRooms)
    ? rawRooms.map((r) => String(r).trim()).filter(Boolean)
    : String(rawRooms || '')
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean);
  return {
    id,
    name: String(p.name || '').trim(),
    owner: String(p.owner || '').trim(),
    whatsapp: String(p.whatsapp || '').trim(),
    district: String(p.district || '').trim(),
    rooms,
    commissionPct: Number(p.commissionPct) || 15,
    status,
    bookingUrl: String(p.bookingUrl || '').trim(),
    agodaUrl: String(p.agodaUrl || '').trim(),
    airbnbUrl: String(p.airbnbUrl || '').trim(),
    expediaUrl: String(p.expediaUrl || '').trim(),
    notes: String(p.notes || '').trim(),
  };
}

export function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
