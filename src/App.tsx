import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CalendarCheck2,
  Copy,
  CreditCard,
  FileSpreadsheet,
  FileText,
  LogOut,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { clearAccessToken, googleSignIn, initAuth, logout } from './auth';
import {
  deleteBookingInFirestore,
  deletePropertyInFirestore,
  loadWorkspaceFromFirestore,
  pushAllStateToFirestore,
  saveSettingsToFirestore,
  testConnection,
  upsertBookingInFirestore,
  upsertIcalInFirestore,
  upsertPropertyInFirestore,
} from './firestoreSync';
import {
  createRoomCalendar,
  GoogleCalendarEventItem,
  GoogleCalendarSummary,
  listCalendarEvents,
  listUserCalendars,
  syncBookingsToCalendar,
} from './calendarApi';
import { AuthScreen } from './components/AuthScreen';
import {
  BookingModal,
  ConfirmModal,
  IcalModal,
  OnboardingModal,
  PropertyModal,
} from './components/Modals';
import {
  createHubSpreadsheet,
  listDriveSpreadsheets,
  pullAllFromGoogleSheet,
  pushAllToGoogleSheet,
  WorkspaceAuthError,
} from './sheetsApi';
import {
  AppState,
  BookingRecord,
  CurrencyCode,
  DriveSpreadsheetFile,
  GAS_TEMPLATE,
  IcalRecord,
  OTA_COLORS,
  OTA_SOURCES,
  PayoutStatus,
  PropertyRecord,
  TabKey,
} from './types';
import {
  buildAllIcalRows,
  buildEmptyState,
  buildSampleData,
  buildWhatsAppInvoiceText,
  cleanWaPhone,
  csvCell,
  currentMonthStr,
  detectAllConflicts,
  downloadFile,
  formatMoney,
  formatMonthLabel,
  formatShortDate,
  getBookingFinancials,
  icalKey,
  isBillable,
  loadPersistedState,
  normalizePropertyRow,
  parseBookingsCsv,
  safeUrl,
  savePersistedState,
  toIsoDate,
} from './utils';

const TAB_META: Record<TabKey, { title: string; cta: string }> = {
  overview: { title: 'Overview & Master Calendar', cta: 'New Booking' },
  properties: { title: 'Properties & Onboarding', cta: 'Add Property' },
  bookings: { title: 'Bookings Ledger', cta: 'New Booking' },
  settlement: { title: 'Monthly Settlement & Invoices', cta: 'Print PDF' },
  sync: { title: 'Google Sheets & Calendar Sync', cta: 'Push to Sheet' },
};

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  type: 'ok' | 'warn' | 'error';
}

