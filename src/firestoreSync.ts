import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './auth';
import {
  AppSettings,
  AppState,
  BookingRecord,
  BookingStatus,
  CurrencyCode,
  IcalRecord,
  OtaSource,
  PayoutStatus,
  PropertyRecord,
  PropertyStatus,
} from './types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

const VALID_CURRENCIES: CurrencyCode[] = ['LKR', 'USD', 'EUR'];
const VALID_PROP_STATUSES: PropertyStatus[] = ['Onboarding', 'Live', 'Paused'];
const VALID_OTA_SOURCES: OtaSource[] = ['Booking.com', 'Agoda', 'Airbnb', 'Expedia', 'Direct'];
const VALID_BOOKING_STATUSES: BookingStatus[] = ['Confirmed', 'Completed', 'Cancelled', 'No-Show'];
const VALID_PAYOUT_STATUSES: PayoutStatus[] = ['Pending', 'Invoiced', 'Paid'];

function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function toSafeFirestoreId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

export function toSafeIcalId(propertyId: string, roomType: string): string {
  return toSafeFirestoreId(`${propertyId}__${roomType}`, 'ical');
}

function buildWorkspacePayload(user: User, settings: AppSettings, includeCreatedAt: boolean) {
  const base = {
    ownerId: user.uid,
    email: clampStr(user.email || '', 200),
    currency: (VALID_CURRENCIES.includes(settings.currency) ? settings.currency : 'LKR') as CurrencyCode,
    usdRate: clampNum(settings.rates?.USD, 1, 100000, 298),
    eurRate: clampNum(settings.rates?.EUR, 1, 100000, 322),
    agencyName: clampStr(settings.agencyName, 120),
    bankRef: clampStr(settings.bankRef, 240),
    spreadsheetId: clampStr(settings.spreadsheetId, 160),
    spreadsheetName: clampStr(settings.spreadsheetName, 200),
    spreadsheetUrl: clampStr(settings.spreadsheetUrl, 500),
    lastSyncedAt: clampStr(settings.lastSyncedAt, 64),
    syncUrl: clampStr(settings.syncUrl, 500),
    syncToken: clampStr(settings.syncToken, 200),
    updatedAt: serverTimestamp(),
  };
  return includeCreatedAt ? { ...base, createdAt: serverTimestamp() } : base;
}

function buildPropertyPayload(uid: string, p: PropertyRecord, includeCreatedAt: boolean) {
  const id = toSafeFirestoreId(p.id, 'prop');
  const rooms = (Array.isArray(p.rooms) ? p.rooms : [])
    .map((r) => clampStr(r, 120))
    .filter(Boolean)
    .slice(0, 50);
  const base = {
    id,
    ownerId: uid,
    name: clampStr(p.name || id, 160) || 'Unnamed Property',
    owner: clampStr(p.owner, 120),
    whatsapp: clampStr(p.whatsapp, 40),
    district: clampStr(p.district, 100),
    rooms,
    commissionPct: clampNum(p.commissionPct, 0, 100, 10),
    status: (VALID_PROP_STATUSES.includes(p.status) ? p.status : 'Onboarding') as PropertyStatus,
    bookingUrl: clampStr(p.bookingUrl, 500),
    agodaUrl: clampStr(p.agodaUrl, 500),
    airbnbUrl: clampStr(p.airbnbUrl, 500),
    expediaUrl: clampStr(p.expediaUrl, 500),
    notes: clampStr(p.notes, 1000),
    updatedAt: serverTimestamp(),
  };
  return { id, data: includeCreatedAt ? { ...base, createdAt: serverTimestamp() } : base };
}

function isIsoDate(val: string): boolean {
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(val);
}

function buildBookingPayload(uid: string, b: BookingRecord, includeCreatedAt: boolean) {
  const id = toSafeFirestoreId(b.id, 'bk');
  const propertyId = toSafeFirestoreId(b.propertyId, 'prop');
  const checkIn = isIsoDate(b.checkIn) ? b.checkIn : new Date().toISOString().slice(0, 10);
  let checkOut = isIsoDate(b.checkOut) ? b.checkOut : checkIn;
  if (checkOut <= checkIn) {
    const d = new Date(`${checkIn}T00:00:00`);
    d.setDate(d.getDate() + 1);
    checkOut = d.toISOString().slice(0, 10);
  }
  const base = {
    id,
    ownerId: uid,
    propertyId,
    roomType: clampStr(b.roomType || 'Standard Room', 120) || 'Standard Room',
    guestName: clampStr(b.guestName, 160),
    ota: (VALID_OTA_SOURCES.includes(b.ota) ? b.ota : 'Direct') as OtaSource,
    checkIn,
    checkOut,
    grossLkr: clampNum(b.grossLkr, 0, 1000000000, 0),
    otaFeePct: clampNum(b.otaFeePct, 0, 100, 0),
    commissionPct: clampNum(b.commissionPct, 0, 100, 10),
    status: (VALID_BOOKING_STATUSES.includes(b.status) ? b.status : 'Confirmed') as BookingStatus,
    payoutStatus: (VALID_PAYOUT_STATUSES.includes(b.payoutStatus) ? b.payoutStatus : 'Pending') as PayoutStatus,
    overrideReason: clampStr(b.overrideReason, 500),
    notes: clampStr(b.notes, 1000),
    updatedAt: serverTimestamp(),
  };
  return { id, data: includeCreatedAt ? { ...base, createdAt: serverTimestamp() } : base };
}

function buildIcalPayload(uid: string, ic: IcalRecord, includeCreatedAt: boolean) {
  const propertyId = toSafeFirestoreId(ic.propertyId, 'prop');
  const id = toSafeIcalId(propertyId, ic.roomType);
  const base = {
    id,
    ownerId: uid,
    propertyId,
    roomType: clampStr(ic.roomType || 'Standard Room', 120) || 'Standard Room',
    googleCalId: clampStr(ic.googleCalId, 300),
    bookingIcsUrl: clampStr(ic.bookingIcsUrl, 600),
    agodaIcsUrl: clampStr(ic.agodaIcsUrl, 600),
    updatedAt: serverTimestamp(),
  };
  return { id, data: includeCreatedAt ? { ...base, createdAt: serverTimestamp() } : base };
}