export default function App() {
  /* ---------- Auth State ---------- */
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [localMode, setLocalMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ota_hub_local_mode') === '1';
    } catch {
      return false;
    }
  });
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  /* ---------- Core App State ---------- */
  const [state, setState] = useState<AppState>(() => loadPersistedState());
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  /* ---------- Workspace API Live State ---------- */
  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [isSyncingSheets, setIsSyncingSheets] = useState(false);
  const [newSheetTitle, setNewSheetTitle] = useState('OTA Commission & Booking Hub');

  const [googleCalendars, setGoogleCalendars] = useState<GoogleCalendarSummary[]>([]);
  const [activeCalendarId, setActiveCalendarId] = useState<string>('');
  const [calendarEvents, setCalendarEvents] = useState<GoogleCalendarEventItem[]>([]);
  const [isLoadingCal, setIsLoadingCal] = useState(false);
  const [isCreatingCal, setIsCreatingCal] = useState(false);
  const [isSyncingCal, setIsSyncingCal] = useState(false);

  /* ---------- Firebase Firestore Cloud State ---------- */
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [cloudLoadedUid, setCloudLoadedUid] = useState<string | null>(null);
  const [cloudLastSync, setCloudLastSync] = useState<string>('');
  const [cloudStatusMsg, setCloudStatusMsg] = useState<string>('');

  /* ---------- Filters & UI State ---------- */
  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [selectedDayIso, setSelectedDayIso] = useState(toIsoDate(now));
  const [ovProp, setOvProp] = useState('');
  const [ovRoom, setOvRoom] = useState('');
  const [ovOta, setOvOta] = useState('');
  const [ovStatus, setOvStatus] = useState('');

  const [propSearch, setPropSearch] = useState('');
  const [propStatusFilter, setPropStatusFilter] = useState('');

  const [bkSearch, setBkSearch] = useState('');
  const [bkPropFilter, setBkPropFilter] = useState('');
  const [bkStatusFilter, setBkStatusFilter] = useState('');
  const [bkPayoutFilter, setBkPayoutFilter] = useState('');

  const [invMonth, setInvMonth] = useState(currentMonthStr());
  const [invProp, setInvProp] = useState('');
  const [invIncludeConfirmed, setInvIncludeConfirmed] = useState(true);

  const [showToken, setShowToken] = useState(false);

  /* ---------- Modals & Toasts ---------- */
  const [propModalOpen, setPropModalOpen] = useState(false);
  const [editingProp, setEditingProp] = useState<PropertyRecord | null>(null);

  const [bkModalOpen, setBkModalOpen] = useState(false);
  const [editingBk, setEditingBk] = useState<BookingRecord | null>(null);
  const [prefillCheckIn, setPrefillCheckIn] = useState<string | null>(null);

  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingPropId, setOnboardingPropId] = useState('');

  const [icalModalOpen, setIcalModalOpen] = useState(false);
  const [editingIcal, setEditingIcal] = useState<IcalRecord | null>(null);

  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  /* ---------- Persistence & Startup Connection Check ---------- */
  useEffect(() => {
    savePersistedState(state);
  }, [state]);

  useEffect(() => {
    testConnection();
  }, []);

  const toast = useCallback((message: string, type: 'ok' | 'warn' | 'error' = 'ok') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3200);
  }, []);

  const addLog = useCallback((level: 'info' | 'ok' | 'warn' | 'error', message: string) => {
    setState((prev) => ({
      ...prev,
      syncLog: [{ time: new Date().toISOString(), level, message }, ...prev.syncLog].slice(0, 50),
    }));
  }, []);

  const [tokenExpired, setTokenExpired] = useState(false);

  const handleWorkspaceError = useCallback(
    (err: unknown, context: string) => {
      if (err instanceof WorkspaceAuthError) {
        clearAccessToken();
        setToken(null);
        setTokenExpired(true);
        addLog('warn', `${context}: Google sync token expired. Click Reconnect Sync to refresh without signing out.`);
        toast('Google sync token expired. Click Reconnect Sync to resume.', 'warn');
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      addLog('error', `${context}: ${msg}`);
      toast(`${context}: ${msg}`, 'error');
    },
    [addLog, toast]
  );

  /* ---------- Firebase Auth Boot ---------- */
  useEffect(() => {
    const unsub = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        if (accessToken) setTokenExpired(false);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setTokenExpired(false);
        const stayLocal = (() => {
          try {
            return localStorage.getItem('ota_hub_local_mode') === '1';
          } catch {
            return false;
          }
        })();
        setNeedsAuth(!stayLocal);
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, []);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const res = await googleSignIn();
      try {
        localStorage.removeItem('ota_hub_local_mode');
      } catch {
        // ignore storage errors
      }
      setLocalMode(false);
      setUser(res.user);
      setToken(res.accessToken);
      setTokenExpired(false);
      setNeedsAuth(false);
      addLog('ok', `Signed in as ${res.user.email || 'Google User'}`);
    } catch {
      setAuthNotice('Sign-in was cancelled or blocked. Please allow pop-ups and try again, or use Free Local Mode.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleContinueLocal = () => {
    try {
      localStorage.setItem('ota_hub_local_mode', '1');
    } catch {
      // ignore storage errors
    }
    setLocalMode(true);
    setNeedsAuth(false);
    addLog('info', 'Running in Free Local Mode (browser storage + optional Apps Script webhook).');
  };

  const ensureActiveToken = useCallback(async (): Promise<string | null> => {
    if (token) return token;
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setToken(res.accessToken);
      setTokenExpired(false);
      addLog('ok', 'Google sync connection refreshed.');
      toast('Google sync reconnected.', 'ok');
      return res.accessToken;
    } catch {
      toast('Reconnect cancelled. Allow pop-ups to refresh Google sync.', 'warn');
      return null;
    }
  }, [token, addLog, toast]);

  const handleLogout = async () => {
    try {
      localStorage.removeItem('ota_hub_local_mode');
    } catch {
      // ignore storage errors
    }
    setLocalMode(false);
    if (user) {
      await logout();
    }
    setUser(null);
    setToken(null);
    setTokenExpired(false);
    setCloudLoadedUid(null);
    setCloudLastSync('');
    setCloudStatusMsg('');
    setNeedsAuth(true);
    setDriveFiles([]);
    setGoogleCalendars([]);
    setCalendarEvents([]);
  };

  /* ---------- Firebase Firestore Cloud Load & Sync Helpers ---------- */
  const handleFirestoreToastError = useCallback(
    (err: unknown, context: string) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('quota exceeded')) {
        toast('Firestore daily free quota exceeded. Resets midnight Pacific.', 'error');
        addLog('error', `${context}: Daily free Firestore quota exceeded.`);
        return;
      }
      addLog('error', `${context}: Cloud sync failed. Check permissions or connection.`);
      toast(`${context}: Could not sync to Firebase.`, 'error');
    },
    [addLog, toast]
  );

  const handleLoadFromCloud = useCallback(
    async (silent = false) => {
      if (!user) return;
      if (!user.emailVerified) {
        if (!silent) toast('Verified Google email required for Firebase cloud sync.', 'warn');
        return;
      }
      setIsCloudSyncing(true);
      try {
        const res = await loadWorkspaceFromFirestore(user);
        setCloudLoadedUid(user.uid);
        if (res.exists) {
          setState((prev) => ({
            ...prev,
            properties: res.properties,
            bookings: res.bookings,
            icals: res.icals,
            settings: res.settings ? { ...prev.settings, ...res.settings } : prev.settings,
          }));
          const ts = new Date().toISOString();
          setCloudLastSync(ts);
          setCloudStatusMsg(`Synced (${res.properties.length} properties, ${res.bookings.length} bookings)`);
          if (!silent) {
            addLog('ok', `Loaded ${res.properties.length} properties and ${res.bookings.length} bookings from Firebase.`);
            toast('Cloud data loaded from Firebase.', 'ok');
          }
        } else {
          setCloudStatusMsg('No cloud backup yet — click Save All to Cloud');
          if (!silent) {
            toast('No Firebase backup yet for this account. Click Save All to Cloud.', 'warn');
          }
        }
      } catch (err) {
        handleFirestoreToastError(err, 'Firebase load');
      } finally {
        setIsCloudSyncing(false);
      }
    },
    [user, addLog, toast, handleFirestoreToastError]
  );

  const handleSaveAllToCloud = useCallback(async () => {
    if (!user) {
      toast('Sign in with Google first to save to Firebase Cloud.', 'warn');
      return;
    }
    if (!user.emailVerified) {
      toast('A verified Google email is required to write to Firebase.', 'warn');
      return;
    }
    setIsCloudSyncing(true);
    try {
      const counts = await pushAllStateToFirestore(user, state);
      const ts = new Date().toISOString();
      setCloudLoadedUid(user.uid);
      setCloudLastSync(ts);
      setCloudStatusMsg(`Saved (${counts.properties} properties, ${counts.bookings} bookings, ${counts.icals} iCals)`);
      addLog('ok', `Saved to Firebase Firestore: ${counts.properties} properties, ${counts.bookings} bookings, ${counts.icals} iCal links.`);
      toast('All data saved to Firebase Cloud.', 'ok');
    } catch (err) {
      handleFirestoreToastError(err, 'Firebase save');
    } finally {
      setIsCloudSyncing(false);
    }
  }, [user, state, addLog, toast, handleFirestoreToastError]);

  useEffect(() => {
    if (!user || needsAuth || cloudLoadedUid === user.uid || !user.emailVerified) return;
    handleLoadFromCloud(true);
  }, [user, needsAuth, cloudLoadedUid, handleLoadFromCloud]);

  // Debounced cloud settings save (never writes on every keystroke)
  const settingsSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSettingsJsonRef = useRef<string>('');
  useEffect(() => {
    if (!user || !user.emailVerified || cloudLoadedUid !== user.uid) return;
    const serialized = JSON.stringify(state.settings);
    if (!lastSettingsJsonRef.current) {
      lastSettingsJsonRef.current = serialized;
      return;
    }
    if (serialized === lastSettingsJsonRef.current) return;
    if (settingsSyncTimerRef.current) clearTimeout(settingsSyncTimerRef.current);
    settingsSyncTimerRef.current = setTimeout(() => {
      lastSettingsJsonRef.current = serialized;
      saveSettingsToFirestore(user, state.settings).catch((err) =>
        handleFirestoreToastError(err, 'Settings cloud sync')
      );
    }, 1500);
    return () => {
      if (settingsSyncTimerRef.current) clearTimeout(settingsSyncTimerRef.current);
    };
  }, [user, cloudLoadedUid, state.settings, handleFirestoreToastError]);

  /* ---------- Load Drive Spreadsheets & Google Calendars on Auth ---------- */
  const refreshDriveFiles = useCallback(
    async (tok: string) => {
      setIsLoadingDrive(true);
      try {
        const files = await listDriveSpreadsheets(tok);
        setDriveFiles(files);
      } catch (err) {
        handleWorkspaceError(err, 'Drive list failed');
      } finally {
        setIsLoadingDrive(false);
      }
    },
    [handleWorkspaceError]
  );

  const refreshCalendars = useCallback(
    async (tok: string) => {
      try {
        const cals = await listUserCalendars(tok);
        setGoogleCalendars(cals);
        setActiveCalendarId((prev) => {
          if (prev && cals.some((c) => c.id === prev)) return prev;
          const primary = cals.find((c) => c.primary);
          return primary?.id || cals[0]?.id || '';
        });
      } catch (err) {
        handleWorkspaceError(err, 'Calendar list failed');
      }
    },
    [handleWorkspaceError]
  );

  useEffect(() => {
    if (!token || needsAuth) return;
    refreshDriveFiles(token);
    refreshCalendars(token);
  }, [token, needsAuth, refreshDriveFiles, refreshCalendars]);

  /* ---------- Load Google Calendar Events for Visible Month ---------- */
  const refreshCalendarEvents = useCallback(async () => {
    if (!token || !activeCalendarId) {
      setCalendarEvents([]);
      return;
    }
    setIsLoadingCal(true);
    try {
      const timeMin = new Date(calYear, calMonth, -7).toISOString();
      const timeMax = new Date(calYear, calMonth + 1, 14).toISOString();
      const items = await listCalendarEvents(token, activeCalendarId, timeMin, timeMax);
      setCalendarEvents(items);
    } catch (err) {
      handleWorkspaceError(err, 'Calendar events load failed');
    } finally {
      setIsLoadingCal(false);
    }
  }, [token, activeCalendarId, calYear, calMonth, handleWorkspaceError]);

  useEffect(() => {
    refreshCalendarEvents();
  }, [refreshCalendarEvents]);

  /* ---------- Computed Metrics & Conflicts ---------- */
  const money = useCallback(
    (lkr: number) => formatMoney(lkr, state.settings.currency, state.settings.rates),
    [state.settings.currency, state.settings.rates]
  );

  const propMap = useMemo(
    () => new Map(state.properties.map((p) => [p.id, p])),
    [state.properties]
  );

  const { pairs: conflictPairs, conflictingIds } = useMemo(
    () => detectAllConflicts(state.bookings),
    [state.bookings]
  );

  const kpis = useMemo(() => {
    const live = state.properties.filter((p) => p.status === 'Live').length;
    const onboarding = state.properties.filter((p) => p.status === 'Onboarding').length;
    const paused = state.properties.filter((p) => p.status === 'Paused').length;
    const billable = state.bookings.filter((b) => isBillable(b.status));
    const completed = billable.filter((b) => b.status === 'Completed').length;
    const excluded = state.bookings.length - billable.length;
    let gross = 0;
    let comm = 0;
    billable.forEach((b) => {
      const f = getBookingFinancials(b);
      gross += f.gross;
      comm += f.earnedComm;
    });
    return { live, onboarding, paused, billableCount: billable.length, completed, excluded, gross, comm };
  }, [state.properties, state.bookings]);

  const ovRoomsOptions = useMemo(() => {
    const set = new Set<string>();
    state.properties.forEach((p) => {
      if (!ovProp || p.id === ovProp) p.rooms.forEach((r) => set.add(r));
    });
    state.bookings.forEach((b) => {
      if (!ovProp || b.propertyId === ovProp) if (b.roomType) set.add(b.roomType);
    });
    return Array.from(set).sort();
  }, [state.properties, state.bookings, ovProp]);

  const filteredOvBookings = useMemo(
    () =>
      state.bookings.filter((b) => {
        if (ovProp && b.propertyId !== ovProp) return false;
        if (ovRoom && b.roomType !== ovRoom) return false;
        if (ovOta && b.ota !== ovOta) return false;
        if (ovStatus && b.status !== ovStatus) return false;
        return true;
      }),
    [state.bookings, ovProp, ovRoom, ovOta, ovStatus]
  );

  const filteredProps = useMemo(() => {
    const q = propSearch.trim().toLowerCase();
    return state.properties.filter((p) => {
      if (propStatusFilter && p.status !== propStatusFilter) return false;
      if (!q) return true;
      return [p.id, p.name, p.owner, p.district, p.rooms.join(' ')].join(' ').toLowerCase().includes(q);
    });
  }, [state.properties, propSearch, propStatusFilter]);

  const allIcalRows = useMemo(
    () => buildAllIcalRows(state.properties, state.icals),
    [state.properties, state.icals]
  );

  const filteredBookings = useMemo(() => {
    const q = bkSearch.trim().toLowerCase();
    return state.bookings
      .filter((b) => {
        if (bkPropFilter && b.propertyId !== bkPropFilter) return false;
        if (bkStatusFilter && b.status !== bkStatusFilter) return false;
        if (bkPayoutFilter && b.payoutStatus !== bkPayoutFilter) return false;
        if (!q) return true;
        const p = propMap.get(b.propertyId);
        return [b.id, b.propertyId, p?.name || '', b.roomType, b.guestName, b.ota, b.notes, b.overrideReason]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.checkIn.localeCompare(a.checkIn));
  }, [state.bookings, bkSearch, bkPropFilter, bkStatusFilter, bkPayoutFilter, propMap]);

  const settlementCtx = useMemo(() => {
    const prop = invProp ? propMap.get(invProp) || null : null;
    const rows = state.bookings
      .filter((b) => {
        if (!b.checkIn.startsWith(invMonth)) return false;
        if (prop && b.propertyId !== prop.id) return false;
        if (b.status === 'Completed') return true;
        if (invIncludeConfirmed && b.status === 'Confirmed') return true;
        return false;
      })
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
    let nights = 0;
    let gross = 0;
    let otaFees = 0;
    let commission = 0;
    let netOwner = 0;
    rows.forEach((b) => {
      const f = getBookingFinancials(b);
      nights += f.nights;
      gross += f.gross;
      otaFees += f.otaFeeAmt;
      commission += f.earnedComm;
      netOwner += f.netOwner;
    });
    const [y, m] = invMonth.split('-').map(Number);
    const monthLabel = formatMonthLabel(y, (m || 1) - 1);
    const invCode = `INV-${invMonth.replace('-', '')}-${prop ? prop.id.replace('PROP-', '') : 'ALL'}`;
    return { prop, rows, nights, gross, otaFees, commission, netOwner, monthLabel, invCode };
  }, [state.bookings, invMonth, invProp, invIncludeConfirmed, propMap]);

  /* ---------- Actions: Copy & Suggestions ---------- */
  const copyText = useCallback(
    (text: string, msg = 'Copied to clipboard.') => {
      navigator.clipboard?.writeText(text).then(
        () => toast(msg, 'ok'),
        () => toast('Copy failed. Please copy manually.', 'warn')
      );
    },
    [toast]
  );

  const suggestPropId = useMemo(() => {
    const nums = state.properties.map((p) => Number(String(p.id).match(/(\d+)$/)?.[1] || 0));
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return `PROP-LK${String(next).padStart(2, '0')}`;
  }, [state.properties]);

  const suggestBkId = useMemo(() => {
    const nums = state.bookings.map((b) => Number(String(b.id).match(/(\d+)$/)?.[1] || 1000));
    const next = (nums.length ? Math.max(...nums) : 1000) + 1;
    return `BK-${next}`;
  }, [state.bookings]);

  /* ---------- CRUD Handlers ---------- */
  const handleSaveProperty = (record: PropertyRecord, originalId: string | null) => {
    setState((prev) => {
      const properties = originalId
        ? prev.properties.map((p) => (p.id === originalId ? record : p))
        : [...prev.properties, record];
      const bookings =
        originalId && originalId !== record.id
          ? prev.bookings.map((b) => (b.propertyId === originalId ? { ...b, propertyId: record.id } : b))
          : prev.bookings;
      const icals =
        originalId && originalId !== record.id
          ? prev.icals.map((ic) => (ic.propertyId === originalId ? { ...ic, propertyId: record.id } : ic))
          : prev.icals;
      return { ...prev, properties, bookings, icals };
    });
    if (user && user.emailVerified && cloudLoadedUid === user.uid) {
      upsertPropertyInFirestore(user, state.settings, record).catch((err) =>
        handleFirestoreToastError(err, 'Save property')
      );
    }
    setPropModalOpen(false);
    toast(originalId ? `Updated ${record.name}.` : `Added ${record.name}.`, 'ok');
  };

  const requestDeleteProperty = (p: PropertyRecord) => {
    const linked = state.bookings.filter((b) => b.propertyId === p.id).length;
    setConfirmState({
      title: 'Delete Property',
      message: `Delete ${p.name} (${p.id})? ${linked > 0 ? `${linked} linked booking(s) will also be removed.` : ''}`,
      confirmLabel: 'Delete Property',
      danger: true,
      onConfirm: () => {
        const linkedBkIds = state.bookings.filter((b) => b.propertyId === p.id).map((b) => b.id);
        setState((prev) => ({
          ...prev,
          properties: prev.properties.filter((x) => x.id !== p.id),
          bookings: prev.bookings.filter((b) => b.propertyId !== p.id),
          icals: prev.icals.filter((ic) => ic.propertyId !== p.id),
        }));
        if (user && user.emailVerified && cloudLoadedUid === user.uid) {
          Promise.all([
            deletePropertyInFirestore(user, p.id),
            ...linkedBkIds.map((bkId) => deleteBookingInFirestore(user, bkId)),
          ]).catch((err) => handleFirestoreToastError(err, 'Delete property'));
        }
        setConfirmState(null);
        toast(`Deleted ${p.name}.`, 'ok');
      },
    });
  };

  const openNewBooking = (dateOverride: string | null = null) => {
    if (state.properties.length === 0) {
      toast('Add a property first before logging a booking.', 'warn');
      setActiveTab('properties');
      setEditingProp(null);
      setPropModalOpen(true);
      return;
    }
    setEditingBk(null);
    setPrefillCheckIn(dateOverride);
    setBkModalOpen(true);
  };

  const handleSaveBooking = (record: BookingRecord, originalId: string | null) => {
    setState((prev) => ({
      ...prev,
      bookings: originalId
        ? prev.bookings.map((b) => (b.id === originalId ? record : b))
        : [...prev.bookings, record],
    }));
    if (user && user.emailVerified && cloudLoadedUid === user.uid) {
      upsertBookingInFirestore(user, state.settings, record).catch((err) =>
        handleFirestoreToastError(err, 'Save booking')
      );
    }
    setBkModalOpen(false);
    toast(originalId ? `Saved booking ${record.id}.` : `Created booking ${record.id}.`, 'ok');
  };

  const requestDeleteBooking = (id: string) => {
    setConfirmState({
      title: 'Delete Booking',
      message: `Remove booking ${id} permanently?`,
      confirmLabel: 'Delete Booking',
      danger: true,
      onConfirm: () => {
        setState((prev) => ({ ...prev, bookings: prev.bookings.filter((b) => b.id !== id) }));
        if (user && user.emailVerified && cloudLoadedUid === user.uid) {
          deleteBookingInFirestore(user, id).catch((err) =>
            handleFirestoreToastError(err, 'Delete booking')
          );
        }
        setBkModalOpen(false);
        setConfirmState(null);
        toast(`Deleted booking ${id}.`, 'ok');
      },
    });
  };

  const handlePayoutChange = (id: string, payoutStatus: PayoutStatus) => {
    const existing = state.bookings.find((b) => b.id === id);
    setState((prev) => ({
      ...prev,
      bookings: prev.bookings.map((b) => (b.id === id ? { ...b, payoutStatus } : b)),
    }));
    if (existing && user && user.emailVerified && cloudLoadedUid === user.uid) {
      upsertBookingInFirestore(user, state.settings, { ...existing, payoutStatus }).catch((err) =>
        handleFirestoreToastError(err, 'Update payout status')
      );
    }
    toast(`${id} marked ${payoutStatus}.`, 'ok');
  };

  const handleSaveIcal = (rec: IcalRecord) => {
    setState((prev) => {
      const idx = prev.icals.findIndex((i) => i.propertyId === rec.propertyId && i.roomType === rec.roomType);
      const icals = idx >= 0 ? prev.icals.map((i, n) => (n === idx ? rec : i)) : [...prev.icals, rec];
      return { ...prev, icals };
    });
    if (user && user.emailVerified && cloudLoadedUid === user.uid) {
      upsertIcalInFirestore(user, state.settings, rec).catch((err) =>
        handleFirestoreToastError(err, 'Save iCal link')
      );
    }
    setIcalModalOpen(false);
    toast(`Saved calendar mapping for ${rec.roomType}.`, 'ok');
  };

  /* ---------- Google Sheets Direct Sync Actions ---------- */
  const handleCreateSpreadsheet = async () => {
    const activeToken = await ensureActiveToken();
    if (!activeToken) return;
    const title = newSheetTitle.trim() || 'OTA Commission & Booking Hub';
    setIsSyncingSheets(true);
    try {
      const created = await createHubSpreadsheet(activeToken, title);
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          spreadsheetId: created.spreadsheetId,
          spreadsheetName: created.title,
          spreadsheetUrl: created.url,
          lastSyncedAt: new Date().toISOString(),
        },
      }));
      addLog('ok', `Created Google Sheet "${created.title}" with Properties, Bookings, and iCal_Links tabs.`);
      toast(`Created "${created.title}" in Google Drive.`, 'ok');
      await refreshDriveFiles(activeToken);
    } catch (err) {
      handleWorkspaceError(err, 'Create Google Sheet failed');
    } finally {
      setIsSyncingSheets(false);
    }
  };

  const handleSelectDriveFile = (file: DriveSpreadsheetFile) => {
    const url = file.webViewLink || `https://docs.google.com/spreadsheets/d/${file.id}/edit`;
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        spreadsheetId: file.id,
        spreadsheetName: file.name,
        spreadsheetUrl: url,
      },
    }));
    addLog('info', `Selected spreadsheet "${file.name}".`);
    toast(`Linked "${file.name}". Click Pull or Push to sync.`, 'ok');
  };

  const requestPushToGoogleSheet = () => {
    if (!state.settings.spreadsheetId) {
      setActiveTab('sync');
      toast('Select or create a Google Sheet first.', 'warn');
      return;
    }
    const name = state.settings.spreadsheetName || state.settings.spreadsheetId;
    setConfirmState({
      title: 'Overwrite Google Sheet Tabs?',
      message: `This will replace the contents of Properties (${state.properties.length} rows), Bookings (${state.bookings.length} rows), and iCal_Links (${allIcalRows.length} rows) in "${name}".`,
      confirmLabel: 'Push to Google Sheet',
      danger: false,
      onConfirm: async () => {
        setConfirmState(null);
        const activeToken = await ensureActiveToken();
        if (!activeToken) return;
        setIsSyncingSheets(true);
        try {
          const counts = await pushAllToGoogleSheet(
            activeToken,
            state.settings.spreadsheetId,
            state.properties,
            state.bookings,
            state.icals
          );
          setState((prev) => ({
            ...prev,
            settings: { ...prev.settings, lastSyncedAt: new Date().toISOString() },
          }));
          addLog('ok', `Pushed to "${name}" — Properties: ${counts.properties}, Bookings: ${counts.bookings}, iCal: ${counts.icals}`);
          toast('Synced all tabs to Google Sheets.', 'ok');
        } catch (err) {
          handleWorkspaceError(err, 'Google Sheets push failed');
        } finally {
          setIsSyncingSheets(false);
        }
      },
    });
  };

  const handlePullFromGoogleSheet = async () => {
    if (!state.settings.spreadsheetId) {
      toast('Select a Google Sheet first.', 'warn');
      return;
    }
    const activeToken = await ensureActiveToken();
    if (!activeToken) return;
    setIsSyncingSheets(true);
    try {
      const data = await pullAllFromGoogleSheet(activeToken, state.settings.spreadsheetId);
      setState((prev) => ({
        ...prev,
        properties: data.properties,
        bookings: data.bookings,
        icals: data.icals,
        settings: {
          ...prev.settings,
          spreadsheetName: data.title,
          spreadsheetUrl: data.url,
          lastSyncedAt: new Date().toISOString(),
        },
      }));
      addLog(
        'ok',
        `Pulled from "${data.title}" (${data.tabsRead.join(', ') || 'no matching tabs'}): ${data.properties.length} properties, ${data.bookings.length} bookings, ${data.icals.length} iCal links.`
      );
      toast(`Loaded ${data.properties.length} properties & ${data.bookings.length} bookings.`, 'ok');
    } catch (err) {
      handleWorkspaceError(err, 'Google Sheets pull failed');
    } finally {
      setIsSyncingSheets(false);
    }
  };

  /* ---------- Google Calendar Actions ---------- */
  const handleCreateGoogleCalendar = async (summary: string, desc: string) => {
    const activeToken = await ensureActiveToken();
    if (!activeToken) return null;
    setIsCreatingCal(true);
    try {
      const created = await createRoomCalendar(activeToken, summary, desc);
      setGoogleCalendars((prev) => [...prev, created]);
      addLog('ok', `Created Google Calendar "${created.summary}".`);
      toast(`Created Google Calendar "${created.summary}".`, 'ok');
      return created;
    } catch (err) {
      handleWorkspaceError(err, 'Create calendar failed');
      return null;
    } finally {
      setIsCreatingCal(false);
    }
  };

  const requestSyncBookingsToCalendar = () => {
    if (!activeCalendarId) {
      toast('Select a target Google Calendar first.', 'warn');
      return;
    }
    const cal = googleCalendars.find((c) => c.id === activeCalendarId);
    const activeCount = state.bookings.filter((b) => isBillable(b.status)).length;
    if (activeCount === 0) {
      toast('No confirmed or completed bookings to sync.', 'warn');
      return;
    }
    setConfirmState({
      title: 'Sync Bookings to Google Calendar?',
      message: `Create or update ${activeCount} confirmed/completed booking event(s) in "${cal?.summary || activeCalendarId}"? Existing events synced by this app will be updated instead of duplicated.`,
      confirmLabel: 'Sync Events',
      danger: false,
      onConfirm: async () => {
        setConfirmState(null);
        const activeToken = await ensureActiveToken();
        if (!activeToken) return;
        setIsSyncingCal(true);
        try {
          const res = await syncBookingsToCalendar(activeToken, activeCalendarId, state.bookings, state.properties);
          addLog('ok', `Calendar sync (${cal?.summary || activeCalendarId}): ${res.created} created, ${res.updated} updated.`);
          toast(`Calendar synced: ${res.created} added, ${res.updated} updated.`, 'ok');
          await refreshCalendarEvents();
        } catch (err) {
          handleWorkspaceError(err, 'Calendar sync failed');
        } finally {
          setIsSyncingCal(false);
        }
      },
    });
  };

  /* ---------- Apps Script Optional Webhook ---------- */
  const handleAppsScriptPush = async () => {
    const url = state.settings.syncUrl.trim();
    if (!url) {
      toast('Enter your Apps Script Web App URL first.', 'warn');
      return;
    }
    setConfirmState({
      title: 'Push via Apps Script Webhook?',
      message: `Send ${state.properties.length} properties, ${state.bookings.length} bookings, and ${allIcalRows.length} iCal feeds to your deployed Apps Script endpoint?`,
      confirmLabel: 'Push Data',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              token: state.settings.syncToken,
              properties: state.properties,
              bookings: state.bookings,
              icals: allIcalRows.map((r) => ({ key: icalKey(r.propertyId, r.roomType), ...r })),
            }),
          });
          const data = await res.json();
          if (data?.ok) {
            addLog('ok', `Apps Script push complete.`);
            toast('Apps Script push succeeded.', 'ok');
          } else {
            throw new Error(data?.error || 'Rejected by endpoint');
          }
        } catch (err) {
          handleWorkspaceError(err, 'Apps Script push failed');
        }
      },
    });
  };

  const handleAppsScriptPull = async () => {
    const url = state.settings.syncUrl.trim();
    if (!url) {
      toast('Enter your Apps Script Web App URL first.', 'warn');
      return;
    }
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(`${url}${sep}token=${encodeURIComponent(state.settings.syncToken)}`);
      const data = await res.json();
      if (!data?.ok) throw new Error(data?.error || 'Rejected');
      setState((prev) => ({
        ...prev,
        properties: Array.isArray(data.properties)
          ? data.properties.map((p: Record<string, unknown>) => normalizePropertyRow(p)).filter((x: PropertyRecord | null): x is PropertyRecord => x !== null)
          : prev.properties,
        bookings: Array.isArray(data.bookings) ? data.bookings : prev.bookings,
        icals: Array.isArray(data.icals) ? data.icals : prev.icals,
      }));
      addLog('ok', 'Pulled data via Apps Script webhook.');
      toast('Pulled data via Apps Script.', 'ok');
    } catch (err) {
      handleWorkspaceError(err, 'Apps Script pull failed');
    }
  };

  /* ---------- CSV & JSON Export/Import ---------- */
  const handleExportCsv = () => {
    const headers = ['id', 'propertyId', 'roomType', 'guestName', 'ota', 'checkIn', 'checkOut', 'nights', 'grossLkr', 'otaFeePct', 'commissionPct', 'commissionLkr', 'status', 'payoutStatus', 'overrideReason', 'notes'];
    const lines = [headers.join(',')];
    state.bookings.forEach((b) => {
      const f = getBookingFinancials(b);
      lines.push([b.id, b.propertyId, b.roomType, b.guestName, b.ota, b.checkIn, b.checkOut, f.nights, f.gross, f.otaFeePct, f.commPct, f.earnedComm, b.status, b.payoutStatus, b.overrideReason, b.notes].map(csvCell).join(','));
    });
    downloadFile(`ota-bookings-${toIsoDate(new Date())}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
    toast(`Exported ${state.bookings.length} bookings to CSV.`, 'ok');
  };

  const handleImportCsvFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const imported = parseBookingsCsv(String(reader.result || ''));
      if (imported.length === 0) {
        toast('No valid booking rows found in CSV.', 'warn');
        return;
      }
      setState((prev) => {
        const map = new Map(prev.bookings.map((b) => [b.id, b]));
        imported.forEach((b) => map.set(b.id, b));
        return { ...prev, bookings: Array.from(map.values()) };
      });
      toast(`Imported ${imported.length} booking row(s).`, 'ok');
    };
    reader.readAsText(file);
  };

  const handleExportJson = () => {
    downloadFile(`ota-control-hub-backup-${toIsoDate(new Date())}.json`, JSON.stringify(state, null, 2), 'application/json');
    toast('JSON backup downloaded.', 'ok');
  };

  const handleImportJsonFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        if (!Array.isArray(parsed.properties) || !Array.isArray(parsed.bookings)) throw new Error('Invalid JSON');
        setState({ ...buildEmptyState(), ...parsed });
        toast('Backup restored.', 'ok');
      } catch {
        toast('Invalid backup JSON file.', 'error');
      }
    };
    reader.readAsText(file);
  };

  /* ---------- Topbar CTA ---------- */
  const handleTopbarCta = () => {
    if (activeTab === 'properties') {
      setEditingProp(null);
      setPropModalOpen(true);
    } else if (activeTab === 'settlement') {
      window.print();
    } else if (activeTab === 'sync') {
      requestPushToGoogleSheet();
    } else {
      openNewBooking(null);
    }
  };

  /* ---------- Render Calendar Grid ---------- */
  const calendarDays = useMemo(() => {
    const firstDay = new Date(calYear, calMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const gridStart = new Date(calYear, calMonth, 1 - startOffset);
    const todayIso = toIsoDate(new Date());
    const days = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const iso = toIsoDate(d);
      const bookings = filteredOvBookings.filter((b) => b.checkIn <= iso && iso < b.checkOut);
      const gcalItems = calendarEvents.filter((ev) => !ev.otaBookingId && ev.startDate <= iso && iso < ev.endDate);
      days.push({
        date: d,
        iso,
        isOutside: d.getMonth() !== calMonth,
        isToday: iso === todayIso,
        isSelected: iso === selectedDayIso,
        bookings,
        gcalItems,
        hasConflict: bookings.some((b) => conflictingIds.has(b.id) && isBillable(b.status)),
      });
    }
    return days;
  }, [calYear, calMonth, filteredOvBookings, calendarEvents, selectedDayIso, conflictingIds]);

  const monthOtaMix = useMemo(() => {
    const ym = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;
    const byOta: Record<string, { gross: number; count: number }> = {};
    let total = 0;
    filteredOvBookings
      .filter((b) => isBillable(b.status) && b.checkIn.startsWith(ym))
      .forEach((b) => {
        const f = getBookingFinancials(b);
        if (!byOta[b.ota]) byOta[b.ota] = { gross: 0, count: 0 };
        byOta[b.ota].gross += f.gross;
        byOta[b.ota].count += 1;
        total += f.gross;
      });
    return {
      total,
      entries: Object.entries(byOta).sort((a, b) => b[1].gross - a[1].gross),
    };
  }, [calYear, calMonth, filteredOvBookings]);

  const upcomingBookings = useMemo(() => {
    const todayIso = toIsoDate(new Date());
    return filteredOvBookings
      .filter((b) => isBillable(b.status) && b.checkOut >= todayIso)
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
      .slice(0, 5);
  }, [filteredOvBookings]);

  const selectedDayData = calendarDays.find((d) => d.iso === selectedDayIso);

  const waInvoiceText = useMemo(
    () =>
      buildWhatsAppInvoiceText({
        agencyName: state.settings.agencyName,
        bankRef: state.settings.bankRef,
        invCode: settlementCtx.invCode,
        monthLabel: settlementCtx.monthLabel,
        prop: settlementCtx.prop,
        includeConfirmed: invIncludeConfirmed,
        rows: settlementCtx.rows,
        nights: settlementCtx.nights,
        gross: settlementCtx.gross,
        otaFees: settlementCtx.otaFees,
        commission: settlementCtx.commission,
        netOwner: settlementCtx.netOwner,
        currency: state.settings.currency,
        rates: state.settings.rates,
      }),
    [state.settings, settlementCtx, invIncludeConfirmed]
  );

  const waInvoiceHref = useMemo(() => {
    const phone = settlementCtx.prop ? cleanWaPhone(settlementCtx.prop.whatsapp) : '';
    return phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(waInvoiceText)}`
      : `https://wa.me/?text=${encodeURIComponent(waInvoiceText)}`;
  }, [settlementCtx.prop, waInvoiceText]);

  /* ---------- Auth Gate ---------- */
  if (isCheckingAuth) {
    return (
      <main className="auth-screen">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
          <div className="auth-spinner" />
          <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>Checking Google session...</span>
        </div>
      </main>
    );
  }

  if (needsAuth) {
    return (
      <AuthScreen
        onSignIn={handleSignIn}
        onContinueLocal={handleContinueLocal}
        isSigningIn={isSigningIn}
        notice={authNotice}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Desktop Sidebar */}
      <aside className="sidebar no-print" aria-label="Primary Navigation">
        <div className="sidebar-brand">
          <span className="brand-mark" aria-hidden="true">
            <CalendarCheck2 size={16} strokeWidth={2.2} />
          </span>
          <span className="brand-name">OTA Control Hub</span>
        </div>

        <nav className="sidebar-nav">
          <button type="button" className={`nav-btn ${activeTab === 'overview' ? 'active' : ''}`} onClick={() => setActiveTab('overview')}>
            <Calendar size={17} />
            <span>Overview &amp; Calendar</span>
            {conflictPairs.length > 0 && <span className="nav-count">{conflictPairs.length}</span>}
          </button>
          <button type="button" className={`nav-btn ${activeTab === 'properties' ? 'active' : ''}`} onClick={() => setActiveTab('properties')}>
            <Building2 size={17} />
            <span>Properties &amp; Intake</span>
          </button>
          <button type="button" className={`nav-btn ${activeTab === 'bookings' ? 'active' : ''}`} onClick={() => setActiveTab('bookings')}>
            <FileText size={17} />
            <span>Bookings Ledger</span>
          </button>
          <button type="button" className={`nav-btn ${activeTab === 'settlement' ? 'active' : ''}`} onClick={() => setActiveTab('settlement')}>
            <CreditCard size={17} />
            <span>Monthly Settlement</span>
          </button>
          <button type="button" className={`nav-btn ${activeTab === 'sync' ? 'active' : ''}`} onClick={() => setActiveTab('sync')}>
            <FileSpreadsheet size={17} />
            <span>Google Sheets Sync</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <span className="sidebar-meta-label">Display Currency</span>
          <div className="currency-group" role="group" aria-label="Currency selector">
            {(['LKR', 'USD', 'EUR'] as CurrencyCode[]).map((c) => (
              <button
                key={c}
                type="button"
                className={`currency-btn ${state.settings.currency === c ? 'active' : ''}`}
                onClick={() => setState((prev) => ({ ...prev, settings: { ...prev.settings, currency: c } }))}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="user-row">
            <span className="user-email" title={user?.email || 'Free Local Mode'}>
              {user?.email || (localMode ? 'Free Local Mode' : 'Connected')}
            </span>
            <button
              type="button"
              className="btn-icon"
              onClick={handleLogout}
              title={user ? 'Sign out' : 'Switch mode / Sign in'}
              aria-label={user ? 'Sign out' : 'Switch mode or sign in'}
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-col">
        <header className="topbar no-print">
          <div className="topbar-left">
            <span className="brand-mark mobile-brand-mark" aria-hidden="true">
              <CalendarCheck2 size={15} strokeWidth={2.2} />
            </span>
            <h1 className="page-title">{TAB_META[activeTab].title}</h1>
          </div>
          <div className="topbar-right">
            <select
              className="mobile-currency-select"
              value={state.settings.currency}
              onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, currency: e.target.value as CurrencyCode } }))}
              aria-label="Currency"
            >
              <option value="LKR">LKR</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
            <button type="button" className="btn btn-primary topbar-cta-btn" onClick={handleTopbarCta} disabled={isSyncingSheets} aria-label={TAB_META[activeTab].cta} title={TAB_META[activeTab].cta}>
              {activeTab === 'settlement' ? <Printer size={15} /> : activeTab === 'sync' ? <RefreshCw size={15} /> : <Plus size={15} />}
              <span className="topbar-cta-text">{TAB_META[activeTab].cta}</span>
            </button>
            <button type="button" className="btn-icon mobile-only-btn" onClick={handleLogout} title="Sign out" aria-label="Sign out">
              <LogOut size={16} />
            </button>
          </div>
        </header>

        <main className="workspace">
          {/* Non-blocking Google sync reconnect bar (keeps user signed in) */}
          {user && !token && (
            <div
              className="no-print"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                padding: '10px 14px',
                marginBottom: 16,
                background: 'var(--accent-soft)',
                border: '1px solid rgba(212, 162, 76, 0.35)',
                borderRadius: 'var(--radius-sm)',
                fontSize: 12.5,
              }}
            >
              <span>
                Signed in as <strong>{user.email}</strong>.{' '}
                {tokenExpired
                  ? 'Your Google Sheets & Calendar access token expired — reconnect to resume live sync.'
                  : 'Reconnect live sync when you want to read or update Google Sheets & Calendar.'}
              </span>
              <button type="button" className="btn btn-primary btn-sm" onClick={ensureActiveToken}>
                Reconnect Google Sync
              </button>
            </div>
          )}

          {/* Executive KPI Bar */}
          <section className="kpi-grid no-print" aria-label="Executive KPIs">
            <button type="button" className="kpi-cell" onClick={() => setActiveTab('properties')}>
              <span className="kpi-label">Active Properties</span>
              <span className="kpi-value">{kpis.live}</span>
              <span className="kpi-sub">{kpis.onboarding} onboarding · {kpis.paused} paused</span>
            </button>
            <button type="button" className="kpi-cell" onClick={() => setActiveTab('bookings')}>
              <span className="kpi-label">Billable Bookings</span>
              <span className="kpi-value">{kpis.billableCount}</span>
              <span className="kpi-sub">{kpis.completed} completed · {kpis.excluded} excluded</span>
            </button>
            <div className="kpi-cell">
              <span className="kpi-label">Gross Booking Value</span>
              <span className="kpi-value">{money(kpis.gross)}</span>
              <span className="kpi-sub">Active stays · {state.settings.currency}</span>
            </div>
            <button type="button" className="kpi-cell" onClick={() => setActiveTab('settlement')}>
              <span className="kpi-label">Net Agency Commission</span>
              <span className="kpi-value accent">{money(kpis.comm)}</span>
              <span className="kpi-sub">Confirmed &amp; completed only</span>
            </button>
            <button type="button" className="kpi-cell" onClick={() => setActiveTab('overview')}>
              <span className="kpi-label">Conflict Alerts</span>
              <span className={`kpi-value ${conflictPairs.length > 0 ? 'danger' : 'ok'}`}>{conflictPairs.length}</span>
              <span className="kpi-sub">{conflictPairs.length > 0 ? 'Overlapping room dates' : 'Zero room overlaps'}</span>
            </button>
          </section>

          {/* TAB 1: Overview & Master Calendar */}
          {activeTab === 'overview' && (
            <section aria-label="Overview and Master Calendar">
              {conflictPairs.length > 0 && (
                <div className="conflict-banner" role="alert">
                  <div className="conflict-banner-head">
                    <div className="conflict-title">
                      <AlertTriangle size={17} />
                      <span>
                        {conflictPairs.length} Double-Booking {conflictPairs.length === 1 ? 'Conflict' : 'Conflicts'} Detected
                      </span>
                    </div>
                    <span style={{ fontSize: 12, color: '#f8b4b0' }}>
                      Same property and room have overlapping active stays
                    </span>
                  </div>
                  <div className="conflict-list">
                    {conflictPairs.map((pair, idx) => (
                      <div key={`${pair.a.id}-${pair.b.id}-${idx}`} className="conflict-item">
                        <div>
                          <strong className="mono">{pair.a.id}</strong> ({pair.a.ota}) &amp;{' '}
                          <strong className="mono">{pair.b.id}</strong> ({pair.b.ota})
                          <span className="text-muted"> · </span>
                          <span>{propMap.get(pair.a.propertyId)?.name || pair.a.propertyId} · {pair.a.roomType}</span>
                          <span className="text-muted"> · </span>
                          <span className="mono" style={{ color: '#ffcac6' }}>
                            Overlap {formatShortDate(pair.overlapStart)} – {formatShortDate(pair.overlapEnd)}
                          </span>
                        </div>
                        <div className="btn-row">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setEditingBk(pair.a); setBkModalOpen(true); }}>
                            Edit {pair.a.id}
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setEditingBk(pair.b); setBkModalOpen(true); }}>
                            Edit {pair.b.id}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="toolbar">
                <select className="field-select" value={ovProp} onChange={(e) => { setOvProp(e.target.value); setOvRoom(''); }} aria-label="Filter by Property">
                  <option value="">All Properties</option>
                  {state.properties.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
                  ))}
                </select>
                <select className="field-select" value={ovRoom} onChange={(e) => setOvRoom(e.target.value)} aria-label="Filter by Room">
                  <option value="">All Rooms</option>
                  {ovRoomsOptions.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                <select className="field-select" value={ovOta} onChange={(e) => setOvOta(e.target.value)} aria-label="Filter by OTA">
                  <option value="">All OTAs</option>
                  {OTA_SOURCES.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
                <select className="field-select" value={ovStatus} onChange={(e) => setOvStatus(e.target.value)} aria-label="Filter by Status">
                  <option value="">All Statuses</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                  <option value="No-Show">No-Show</option>
                </select>
                <select
                  className="field-select"
                  value={activeCalendarId}
                  onChange={(e) => setActiveCalendarId(e.target.value)}
                  aria-label="Overlay Google Calendar"
                >
                  <option value="">No Google Calendar Overlay</option>
                  {googleCalendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      GCal: {c.summary}{c.primary ? ' (Primary)' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={requestSyncBookingsToCalendar}
                  disabled={!activeCalendarId || isSyncingCal}
                >
                  <RefreshCw size={13} />
                  <span>{isSyncingCal ? 'Syncing...' : 'Sync to Google Calendar'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => { setOvProp(''); setOvRoom(''); setOvOta(''); setOvStatus(''); }}
                >
                  Reset Filters
                </button>
              </div>

              <div className="panel">
                <div className="cal-bar">
                  <div className="cal-month-nav">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { if (calMonth === 0) { setCalMonth(11); setCalYear((y) => y - 1); } else setCalMonth((m) => m - 1); }}>Prev</button>
                    <div className="cal-month-label">{formatMonthLabel(calYear, calMonth)}</div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { if (calMonth === 11) { setCalMonth(0); setCalYear((y) => y + 1); } else setCalMonth((m) => m + 1); }}>Next</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => { const d = new Date(); setCalYear(d.getFullYear()); setCalMonth(d.getMonth()); setSelectedDayIso(toIsoDate(d)); }}>Today</button>
                    {isLoadingCal && <span className="text-muted" style={{ fontSize: 12 }}>Loading events...</span>}
                  </div>
                  <div className="ota-legend">
                    {OTA_SOURCES.map((o) => (
                      <span key={o} className="legend-item">
                        <span className="legend-swatch" style={{ background: OTA_COLORS[o] }} />
                        {o}
                      </span>
                    ))}
                    <span className="legend-item">
                      <span className="legend-swatch" style={{ background: '#9b87f5' }} />
                      Google Calendar
                    </span>
                    <span className="legend-item">
                      <span className="legend-swatch" style={{ background: 'var(--danger)' }} />
                      Overlap
                    </span>
                  </div>
                </div>

                <div className="cal-weekdays" aria-hidden="true">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => (
                    <div key={w} className="cal-weekday">{w}</div>
                  ))}
                </div>

                <div className="cal-grid">
                  {calendarDays.map((day) => {
                    const cls = [
                      'cal-cell',
                      day.isOutside ? 'outside' : '',
                      day.isToday ? 'today' : '',
                      day.isSelected ? 'selected' : '',
                      day.hasConflict ? 'has-conflict' : '',
                    ].filter(Boolean).join(' ');

                    const combinedCount = day.bookings.length + day.gcalItems.length;
                    const showBookings = day.bookings.slice(0, 3);
                    const remainingSlots = Math.max(0, 3 - showBookings.length);
                    const showGcal = day.gcalItems.slice(0, remainingSlots);
                    const overflow = combinedCount - showBookings.length - showGcal.length;

                    return (
                      <div key={day.iso} className={cls} onClick={() => setSelectedDayIso(day.iso)}>
                        <div className="cal-cell-head">
                          <span className="cal-day-num">{day.date.getDate()}</span>
                          <button
                            type="button"
                            className="cal-add-mini"
                            onClick={(e) => { e.stopPropagation(); openNewBooking(day.iso); }}
                            title={`New booking ${day.iso}`}
                            aria-label={`Add booking on ${day.iso}`}
                          >
                            +
                          </button>
                        </div>
                        {showBookings.map((b) => {
                          const isConf = conflictingIds.has(b.id) && isBillable(b.status);
                          const isCanc = !isBillable(b.status);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              className={`cal-event ${isConf ? 'conflict' : ''} ${isCanc ? 'cancelled' : ''}`}
                              onClick={(e) => { e.stopPropagation(); setEditingBk(b); setBkModalOpen(true); }}
                              title={`${b.id} · ${propMap.get(b.propertyId)?.name || b.propertyId} · ${b.roomType} (${b.ota})`}
                            >
                              <span className="cal-event-dot" style={{ background: isConf ? 'var(--danger)' : OTA_COLORS[b.ota] }} />
                              <span className="cal-event-text">{b.guestName || b.id} · {b.roomType}</span>
                            </button>
                          );
                        })}
                        {showGcal.map((ev) => (
                          <div key={ev.id} className="cal-event" title={`Google Calendar: ${ev.summary}`}>
                            <span className="cal-event-dot" style={{ background: '#9b87f5' }} />
                            <span className="cal-event-text">{ev.summary}</span>
                          </div>
                        ))}
                        {overflow > 0 && <span className="cal-more">+{overflow} more</span>}
                        <div className="cal-mobile-dots">
                          {day.bookings.slice(0, 4).map((b) => (
                            <span key={b.id} className="cal-event-dot" style={{ background: conflictingIds.has(b.id) && isBillable(b.status) ? 'var(--danger)' : OTA_COLORS[b.ota] }} />
                          ))}
                          {day.gcalItems.slice(0, 2).map((ev) => (
                            <span key={ev.id} className="cal-event-dot" style={{ background: '#9b87f5' }} />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Mobile Agenda */}
                <div className="cal-mobile-agenda">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <strong style={{ fontSize: 13.5 }}>Events on {formatShortDate(selectedDayIso)}</strong>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openNewBooking(selectedDayIso)}>
                      Add Check-In
                    </button>
                  </div>
                  {(!selectedDayData || (selectedDayData.bookings.length === 0 && selectedDayData.gcalItems.length === 0)) ? (
                    <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)' }}>No stays or calendar events on this date.</p>
                  ) : (
                    <div className="agenda-list">
                      {selectedDayData.bookings.map((b) => (
                        <button key={b.id} type="button" className="agenda-row" onClick={() => { setEditingBk(b); setBkModalOpen(true); }}>
                          <div>
                            <div className="cell-primary">{b.guestName || b.id}</div>
                            <div className="cell-sub">{propMap.get(b.propertyId)?.name || b.propertyId} · {b.roomType} · {b.ota}</div>
                          </div>
                          <span className="mono text-gold" style={{ fontSize: 12 }}>{b.status}</span>
                        </button>
                      ))}
                      {selectedDayData.gcalItems.map((ev) => (
                        <div key={ev.id} className="agenda-row">
                          <div>
                            <div className="cell-primary">{ev.summary}</div>
                            <div className="cell-sub">Google Calendar event</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="split-grid">
                <div className="panel">
                  <div className="panel-header">
                    <div>
                      <h2 className="panel-title">Channel Revenue Mix</h2>
                      <p className="panel-desc">Confirmed and completed bookings in {formatMonthLabel(calYear, calMonth)}</p>
                    </div>
                  </div>
                  <div className="panel-body">
                    {monthOtaMix.entries.length === 0 ? (
                      <div className="empty-state" style={{ padding: '20px 12px' }}>
                        <p>No billable bookings yet for this month. Pull from Google Sheets, add a booking, or load sample data in the Sync tab.</p>
                      </div>
                    ) : (
                      <>
                        <div className="ota-bar-list">
                          {monthOtaMix.entries.map(([ota, info]) => {
                            const pct = monthOtaMix.total > 0 ? Math.round((info.gross / monthOtaMix.total) * 100) : 0;
                            return (
                              <div key={ota} className="ota-bar-row">
                                <div className="ota-bar-meta">
                                  <span className="ota-inline">
                                    <span className="legend-swatch" style={{ background: OTA_COLORS[ota] }} />
                                    {ota} <span className="text-muted">· {info.count} stays</span>
                                  </span>
                                  <span className="mono">{money(info.gross)} <span className="text-muted">({pct}%)</span></span>
                                </div>
                                <div className="ota-track">
                                  <div className="ota-fill" style={{ width: `${pct}%`, background: OTA_COLORS[ota] }} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="divider" />
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                          <span className="text-secondary">Month Total Gross</span>
                          <span className="mono text-gold" style={{ fontWeight: 700 }}>{money(monthOtaMix.total)}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <div>
                      <h2 className="panel-title">Upcoming Check-Ins</h2>
                      <p className="panel-desc">Next active guest arrivals matching filters</p>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActiveTab('bookings')}>Open Ledger</button>
                  </div>
                  <div className="panel-body">
                    {upcomingBookings.length === 0 ? (
                      <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>No upcoming active arrivals.</p>
                    ) : (
                      <div className="agenda-list">
                        {upcomingBookings.map((b) => {
                          const f = getBookingFinancials(b);
                          return (
                            <div key={b.id} className="agenda-row">
                              <div>
                                <div className="cell-primary">
                                  {b.guestName || b.id}{' '}
                                  {conflictingIds.has(b.id) && <span className="status-text status-danger">· Conflict</span>}
                                </div>
                                <div className="cell-sub">{propMap.get(b.propertyId)?.name || b.propertyId} · {b.roomType} · {b.ota}</div>
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <div className="mono" style={{ fontSize: 12.5, fontWeight: 600 }}>{formatShortDate(b.checkIn)}</div>
                                <div className="cell-sub mono">{f.nights}n · {money(f.earnedComm)}</div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* TAB 2: Properties & Onboarding */}
          {activeTab === 'properties' && (
            <section aria-label="Properties and Onboarding">
              <div className="toolbar">
                <div className="search-wrap">
                  <Search size={15} className="search-icon" />
                  <input className="field-input" value={propSearch} onChange={(e) => setPropSearch(e.target.value)} placeholder="Search property ID, hotel, owner, or district..." />
                </div>
                <select className="field-select" value={propStatusFilter} onChange={(e) => setPropStatusFilter(e.target.value)}>
                  <option value="">All Statuses</option>
                  <option value="Live">Live</option>
                  <option value="Onboarding">Onboarding</option>
                  <option value="Paused">Paused</option>
                </select>
                <button type="button" className="btn btn-secondary" onClick={() => { setOnboardingPropId(''); setOnboardingOpen(true); }}>
                  Client Onboarding Form
                </button>
                <button type="button" className="btn btn-primary" onClick={() => { setEditingProp(null); setPropModalOpen(true); }}>
                  Add Property
                </button>
              </div>

              {filteredProps.length === 0 ? (
                <div className="panel">
                  <div className="empty-state">
                    <h3>No properties yet</h3>
                    <p>Add your first hotel or villa, pull from Google Sheets, or open Google Sheets Sync to load optional sample data.</p>
                    <div className="btn-row">
                      <button type="button" className="btn btn-primary" onClick={() => { setEditingProp(null); setPropModalOpen(true); }}>Add Property</button>
                      <button type="button" className="btn btn-secondary" onClick={() => setActiveTab('sync')}>Connect Google Sheet</button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="panel desktop-table-only">
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Property ID</th>
                            <th>Hotel &amp; District</th>
                            <th>Owner &amp; WhatsApp</th>
                            <th>Room Types</th>
                            <th className="num">Comm %</th>
                            <th>OTA Listings</th>
                            <th>Status</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredProps.map((p) => {
                            const stCls = p.status === 'Live' ? 'status-ok' : p.status === 'Onboarding' ? 'status-warn' : 'status-muted';
                            const wa = cleanWaPhone(p.whatsapp);
                            const links = [
                              ['Booking', safeUrl(p.bookingUrl)],
                              ['Agoda', safeUrl(p.agodaUrl)],
                              ['Airbnb', safeUrl(p.airbnbUrl)],
                              ['Expedia', safeUrl(p.expediaUrl)],
                            ].filter(([, u]) => u);
                            return (
                              <tr key={p.id}>
                                <td className="mono cell-primary">{p.id}</td>
                                <td>
                                  <div className="cell-primary">{p.name}</div>
                                  <div className="cell-sub">{p.district}</div>
                                </td>
                                <td>
                                  <div>{p.owner}</div>
                                  <div className="cell-sub mono">
                                    {wa ? <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">{p.whatsapp}</a> : p.whatsapp}
                                  </div>
                                </td>
                                <td style={{ maxWidth: 200, fontSize: 12.5, color: 'var(--text-secondary)' }}>{p.rooms.join(', ')}</td>
                                <td className="num">{p.commissionPct}%</td>
                                <td>
                                  <div className="url-links">
                                    {links.length === 0 ? <span className="text-muted">—</span> : links.map(([lbl, u]) => (
                                      <a key={lbl} href={u} target="_blank" rel="noopener noreferrer">{lbl}</a>
                                    ))}
                                  </div>
                                </td>
                                <td><span className={`status-text ${stCls}`}>{p.status}</span></td>
                                <td>
                                  <div className="actions-cell">
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setOnboardingPropId(p.id); setOnboardingOpen(true); }}>Intake</button>
                                    <button type="button" className="btn-icon" onClick={() => { setEditingProp(p); setPropModalOpen(true); }} aria-label={`Edit ${p.name}`}><Pencil size={15} /></button>
                                    <button type="button" className="btn-icon danger" onClick={() => requestDeleteProperty(p)} aria-label={`Delete ${p.name}`}><Trash2 size={15} /></button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <div className="mobile-cards">
                    {filteredProps.map((p) => {
                      const stCls = p.status === 'Live' ? 'status-ok' : p.status === 'Onboarding' ? 'status-warn' : 'status-muted';
                      return (
                        <article key={p.id} className="m-card">
                          <div className="m-card-head">
                            <div>
                              <div className="cell-primary">{p.name}</div>
                              <div className="cell-sub mono">{p.id} · {p.district}</div>
                            </div>
                            <span className={`status-text ${stCls}`}>{p.status}</span>
                          </div>
                          <div className="m-card-grid">
                            <div><div className="m-kv-label">Owner</div><div className="m-kv-val">{p.owner}</div></div>
                            <div><div className="m-kv-label">Commission</div><div className="m-kv-val mono text-gold">{p.commissionPct}%</div></div>
                            <div style={{ gridColumn: '1 / -1' }}><div className="m-kv-label">Rooms</div><div className="m-kv-val" style={{ fontWeight: 500 }}>{p.rooms.join(', ')}</div></div>
                          </div>
                          <div className="m-card-actions">
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setOnboardingPropId(p.id); setOnboardingOpen(true); }}>Onboarding</button>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setEditingProp(p); setPropModalOpen(true); }}>Edit</button>
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => requestDeleteProperty(p)}>Delete</button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}

              {/* iCal & Google Calendar Mapping */}
              <div className="panel section-gap">
                <div className="panel-header">
                  <div>
                    <h2 className="panel-title">iCal &amp; Google Calendar Room Mapping</h2>
                    <p className="panel-desc">Link each room to a Google Calendar (or create one directly) plus Booking.com and Agoda .ics feeds</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      if (state.properties.length === 0) { toast('Add a property first.', 'warn'); return; }
                      setEditingIcal({ propertyId: state.properties[0].id, roomType: state.properties[0].rooms[0] || '', googleCalId: '', bookingIcsUrl: '', agodaIcsUrl: '' });
                      setIcalModalOpen(true);
                    }}
                  >
                    Add / Update Feed
                  </button>
                </div>
                {allIcalRows.length === 0 ? (
                  <div className="panel-body">
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>Add properties with room types to configure Google Calendar &amp; iCal feeds.</p>
                  </div>
                ) : (
                  <>
                    <div className="table-wrap desktop-table-only">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Property ID</th>
                            <th>Room Type</th>
                            <th>Google Calendar ID</th>
                            <th>Booking.com .ics URL</th>
                            <th>Agoda .ics URL</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {allIcalRows.map((r) => (
                            <tr key={icalKey(r.propertyId, r.roomType)}>
                              <td className="mono cell-primary">{r.propertyId}</td>
                              <td>{r.roomType}</td>
                              <td><CopyCell val={r.googleCalId} label="Google Calendar ID" onCopy={copyText} /></td>
                              <td><CopyCell val={r.bookingIcsUrl} label="Booking.com .ics" onCopy={copyText} /></td>
                              <td><CopyCell val={r.agodaIcsUrl} label="Agoda .ics" onCopy={copyText} /></td>
                              <td style={{ textAlign: 'right' }}>
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditingIcal(r); setIcalModalOpen(true); }}>Edit</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="panel-body mobile-cards">
                      {allIcalRows.map((r) => (
                        <div key={icalKey(r.propertyId, r.roomType)} className="m-card" style={{ background: 'var(--bg-canvas)' }}>
                          <div className="m-card-head">
                            <div>
                              <div className="cell-primary">{r.roomType}</div>
                              <div className="cell-sub mono">{r.propertyId}</div>
                            </div>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditingIcal(r); setIcalModalOpen(true); }}>Edit</button>
                          </div>
                          <CopyCell val={r.googleCalId} label="Google Calendar ID" onCopy={copyText} />
                          <CopyCell val={r.bookingIcsUrl} label="Booking.com .ics" onCopy={copyText} />
                          <CopyCell val={r.agodaIcsUrl} label="Agoda .ics" onCopy={copyText} />
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </section>
          )}

          {/* TAB 3: Bookings Ledger */}
          {activeTab === 'bookings' && (
            <section aria-label="Bookings Ledger">
              <div className="toolbar">
                <div className="search-wrap">
                  <Search size={15} className="search-icon" />
                  <input className="field-input" value={bkSearch} onChange={(e) => setBkSearch(e.target.value)} placeholder="Search booking ID, guest, property, room, or OTA..." />
                </div>
                <select className="field-select" value={bkPropFilter} onChange={(e) => setBkPropFilter(e.target.value)}>
                  <option value="">All Properties</option>
                  {state.properties.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <select className="field-select" value={bkStatusFilter} onChange={(e) => setBkStatusFilter(e.target.value)}>
                  <option value="">All Statuses</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                  <option value="No-Show">No-Show</option>
                </select>
                <select className="field-select" value={bkPayoutFilter} onChange={(e) => setBkPayoutFilter(e.target.value)}>
                  <option value="">All Payouts</option>
                  <option value="Pending">Pending</option>
                  <option value="Invoiced">Invoiced</option>
                  <option value="Paid">Paid</option>
                </select>
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleExportCsv}>Export CSV</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => csvInputRef.current?.click()}>Import CSV</button>
                <button type="button" className="btn btn-primary" onClick={() => openNewBooking(null)}>New Booking</button>
              </div>

              {filteredBookings.length === 0 ? (
                <div className="panel">
                  <div className="empty-state">
                    <h3>No bookings found</h3>
                    <p>Log your first reservation, import a CSV, or pull bookings from your connected Google Sheet.</p>
                    <button type="button" className="btn btn-primary" onClick={() => openNewBooking(null)}>New Booking</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="panel desktop-table-only">
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Booking ID</th>
                            <th>Property &amp; Room</th>
                            <th>Guest &amp; OTA</th>
                            <th>Stay Dates</th>
                            <th className="num">Gross</th>
                            <th className="num">OTA Fee</th>
                            <th className="num">Commission</th>
                            <th>Status</th>
                            <th>Payout</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredBookings.map((b) => {
                            const f = getBookingFinancials(b);
                            const isConf = conflictingIds.has(b.id) && isBillable(b.status);
                            const stCls = b.status === 'Completed' ? 'status-ok' : b.status === 'Confirmed' ? 'status-warn' : 'status-danger';
                            const payCls = b.payoutStatus === 'Paid' ? 'payout-paid' : b.payoutStatus === 'Invoiced' ? 'payout-invoiced' : 'payout-pending';
                            return (
                              <tr key={b.id} className={isConf ? 'row-conflict' : ''}>
                                <td>
                                  <div className="mono cell-primary">{b.id}</div>
                                  {isConf && <div className="status-text status-danger" style={{ fontSize: 11 }}>Overlap conflict</div>}
                                  {b.overrideReason && <div className="cell-sub" title={b.overrideReason}>Override logged</div>}
                                </td>
                                <td>
                                  <div className="cell-primary">{propMap.get(b.propertyId)?.name || b.propertyId}</div>
                                  <div className="cell-sub">{b.roomType}</div>
                                </td>
                                <td>
                                  <div>{b.guestName || 'Guest'}</div>
                                  <div className="cell-sub ota-inline">
                                    <span className="legend-swatch" style={{ background: OTA_COLORS[b.ota] }} />
                                    {b.ota}
                                  </div>
                                </td>
                                <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                                  <div>{b.checkIn} → {b.checkOut}</div>
                                  <div className="cell-sub">{f.nights} nights</div>
                                </td>
                                <td className="num">{money(f.gross)}</td>
                                <td className="num">
                                  <div>{money(f.otaFeeAmt)}</div>
                                  <div className="cell-sub">{f.otaFeePct}%</div>
                                </td>
                                <td className="num">
                                  <div className={isBillable(b.status) ? 'text-gold' : 'text-muted'} style={{ fontWeight: 600 }}>
                                    {money(f.earnedComm)}
                                  </div>
                                  <div className="cell-sub">{isBillable(b.status) ? `${f.commPct}%` : 'Excluded'}</div>
                                </td>
                                <td><span className={`status-text ${stCls}`}>{b.status}</span></td>
                                <td>
                                  <select
                                    className={`inline-select ${payCls}`}
                                    value={b.payoutStatus}
                                    onChange={(e) => handlePayoutChange(b.id, e.target.value as PayoutStatus)}
                                  >
                                    <option value="Pending">Pending</option>
                                    <option value="Invoiced">Invoiced</option>
                                    <option value="Paid">Paid</option>
                                  </select>
                                </td>
                                <td>
                                  <div className="actions-cell">
                                    <button type="button" className="btn-icon" onClick={() => { setEditingBk(b); setBkModalOpen(true); }} aria-label={`Edit ${b.id}`}><Pencil size={15} /></button>
                                    <button type="button" className="btn-icon danger" onClick={() => requestDeleteBooking(b.id)} aria-label={`Delete ${b.id}`}><Trash2 size={15} /></button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <div className="mobile-cards">
                    {filteredBookings.map((b) => {
                      const f = getBookingFinancials(b);
                      const isConf = conflictingIds.has(b.id) && isBillable(b.status);
                      const stCls = b.status === 'Completed' ? 'status-ok' : b.status === 'Confirmed' ? 'status-warn' : 'status-danger';
                      return (
                        <article key={b.id} className={`m-card ${isConf ? 'conflict' : ''}`}>
                          <div className="m-card-head">
                            <div>
                              <div className="cell-primary">{b.guestName || b.id}</div>
                              <div className="cell-sub mono">{b.id} · {b.ota}{isConf ? ' · Overlap!' : ''}</div>
                            </div>
                            <span className={`status-text ${stCls}`}>{b.status}</span>
                          </div>
                          <div className="m-card-grid">
                            <div><div className="m-kv-label">Property</div><div className="m-kv-val">{propMap.get(b.propertyId)?.name || b.propertyId}</div><div className="cell-sub">{b.roomType}</div></div>
                            <div><div className="m-kv-label">Stay ({f.nights}n)</div><div className="m-kv-val mono" style={{ fontSize: 12 }}>{formatShortDate(b.checkIn)} → {formatShortDate(b.checkOut)}</div></div>
                            <div><div className="m-kv-label">Gross</div><div className="m-kv-val mono">{money(f.gross)}</div></div>
                            <div><div className="m-kv-label">Commission</div><div className="m-kv-val mono text-gold">{money(f.earnedComm)}</div></div>
                          </div>
                          <div className="m-card-actions">
                            <select className="inline-select" style={{ flex: 1, minHeight: 40 }} value={b.payoutStatus} onChange={(e) => handlePayoutChange(b.id, e.target.value as PayoutStatus)}>
                              <option value="Pending">Payout: Pending</option>
                              <option value="Invoiced">Payout: Invoiced</option>
                              <option value="Paid">Payout: Paid</option>
                            </select>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setEditingBk(b); setBkModalOpen(true); }}>Edit</button>
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => requestDeleteBooking(b.id)}>Delete</button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
          )}

          {/* TAB 4: Monthly Settlement */}
          {activeTab === 'settlement' && (
            <section aria-label="Monthly Settlement and Invoices">
              <div className="no-print">
                <div className="invoice-controls">
                  <div className="form-field">
                    <label className="form-label">Statement Month</label>
                    <input type="month" className="field-input mono" value={invMonth} onChange={(e) => setInvMonth(e.target.value)} />
                  </div>
                  <div className="form-field">
                    <label className="form-label">Property</label>
                    <select className="field-select" value={invProp} onChange={(e) => setInvProp(e.target.value)}>
                      <option value="">All Properties (Agency Summary)</option>
                      {state.properties.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label className="form-label">Bank / Payment Reference</label>
                    <input
                      className="field-input"
                      value={state.settings.bankRef}
                      onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, bankRef: e.target.value } }))}
                      placeholder="Commercial Bank · Acc 8001234567"
                    />
                  </div>
                  <div className="form-field" style={{ justifyContent: 'flex-end' }}>
                    <label className="checkbox-row" style={{ minHeight: 36 }}>
                      <input type="checkbox" checked={invIncludeConfirmed} onChange={(e) => setInvIncludeConfirmed(e.target.checked)} />
                      <span>Include Confirmed bookings</span>
                    </label>
                  </div>
                </div>
                <div className="btn-row" style={{ marginBottom: 18 }}>
                  <button type="button" className="btn btn-primary" onClick={() => copyText(waInvoiceText, 'WhatsApp invoice copied.')}>Copy WhatsApp Invoice</button>
                  <a className="btn btn-secondary" href={waInvoiceHref} target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>
                  <button type="button" className="btn btn-secondary" onClick={() => window.print()}>Print / Save PDF</button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      const ids = new Set(settlementCtx.rows.map((r) => r.id));
                      setState((prev) => ({
                        ...prev,
                        bookings: prev.bookings.map((b) => (ids.has(b.id) && b.payoutStatus === 'Pending' ? { ...b, payoutStatus: 'Invoiced' } : b)),
                      }));
                      toast('Marked pending listed bookings as Invoiced.', 'ok');
                    }}
                  >
                    Mark Listed Invoiced
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      if (settlementCtx.rows.length === 0) return;
                      setConfirmState({
                        title: 'Mark Bookings Paid',
                        message: `Mark all ${settlementCtx.rows.length} listed bookings (${money(settlementCtx.commission)}) as Paid?`,
                        confirmLabel: 'Mark Paid',
                        onConfirm: () => {
                          const ids = new Set(settlementCtx.rows.map((r) => r.id));
                          setState((prev) => ({
                            ...prev,
                            bookings: prev.bookings.map((b) => (ids.has(b.id) ? { ...b, payoutStatus: 'Paid' } : b)),
                          }));
                          setConfirmState(null);
                          toast('Marked listed bookings as Paid.', 'ok');
                        },
                      });
                    }}
                  >
                    Mark Listed Paid
                  </button>
                </div>
              </div>

              <div className="invoice-paper">
                <div className="invoice-top">
                  <div>
                    <div className="invoice-brand">{state.settings.agencyName}</div>
                    <div className="cell-sub" style={{ marginTop: 4 }}>Monthly OTA Commission Settlement Statement</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="mono cell-primary" style={{ fontSize: 14 }}>{settlementCtx.invCode}</div>
                    <div className="cell-sub">Period: {settlementCtx.monthLabel}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20, marginTop: 18, flexWrap: 'wrap', fontSize: 13 }}>
                  <div>
                    <div className="m-kv-label">Billed To</div>
                    <div className="cell-primary" style={{ fontSize: 15 }}>{settlementCtx.prop ? settlementCtx.prop.name : 'All Portfolio Properties'}</div>
                    <div className="text-secondary">
                      {settlementCtx.prop
                        ? `${settlementCtx.prop.owner} · ${settlementCtx.prop.district} · ${settlementCtx.prop.whatsapp}`
                        : `${state.properties.length} registered properties`}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="m-kv-label">Scope</div>
                    <div style={{ fontWeight: 600 }}>{invIncludeConfirmed ? 'Completed & Confirmed Bookings' : 'Completed Bookings Only'}</div>
                    <div className="cell-sub">Cancelled &amp; No-Show excluded</div>
                  </div>
                </div>
                <div className="invoice-summary-grid">
                  <div className="invoice-stat"><div className="invoice-stat-label">Billable Stays</div><div className="invoice-stat-val">{settlementCtx.rows.length} ({settlementCtx.nights}n)</div></div>
                  <div className="invoice-stat"><div className="invoice-stat-label">Gross Total</div><div className="invoice-stat-val">{money(settlementCtx.gross)}</div></div>
                  <div className="invoice-stat"><div className="invoice-stat-label">OTA Fees</div><div className="invoice-stat-val">{money(settlementCtx.otaFees)}</div></div>
                  <div className="invoice-stat"><div className="invoice-stat-label">Agency Commission Owed</div><div className="invoice-stat-val gold">{money(settlementCtx.commission)}</div></div>
                  <div className="invoice-stat"><div className="invoice-stat-label">Net to Owner</div><div className="invoice-stat-val">{money(settlementCtx.netOwner)}</div></div>
                </div>
                {settlementCtx.rows.length === 0 ? (
                  <div className="empty-state" style={{ padding: '26px 14px' }}>
                    <h3>No billable bookings for {settlementCtx.monthLabel}</h3>
                    <p>Switch month, select All Properties, or include Confirmed bookings.</p>
                  </div>
                ) : (
                  <>
                    <div className="table-wrap desktop-table-only">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Booking ID</th>
                            <th>Dates</th>
                            <th>Property &amp; Room</th>
                            <th>Guest &amp; OTA</th>
                            <th className="num">Gross</th>
                            <th className="num">OTA Fee</th>
                            <th className="num">Comm %</th>
                            <th className="num">Comm Owed</th>
                            <th>Payout</th>
                          </tr>
                        </thead>
                        <tbody>
                          {settlementCtx.rows.map((b) => {
                            const f = getBookingFinancials(b);
                            return (
                              <tr key={b.id}>
                                <td className="mono cell-primary">{b.id}</td>
                                <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{formatShortDate(b.checkIn)} – {formatShortDate(b.checkOut)} ({f.nights}n)</td>
                                <td>{propMap.get(b.propertyId)?.name || b.propertyId}<div className="cell-sub">{b.roomType}</div></td>
                                <td>{b.guestName || 'Guest'}<div className="cell-sub">{b.ota} · {b.status}</div></td>
                                <td className="num">{money(f.gross)}</td>
                                <td className="num">{money(f.otaFeeAmt)}</td>
                                <td className="num">{f.commPct}%</td>
                                <td className="num text-gold" style={{ fontWeight: 700 }}>{money(f.earnedComm)}</td>
                                <td>{b.payoutStatus}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div className="mobile-cards">
                      {settlementCtx.rows.map((b) => {
                        const f = getBookingFinancials(b);
                        return (
                          <div key={b.id} className="m-card" style={{ background: 'var(--bg-canvas)' }}>
                            <div className="m-card-head">
                              <div>
                                <div className="cell-primary mono">{b.id} · {b.guestName || 'Guest'}</div>
                                <div className="cell-sub">{propMap.get(b.propertyId)?.name || b.propertyId} · {b.roomType}</div>
                              </div>
                              <span className={`status-text ${b.payoutStatus === 'Paid' ? 'status-ok' : b.payoutStatus === 'Invoiced' ? 'status-warn' : 'status-muted'}`}>
                                {b.payoutStatus}
                              </span>
                            </div>
                            <div className="m-card-grid">
                              <div><div className="m-kv-label">Stay</div><div className="m-kv-val mono" style={{ fontSize: 12 }}>{formatShortDate(b.checkIn)} – {formatShortDate(b.checkOut)} ({f.nights}n)</div></div>
                              <div><div className="m-kv-label">{b.ota} · Gross</div><div className="m-kv-val mono">{money(f.gross)}</div></div>
                              <div><div className="m-kv-label">OTA Fee</div><div className="m-kv-val mono">{money(f.otaFeeAmt)}</div></div>
                              <div><div className="m-kv-label">Comm ({f.commPct}%)</div><div className="m-kv-val mono text-gold">{money(f.earnedComm)}</div></div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
                <div className="invoice-foot">
                  <div>
                    <div className="m-kv-label">Bank / Payment Reference</div>
                    <div className="mono" style={{ marginTop: 3 }}>{state.settings.bankRef || 'Configure payment reference above'}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="m-kv-label">Terms</div>
                    <div style={{ marginTop: 3 }}>Zero upfront fees — commission applies strictly to confirmed/completed stays.</div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* TAB 5: Google Sheets Direct Sync + Calendar + Apps Script Bridge */}
          {activeTab === 'sync' && (
            <section aria-label="Google Sheets and Calendar Sync">
              <div className="sync-grid">
                {/* Full-Width Firebase Cloud Database Card */}
                <div className="panel sync-full">
                  <div className="panel-header">
                    <div style={{ minWidth: 0 }}>
                      <h2 className="panel-title">Firebase Cloud Database (Firestore)</h2>
                      <p className="panel-desc" style={{ overflowWrap: 'anywhere' }}>
                        {user?.email
                          ? `Private cloud backup for ${user.email}${cloudLastSync ? ` · Last synced ${new Date(cloudLastSync).toLocaleTimeString('en-GB')}` : ''}${cloudStatusMsg ? ` · ${cloudStatusMsg}` : ''}`
                          : 'Sign in with Google to enable cross-device Firebase Firestore sync'}
                      </p>
                    </div>
                    <div className="btn-row">
                      {user ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleLoadFromCloud(false)}
                            disabled={isCloudSyncing}
                          >
                            {isCloudSyncing ? 'Syncing...' : 'Load from Cloud'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={handleSaveAllToCloud}
                            disabled={isCloudSyncing}
                          >
                            {isCloudSyncing ? 'Saving...' : 'Save All to Cloud'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={handleSignIn}
                          disabled={isSigningIn}
                        >
                          {isSigningIn ? 'Connecting...' : 'Sign in with Google'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Left Column: Direct Google Sheets + Google Calendar */}
                <div className="sync-col">
                  {/* Direct Google Sheets & Drive API Card */}
                  <div className="panel">
                    <div className="panel-header">
                      <div style={{ minWidth: 0 }}>
                        <h2 className="panel-title">Direct Google Sheets Sync</h2>
                        <p className="panel-desc" style={{ overflowWrap: 'anywhere' }}>
                          {user?.email
                            ? `Connected as ${user.email} · No Apps Script required`
                            : 'Free Local Mode · Connect Google anytime for direct Sheets & Calendar sync'}
                        </p>
                      </div>
                      {user ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { const t = await ensureActiveToken(); if (t) refreshDriveFiles(t); }} disabled={isLoadingDrive}>
                          {isLoadingDrive ? 'Refreshing...' : 'Refresh Drive'}
                        </button>
                      ) : (
                        <button type="button" className="btn btn-primary btn-sm" onClick={handleSignIn} disabled={isSigningIn}>
                          {isSigningIn ? 'Connecting...' : 'Sign in with Google'}
                        </button>
                      )}
                    </div>
                    <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                      {state.settings.spreadsheetId ? (
                        <div className="connected-sheet-box">
                          <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                            <div className="m-kv-label">Linked Spreadsheet</div>
                            <div className="cell-primary" style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{state.settings.spreadsheetName || state.settings.spreadsheetId}</div>
                            {state.settings.lastSyncedAt && (
                              <div className="cell-sub mono">
                                Last sync: {new Date(state.settings.lastSyncedAt).toLocaleString('en-GB')}
                              </div>
                            )}
                          </div>
                          <div className="btn-row">
                            <a className="btn btn-secondary btn-sm" href={state.settings.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${state.settings.spreadsheetId}/edit`} target="_blank" rel="noopener noreferrer">
                              Open Sheet
                            </a>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={handlePullFromGoogleSheet} disabled={isSyncingSheets}>
                              Pull Data
                            </button>
                            <button type="button" className="btn btn-primary btn-sm" onClick={requestPushToGoogleSheet} disabled={isSyncingSheets}>
                              {isSyncingSheets ? 'Syncing...' : 'Push All Tabs'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="form-hint">No spreadsheet linked yet. Create a new one below or pick an existing file from Google Drive.</div>
                      )}

                      <div className="form-field">
                        <label className="form-label">Create New Linked Spreadsheet</label>
                        <div className="sync-input-row">
                          <input className="field-input" value={newSheetTitle} onChange={(e) => setNewSheetTitle(e.target.value)} />
                          <button type="button" className="btn btn-primary btn-sm" onClick={handleCreateSpreadsheet} disabled={isSyncingSheets}>
                            Create Sheet
                          </button>
                        </div>
                      </div>

                      <div className="form-field">
                        <label className="form-label">Spreadsheets in Your Google Drive ({driveFiles.length})</label>
                        <div className="drive-list">
                          {isLoadingDrive ? (
                            <div className="drive-item"><span className="text-muted">Loading spreadsheets from Google Drive...</span></div>
                          ) : driveFiles.length === 0 ? (
                            <div className="drive-item"><span className="text-muted">No spreadsheets found in Drive yet.</span></div>
                          ) : (
                            driveFiles.map((f) => (
                              <div key={f.id} className={`drive-item ${f.id === state.settings.spreadsheetId ? 'selected' : ''}`}>
                                <div className="drive-item-info">
                                  <div className="drive-item-name">{f.name}</div>
                                  <div className="cell-sub mono">{f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString('en-GB') : f.id.slice(0, 12)}</div>
                                </div>
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleSelectDriveFile(f)}>
                                  {f.id === state.settings.spreadsheetId ? 'Linked' : 'Link'}
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Google Calendar Sync Summary Card */}
                  <div className="panel">
                    <div className="panel-header">
                      <div>
                        <h2 className="panel-title">Google Calendar Sync</h2>
                        <p className="panel-desc">Push active bookings as all-day events or manage room calendars</p>
                      </div>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { const t = await ensureActiveToken(); if (t) refreshCalendars(t); }}>Refresh</button>
                    </div>
                    <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="form-field">
                        <label className="form-label">Target Google Calendar</label>
                        <select className="field-select" value={activeCalendarId} onChange={(e) => setActiveCalendarId(e.target.value)}>
                          <option value="">Select calendar...</option>
                          {googleCalendars.map((c) => (
                            <option key={c.id} value={c.id}>{c.summary}{c.primary ? ' (Primary)' : ''}</option>
                          ))}
                        </select>
                      </div>
                      <div className="btn-row">
                        <button type="button" className="btn btn-primary btn-sm" onClick={requestSyncBookingsToCalendar} disabled={!activeCalendarId || isSyncingCal}>
                          {isSyncingCal ? 'Syncing...' : 'Sync Active Bookings'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={async () => {
                            const created = await handleCreateGoogleCalendar('OTA Master Bookings', 'Synced by OTA Commission & Booking Control Hub');
                            if (created?.id) setActiveCalendarId(created.id);
                          }}
                          disabled={isCreatingCal}
                        >
                          {isCreatingCal ? 'Creating...' : 'Create Master Calendar'}
                        </button>
                        <a className="btn btn-ghost btn-sm" href="https://calendar.google.com" target="_blank" rel="noopener noreferrer">Open Google Calendar</a>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column: Agency Settings & Backups + Sync Activity Log */}
                <div className="sync-col">
                  {/* Workspace Settings & Data Tools */}
                  <div className="panel">
                    <div className="panel-header">
                      <h2 className="panel-title">Agency Settings &amp; Backups</h2>
                    </div>
                    <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div className="form-grid">
                        <div className="form-field full">
                          <label className="form-label">Agency Name</label>
                          <input
                            className="field-input"
                            value={state.settings.agencyName}
                            onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, agencyName: e.target.value } }))}
                          />
                        </div>
                        <div className="form-field">
                          <label className="form-label">1 USD in LKR</label>
                          <input
                            type="number"
                            className="field-input mono"
                            value={state.settings.rates.USD}
                            onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, rates: { ...prev.settings.rates, USD: Number(e.target.value) || 298 } } }))}
                          />
                        </div>
                        <div className="form-field">
                          <label className="form-label">1 EUR in LKR</label>
                          <input
                            type="number"
                            className="field-input mono"
                            value={state.settings.rates.EUR}
                            onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, rates: { ...prev.settings.rates, EUR: Number(e.target.value) || 322 } } }))}
                          />
                        </div>
                      </div>
                      <div className="btn-row">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportJson}>Export JSON</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => jsonInputRef.current?.click()}>Restore JSON</button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            const sample = buildSampleData();
                            setState((prev) => ({ ...prev, ...sample }));
                            addLog('info', 'Loaded Sri Lankan hospitality sample portfolio (Buttala, Kandy, Ella).');
                            toast('Sample portfolio loaded.', 'ok');
                          }}
                        >
                          Load Sample Data
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() =>
                            setConfirmState({
                              title: 'Clear Local Workspace?',
                              message: 'This clears local properties, bookings, and iCal links from this browser (your Google Sheet is not modified).',
                              confirmLabel: 'Clear Local Data',
                              danger: true,
                              onConfirm: () => {
                                setState(buildEmptyState());
                                setConfirmState(null);
                                toast('Local data cleared.', 'ok');
                              },
                            })
                          }
                        >
                          Clear Local Data
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Full Sync Activity Log */}
                  <div className="panel">
                    <div className="panel-header">
                      <div>
                        <h2 className="panel-title">Sync Activity Log ({state.syncLog.length})</h2>
                        <p className="panel-desc">Real-time record of Sheets, Drive, and Calendar operations</p>
                      </div>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setState((prev) => ({ ...prev, syncLog: [] }))}>Clear Log</button>
                    </div>
                    <div className="panel-body">
                      <div className="log-list">
                        {state.syncLog.length === 0 ? (
                          <div className="log-row"><span className="text-muted">No sync activity yet.</span></div>
                        ) : (
                          state.syncLog.map((entry, idx) => (
                            <div key={`${entry.time}-${idx}`} className="log-row">
                              <span className="log-time">{new Date(entry.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                              <span style={{ color: entry.level === 'error' ? '#f3847d' : entry.level === 'ok' ? '#54c489' : entry.level === 'warn' ? 'var(--accent)' : 'var(--text-secondary)' }}>
                                {entry.message}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Full-Width Optional Apps Script Webhook Bridge & Complete Script Template */}
                <div className="panel sync-full">
                  <div className="panel-header">
                    <div>
                      <h2 className="panel-title">Apps Script Webhook Bridge (Optional)</h2>
                      <p className="panel-desc">For external web apps or sharing without Google sign-in — full template shown below</p>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => copyText(GAS_TEMPLATE, 'Apps Script template copied.')}>Copy Script</button>
                  </div>
                  <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div className="form-grid">
                      <div className="form-field">
                        <label className="form-label">Apps Script Web App URL</label>
                        <div className="sync-input-row">
                          <input
                            type="url"
                            className="field-input mono"
                            value={state.settings.syncUrl}
                            onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, syncUrl: e.target.value } }))}
                            placeholder="https://script.google.com/macros/s/.../exec"
                          />
                          {safeUrl(state.settings.syncUrl) && (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(state.settings.syncUrl, 'Apps Script URL copied.')}>
                              Copy URL
                            </button>
                          )}
                          <a className="btn btn-secondary btn-sm" href={safeUrl(state.settings.syncUrl) || 'https://script.google.com/home'} target="_blank" rel="noopener noreferrer">
                            {safeUrl(state.settings.syncUrl) ? 'Open Link' : 'Apps Script'}
                          </a>
                        </div>
                      </div>
                      <div className="form-field">
                        <label className="form-label">Secret Token</label>
                        <div className="sync-input-row">
                          <input
                            type={showToken ? 'text' : 'password'}
                            className="field-input mono"
                            value={state.settings.syncToken}
                            onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, syncToken: e.target.value } }))}
                          />
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowToken((s) => !s)}>{showToken ? 'Hide' : 'Show'}</button>
                        </div>
                      </div>
                    </div>
                    <div className="btn-row">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleAppsScriptPush}>Push Webhook</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={handleAppsScriptPull}>Pull Webhook</button>
                      <a className="btn btn-ghost btn-sm" href="https://sheets.new" target="_blank" rel="noopener noreferrer">New Sheet</a>
                      <a className="btn btn-ghost btn-sm" href="https://script.google.com/home" target="_blank" rel="noopener noreferrer">Open Apps Script</a>
                    </div>
                    <div className="form-field">
                      <label className="form-label">Complete Google Apps Script Template (doGet / doPost)</label>
                      <pre className="code-box">{GAS_TEMPLATE}</pre>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="bottom-nav no-print" aria-label="Mobile Navigation">
        <button type="button" className={`bnav-btn ${activeTab === 'overview' ? 'active' : ''}`} onClick={() => setActiveTab('overview')}>
          <Calendar size={19} />
          <span>Calendar</span>
          {conflictPairs.length > 0 && <span className="bnav-alert">{conflictPairs.length}</span>}
        </button>
        <button type="button" className={`bnav-btn ${activeTab === 'properties' ? 'active' : ''}`} onClick={() => setActiveTab('properties')}>
          <Building2 size={19} />
          <span>Properties</span>
        </button>
        <button type="button" className={`bnav-btn ${activeTab === 'bookings' ? 'active' : ''}`} onClick={() => setActiveTab('bookings')}>
          <FileText size={19} />
          <span>Ledger</span>
        </button>
        <button type="button" className={`bnav-btn ${activeTab === 'settlement' ? 'active' : ''}`} onClick={() => setActiveTab('settlement')}>
          <CreditCard size={19} />
          <span>Invoice</span>
        </button>
        <button type="button" className={`bnav-btn ${activeTab === 'sync' ? 'active' : ''}`} onClick={() => setActiveTab('sync')}>
          <FileSpreadsheet size={19} />
          <span>Sync</span>
        </button>
      </nav>

      {/* Hidden File Inputs */}
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportCsvFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportJsonFile(f);
          e.target.value = '';
        }}
      />

      {/* Modals */}
      <PropertyModal
        open={propModalOpen}
        initial={editingProp}
        existingIds={state.properties.map((p) => p.id)}
        suggestedId={suggestPropId}
        onSave={handleSaveProperty}
        onClose={() => setPropModalOpen(false)}
      />
      <BookingModal
        open={bkModalOpen}
        initial={editingBk}
        prefillCheckIn={prefillCheckIn}
        defaultPropertyId={ovProp}
        properties={state.properties}
        allBookings={state.bookings}
        suggestedId={suggestBkId}
        currency={state.settings.currency}
        rates={state.settings.rates}
        onSave={handleSaveBooking}
        onDelete={requestDeleteBooking}
        onClose={() => setBkModalOpen(false)}
      />
      <OnboardingModal
        open={onboardingOpen}
        initialPropertyId={onboardingPropId}
        properties={state.properties}
        agencyName={state.settings.agencyName}
        onCopy={(t) => copyText(t, 'WhatsApp onboarding message copied.')}
        onClose={() => setOnboardingOpen(false)}
      />
      <IcalModal
        open={icalModalOpen}
        initial={editingIcal}
        properties={state.properties}
        googleCalendars={googleCalendars}
        onCreateCalendar={handleCreateGoogleCalendar}
        isCreatingCal={isCreatingCal}
        onSave={handleSaveIcal}
        onClose={() => setIcalModalOpen(false)}
      />
      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        danger={confirmState?.danger}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      {/* Toasts */}
      <div className="toast-region" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>{t.message}</div>
        ))}
      </div>
    </div>
  );
}

function CopyCell({ val, label, onCopy }: { val: string; label: string; onCopy: (t: string, m: string) => void }) {
  if (!val) return <span className="text-muted" style={{ fontSize: 12 }}>Not set</span>;
  return (
    <div className="copy-row">
      <span className="copy-val" title={val}>{val}</span>
      <button type="button" className="btn-icon" onClick={() => onCopy(val, `${label} copied.`)} aria-label={`Copy ${label}`}>
        <Copy size={13} />
      </button>
    </div>
  );
}