export async function loadWorkspaceFromFirestore(
  user: User
): Promise<{
  exists: boolean;
  settings?: Partial<AppSettings>;
  properties: PropertyRecord[];
  bookings: BookingRecord[];
  icals: IcalRecord[];
}> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!userSnap.exists()) {
    return { exists: false, properties: [], bookings: [], icals: [] };
  }

  const uData = userSnap.data();
  const settings: Partial<AppSettings> = {
    currency: VALID_CURRENCIES.includes(uData.currency) ? uData.currency : 'LKR',
    rates: {
      USD: clampNum(uData.usdRate, 1, 100000, 298),
      EUR: clampNum(uData.eurRate, 1, 100000, 322),
    },
    agencyName: String(uData.agencyName ?? ''),
    bankRef: String(uData.bankRef ?? ''),
    spreadsheetId: String(uData.spreadsheetId ?? ''),
    spreadsheetName: String(uData.spreadsheetName ?? ''),
    spreadsheetUrl: String(uData.spreadsheetUrl ?? ''),
    lastSyncedAt: String(uData.lastSyncedAt ?? ''),
    syncUrl: String(uData.syncUrl ?? ''),
    syncToken: String(uData.syncToken ?? ''),
  };

  const propPath = `users/${uid}/properties`;
  const bkPath = `users/${uid}/bookings`;
  const icalPath = `users/${uid}/icals`;

  let properties: PropertyRecord[] = [];
  let bookings: BookingRecord[] = [];
  let icals: IcalRecord[] = [];

  try {
    const pSnap = await getDocs(
      query(collection(db, 'users', uid, 'properties'), where('ownerId', '==', uid), limit(200))
    );
    properties = pSnap.docs.map((d) => {
      const r = d.data();
      return {
        id: String(r.id || d.id),
        name: String(r.name || ''),
        owner: String(r.owner || ''),
        whatsapp: String(r.whatsapp || ''),
        district: String(r.district || ''),
        rooms: Array.isArray(r.rooms) ? r.rooms.map(String) : [],
        commissionPct: Number(r.commissionPct ?? 10),
        status: (VALID_PROP_STATUSES.includes(r.status) ? r.status : 'Onboarding') as PropertyStatus,
        bookingUrl: String(r.bookingUrl || ''),
        agodaUrl: String(r.agodaUrl || ''),
        airbnbUrl: String(r.airbnbUrl || ''),
        expediaUrl: String(r.expediaUrl || ''),
        notes: String(r.notes || ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, propPath);
  }

  try {
    const bSnap = await getDocs(
      query(collection(db, 'users', uid, 'bookings'), where('ownerId', '==', uid), limit(500))
    );
    bookings = bSnap.docs.map((d) => {
      const r = d.data();
      return {
        id: String(r.id || d.id),
        propertyId: String(r.propertyId || ''),
        roomType: String(r.roomType || ''),
        guestName: String(r.guestName || ''),
        ota: (VALID_OTA_SOURCES.includes(r.ota) ? r.ota : 'Direct') as OtaSource,
        checkIn: String(r.checkIn || ''),
        checkOut: String(r.checkOut || ''),
        grossLkr: Number(r.grossLkr ?? 0),
        otaFeePct: Number(r.otaFeePct ?? 0),
        commissionPct: Number(r.commissionPct ?? 10),
        status: (VALID_BOOKING_STATUSES.includes(r.status) ? r.status : 'Confirmed') as BookingStatus,
        payoutStatus: (VALID_PAYOUT_STATUSES.includes(r.payoutStatus) ? r.payoutStatus : 'Pending') as PayoutStatus,
        overrideReason: String(r.overrideReason || ''),
        notes: String(r.notes || ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, bkPath);
  }

  try {
    const iSnap = await getDocs(
      query(collection(db, 'users', uid, 'icals'), where('ownerId', '==', uid), limit(300))
    );
    icals = iSnap.docs.map((d) => {
      const r = d.data();
      return {
        propertyId: String(r.propertyId || ''),
        roomType: String(r.roomType || ''),
        googleCalId: String(r.googleCalId || ''),
        bookingIcsUrl: String(r.bookingIcsUrl || ''),
        agodaIcsUrl: String(r.agodaIcsUrl || ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, icalPath);
  }

  return { exists: true, settings, properties, bookings, icals };
}

export async function saveSettingsToFirestore(user: User, settings: AppSettings): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    await setDoc(ref, buildWorkspacePayload(user, settings, !snap.exists()), { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureUserWorkspaceDoc(user: User, settings: AppSettings): Promise<void> {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    try {
      await setDoc(ref, buildWorkspacePayload(user, settings, true));
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}`);
    }
  }
}

export async function upsertPropertyInFirestore(
  user: User,
  settings: AppSettings,
  property: PropertyRecord
): Promise<void> {
  await ensureUserWorkspaceDoc(user, settings);
  const safeId = toSafeFirestoreId(property.id, 'prop');
  const path = `users/${user.uid}/properties/${safeId}`;
  try {
    const ref = doc(db, 'users', user.uid, 'properties', safeId);
    const snap = await getDoc(ref);
    const built = buildPropertyPayload(user.uid, property, !snap.exists());
    await setDoc(ref, built.data, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePropertyInFirestore(user: User, propertyId: string): Promise<void> {
  const safeId = toSafeFirestoreId(propertyId, 'prop');
  const path = `users/${user.uid}/properties/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'properties', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertBookingInFirestore(
  user: User,
  settings: AppSettings,
  booking: BookingRecord
): Promise<void> {
  await ensureUserWorkspaceDoc(user, settings);
  const safeId = toSafeFirestoreId(booking.id, 'bk');
  const path = `users/${user.uid}/bookings/${safeId}`;
  try {
    const ref = doc(db, 'users', user.uid, 'bookings', safeId);
    const snap = await getDoc(ref);
    const built = buildBookingPayload(user.uid, booking, !snap.exists());
    await setDoc(ref, built.data, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteBookingInFirestore(user: User, bookingId: string): Promise<void> {
  const safeId = toSafeFirestoreId(bookingId, 'bk');
  const path = `users/${user.uid}/bookings/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'bookings', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertIcalInFirestore(
  user: User,
  settings: AppSettings,
  ical: IcalRecord
): Promise<void> {
  await ensureUserWorkspaceDoc(user, settings);
  const safeId = toSafeIcalId(ical.propertyId, ical.roomType);
  const path = `users/${user.uid}/icals/${safeId}`;
  try {
    const ref = doc(db, 'users', user.uid, 'icals', safeId);
    const snap = await getDoc(ref);
    const built = buildIcalPayload(user.uid, ical, !snap.exists());
    await setDoc(ref, built.data, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushAllStateToFirestore(user: User, state: AppState): Promise<{
  properties: number;
  bookings: number;
  icals: number;
}> {
  const uid = user.uid;
  const userRef = doc(db, 'users', uid);

  let existingUser = false;
  const existingPropIds = new Set<string>();
  const existingBkIds = new Set<string>();
  const existingIcalIds = new Set<string>();

  try {
    const [uSnap, pSnap, bSnap, iSnap] = await Promise.all([
      getDoc(userRef),
      getDocs(query(collection(db, 'users', uid, 'properties'), where('ownerId', '==', uid), limit(200))),
      getDocs(query(collection(db, 'users', uid, 'bookings'), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, 'users', uid, 'icals'), where('ownerId', '==', uid), limit(300))),
    ]);
    existingUser = uSnap.exists();
    pSnap.docs.forEach((d) => existingPropIds.add(d.id));
    bSnap.docs.forEach((d) => existingBkIds.add(d.id));
    iSnap.docs.forEach((d) => existingIcalIds.add(d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  const validPropIds = new Set(state.properties.map((p) => toSafeFirestoreId(p.id, 'prop')));

  // Collect operations in order: workspace doc + properties first, then bookings + icals
  const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown>; merge: boolean }> = [];
  ops.push({
    ref: userRef,
    data: buildWorkspacePayload(user, state.settings, !existingUser),
    merge: existingUser,
  });

  state.properties.forEach((p) => {
    const safeId = toSafeFirestoreId(p.id, 'prop');
    const exists = existingPropIds.has(safeId);
    const built = buildPropertyPayload(uid, p, !exists);
    ops.push({
      ref: doc(db, 'users', uid, 'properties', built.id),
      data: built.data,
      merge: exists,
    });
  });

  const syncedBookings = state.bookings.filter((b) => validPropIds.has(toSafeFirestoreId(b.propertyId, 'prop')));
  syncedBookings.forEach((b) => {
    const safeId = toSafeFirestoreId(b.id, 'bk');
    const exists = existingBkIds.has(safeId);
    const built = buildBookingPayload(uid, b, !exists);
    ops.push({
      ref: doc(db, 'users', uid, 'bookings', built.id),
      data: built.data,
      merge: exists,
    });
  });

  const syncedIcals = state.icals.filter((ic) => validPropIds.has(toSafeFirestoreId(ic.propertyId, 'prop')));
  syncedIcals.forEach((ic) => {
    const safeId = toSafeIcalId(ic.propertyId, ic.roomType);
    const exists = existingIcalIds.has(safeId);
    const built = buildIcalPayload(uid, ic, !exists);
    ops.push({
      ref: doc(db, 'users', uid, 'icals', built.id),
      data: built.data,
      merge: exists,
    });
  });

  // Commit in chunks safely below Firestore's 500-write batch limit
  const CHUNK = 400;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const batch = writeBatch(db);
    ops.slice(i, i + CHUNK).forEach((op) => {
      if (op.merge) {
        batch.set(op.ref, op.data, { merge: true });
      } else {
        batch.set(op.ref, op.data);
      }
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    }
  }

  return {
    properties: state.properties.length,
    bookings: syncedBookings.length,
    icals: syncedIcals.length,
  };
}
