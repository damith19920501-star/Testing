import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  BookingRecord,
  BookingStatus,
  CurrencyCode,
  DEFAULT_OTA_FEES,
  IcalRecord,
  ONBOARDING_CHECKLIST_ITEMS,
  OTA_SOURCES,
  OtaSource,
  PayoutStatus,
  PropertyRecord,
  PropertyStatus,
} from '../types';
import {
  addDaysIso,
  buildOnboardingMessage,
  cleanWaPhone,
  detectConflictsForCandidate,
  formatMoney,
  formatShortDate,
  getBookingFinancials,
  isBillable,
  toIsoDate,
} from '../utils';
import { GoogleCalendarSummary } from '../calendarApi';

/* ---------- Confirm Modal ---------- */
export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" role="alertdialog" aria-modal="true" onClick={onCancel}>
      <div className="modal modal-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">{title}</h2>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13.5, lineHeight: 1.6 }}>
            {message}
          </p>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Property Modal ---------- */
export function PropertyModal({
  open,
  initial,
  existingIds,
  suggestedId,
  onSave,
  onClose,
}: {
  open: boolean;
  initial: PropertyRecord | null;
  existingIds: string[];
  suggestedId: string;
  onSave: (record: PropertyRecord, originalId: string | null) => void;
  onClose: () => void;
}) {
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('');
  const [whatsapp, setWhatsapp] = useState('+94');
  const [district, setDistrict] = useState('');
  const [roomsText, setRoomsText] = useState('');
  const [commissionPct, setCommissionPct] = useState('15');
  const [status, setStatus] = useState<PropertyStatus>('Onboarding');
  const [bookingUrl, setBookingUrl] = useState('');
  const [agodaUrl, setAgodaUrl] = useState('');
  const [airbnbUrl, setAirbnbUrl] = useState('');
  const [expediaUrl, setExpediaUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setId(initial ? initial.id : suggestedId);
    setName(initial ? initial.name : '');
    setOwner(initial ? initial.owner : '');
    setWhatsapp(initial ? initial.whatsapp : '+94');
    setDistrict(initial ? initial.district : '');
    setRoomsText(initial ? initial.rooms.join(', ') : '');
    setCommissionPct(String(initial ? initial.commissionPct : 15));
    setStatus(initial ? initial.status : 'Onboarding');
    setBookingUrl(initial?.bookingUrl || '');
    setAgodaUrl(initial?.agodaUrl || '');
    setAirbnbUrl(initial?.airbnbUrl || '');
    setExpediaUrl(initial?.expediaUrl || '');
    setNotes(initial?.notes || '');
  }, [open, initial, suggestedId]);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = id.trim().toUpperCase();
    const rooms = roomsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!cleanId || !name.trim() || !owner.trim() || !district.trim() || rooms.length === 0) {
      setError('Please fill in Property ID, Hotel Name, Owner, District, and at least one Room Type.');
      return;
    }
    if (cleanId !== (initial?.id || '') && existingIds.includes(cleanId)) {
      setError(`Property ID ${cleanId} already exists.`);
      return;
    }
    onSave(
      {
        id: cleanId,
        name: name.trim(),
        owner: owner.trim(),
        whatsapp: whatsapp.trim(),
        district: district.trim(),
        rooms,
        commissionPct: Math.max(0, Math.min(60, Number(commissionPct) || 0)),
        status,
        bookingUrl: bookingUrl.trim(),
        agodaUrl: agodaUrl.trim(),
        airbnbUrl: airbnbUrl.trim(),
        expediaUrl: expediaUrl.trim(),
        notes: notes.trim(),
      },
      initial?.id || null
    );
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">{initial ? 'Edit Property' : 'Add Property'}</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <form id="prop-form" className="modal-body" onSubmit={submit}>
          {error && <div className="inline-warning" style={{ marginBottom: 14 }}>{error}</div>}
          <div className="form-grid">
            <div className="form-field">
              <label className="form-label">Property ID *</label>
              <input className="field-input mono" value={id} onChange={(e) => setId(e.target.value)} placeholder="PROP-BT01" />
            </div>
            <div className="form-field">
              <label className="form-label">Status</label>
              <select className="field-select" value={status} onChange={(e) => setStatus(e.target.value as PropertyStatus)}>
                <option value="Onboarding">Onboarding</option>
                <option value="Live">Live</option>
                <option value="Paused">Paused</option>
              </select>
            </div>
            <div className="form-field full">
              <label className="form-label">Hotel / Villa Name *</label>
              <input className="field-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ruhunu Sanctuary Villa" />
            </div>
            <div className="form-field">
              <label className="form-label">Owner Name *</label>
              <input className="field-input" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Kasun Perera" />
            </div>
            <div className="form-field">
              <label className="form-label">WhatsApp Number *</label>
              <input className="field-input mono" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="+94771234567" />
            </div>
            <div className="form-field">
              <label className="form-label">District / Location *</label>
              <input className="field-input" value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="Buttala, Monaragala" />
            </div>
            <div className="form-field">
              <label className="form-label">Agency Commission % *</label>
              <input type="number" step="0.5" min="0" max="60" className="field-input mono" value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} />
            </div>
            <div className="form-field full">
              <label className="form-label">Room Types (comma-separated) *</label>
              <input className="field-input" value={roomsText} onChange={(e) => setRoomsText(e.target.value)} placeholder="Deluxe Cabana, Family Villa" />
            </div>
            <div className="form-field">
              <label className="form-label">Booking.com URL</label>
              <input type="url" className="field-input" value={bookingUrl} onChange={(e) => setBookingUrl(e.target.value)} placeholder="https://www.booking.com/..." />
            </div>
            <div className="form-field">
              <label className="form-label">Agoda URL</label>
              <input type="url" className="field-input" value={agodaUrl} onChange={(e) => setAgodaUrl(e.target.value)} placeholder="https://www.agoda.com/..." />
            </div>
            <div className="form-field">
              <label className="form-label">Airbnb URL</label>
              <input type="url" className="field-input" value={airbnbUrl} onChange={(e) => setAirbnbUrl(e.target.value)} placeholder="https://www.airbnb.com/..." />
            </div>
            <div className="form-field">
              <label className="form-label">Expedia URL</label>
              <input type="url" className="field-input" value={expediaUrl} onChange={(e) => setExpediaUrl(e.target.value)} placeholder="https://www.expedia.com/..." />
            </div>
            <div className="form-field full">
              <label className="form-label">Notes</label>
              <textarea className="field-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Check-in time, payout preferences..." />
            </div>
          </div>
        </form>
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" form="prop-form" className="btn btn-primary">Save Property</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Booking Modal ---------- */
export function BookingModal({
  open,
  initial,
  prefillCheckIn,
  defaultPropertyId,
  properties,
  allBookings,
  suggestedId,
  currency,
  rates,
  onSave,
  onDelete,
  onClose,
}: {
  open: boolean;
  initial: BookingRecord | null;
  prefillCheckIn: string | null;
  defaultPropertyId: string;
  properties: PropertyRecord[];
  allBookings: BookingRecord[];
  suggestedId: string;
  currency: CurrencyCode;
  rates: { USD: number; EUR: number };
  onSave: (record: BookingRecord, originalId: string | null) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [id, setId] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [roomType, setRoomType] = useState('');
  const [guestName, setGuestName] = useState('');
  const [ota, setOta] = useState<OtaSource>('Booking.com');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [grossLkr, setGrossLkr] = useState('');
  const [otaFeePct, setOtaFeePct] = useState('15');
  const [commissionPct, setCommissionPct] = useState('15');
  const [status, setStatus] = useState<BookingStatus>('Confirmed');
  const [payoutStatus, setPayoutStatus] = useState<PayoutStatus>('Pending');
  const [overrideCheck, setOverrideCheck] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    const chosenPropId = initial?.propertyId || defaultPropertyId || properties[0]?.id || '';
    const propObj = properties.find((p) => p.id === chosenPropId);
    const baseDate = prefillCheckIn || toIsoDate(new Date());

    setId(initial ? initial.id : suggestedId);
    setPropertyId(chosenPropId);
    setRoomType(initial ? initial.roomType : propObj?.rooms[0] || 'Standard Room');
    setGuestName(initial?.guestName || '');
    setOta(initial ? initial.ota : 'Booking.com');
    setCheckIn(initial ? initial.checkIn : baseDate);
    setCheckOut(initial ? initial.checkOut : addDaysIso(baseDate, 2));
    setGrossLkr(initial ? String(initial.grossLkr) : '');
    setOtaFeePct(String(initial ? initial.otaFeePct : DEFAULT_OTA_FEES['Booking.com']));
    setCommissionPct(String(initial ? initial.commissionPct : propObj?.commissionPct ?? 15));
    setStatus(initial ? initial.status : 'Confirmed');
    setPayoutStatus(initial ? initial.payoutStatus : 'Pending');
    setOverrideCheck(Boolean(initial?.overrideReason));
    setOverrideReason(initial?.overrideReason || '');
    setNotes(initial?.notes || '');
  }, [open, initial, prefillCheckIn, defaultPropertyId, properties, suggestedId]);

  if (!open) return null;

  const selectedProp = properties.find((p) => p.id === propertyId);
  const rooms = [...(selectedProp?.rooms || [])];
  if (roomType && !rooms.includes(roomType)) rooms.push(roomType);
  if (rooms.length === 0) rooms.push('Standard Room');

  const candidate = {
    propertyId,
    roomType,
    checkIn,
    checkOut,
    grossLkr: Number(grossLkr) || 0,
    otaFeePct: Number(otaFeePct) || 0,
    commissionPct: Number(commissionPct) || 0,
    status,
  };
  const fin = getBookingFinancials(candidate);
  const conflicts = detectConflictsForCandidate(allBookings, candidate, initial?.id || id.trim().toUpperCase());

  const handlePropChange = (newId: string) => {
    setPropertyId(newId);
    const p = properties.find((x) => x.id === newId);
    if (p) {
      setRoomType(p.rooms[0] || 'Standard Room');
      setCommissionPct(String(p.commissionPct));
    }
  };

  const handleOtaChange = (newOta: OtaSource) => {
    setOta(newOta);
    setOtaFeePct(String(DEFAULT_OTA_FEES[newOta]));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = id.trim().toUpperCase();
    if (!cleanId || !checkIn || !checkOut) {
      setError('Booking ID, Check-In, and Check-Out dates are required.');
      return;
    }
    if (fin.nights < 1) {
      setError('Check-Out date must be after Check-In date.');
      return;
    }
    if (cleanId !== (initial?.id || '') && allBookings.some((b) => b.id === cleanId)) {
      setError(`Booking ID ${cleanId} already exists.`);
      return;
    }
    if (conflicts.length > 0 && (!overrideCheck || !overrideReason.trim())) {
      setError('Overlapping booking detected on this room. Adjust dates or check Override with a reason.');
      return;
    }
    onSave(
      {
        id: cleanId,
        propertyId,
        roomType,
        guestName: guestName.trim(),
        ota,
        checkIn,
        checkOut,
        grossLkr: Math.max(0, Number(grossLkr) || 0),
        otaFeePct: Math.max(0, Math.min(50, Number(otaFeePct) || 0)),
        commissionPct: Math.max(0, Math.min(60, Number(commissionPct) || 0)),
        status,
        payoutStatus,
        overrideReason: conflicts.length > 0 ? overrideReason.trim() : '',
        notes: notes.trim(),
      },
      initial?.id || null
    );
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">{initial ? `Edit Booking ${initial.id}` : 'New Booking'}</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <form id="bk-form" className="modal-body" onSubmit={submit}>
          {error && <div className="inline-warning" style={{ marginBottom: 14 }}>{error}</div>}
          <div className="form-grid">
            <div className="form-field">
              <label className="form-label">Booking ID *</label>
              <input className="field-input mono" value={id} onChange={(e) => setId(e.target.value)} placeholder="BK-1015" />
            </div>
            <div className="form-field">
              <label className="form-label">OTA Source *</label>
              <select className="field-select" value={ota} onChange={(e) => handleOtaChange(e.target.value as OtaSource)}>
                {OTA_SOURCES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Property *</label>
              <select className="field-select" value={propertyId} onChange={(e) => handlePropChange(e.target.value)}>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Room Type *</label>
              <select className="field-select" value={roomType} onChange={(e) => setRoomType(e.target.value)}>
                {rooms.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div className="form-field full">
              <label className="form-label">Guest Name</label>
              <input className="field-input" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Sophie & Thomas Muller" />
            </div>
            <div className="form-field">
              <label className="form-label">Check-In *</label>
              <input type="date" className="field-input mono" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
            </div>
            <div className="form-field">
              <label className="form-label">Check-Out *</label>
              <input type="date" className="field-input mono" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
            </div>
            <div className="form-field">
              <label className="form-label">Gross Amount (LKR base) *</label>
              <input type="number" min="0" className="field-input mono" value={grossLkr} onChange={(e) => setGrossLkr(e.target.value)} placeholder="85000" />
            </div>
            <div className="form-field">
              <label className="form-label">OTA Fee %</label>
              <input type="number" step="0.5" min="0" max="50" className="field-input mono" value={otaFeePct} onChange={(e) => setOtaFeePct(e.target.value)} />
            </div>
            <div className="form-field">
              <label className="form-label">Agency Commission %</label>
              <input type="number" step="0.5" min="0" max="60" className="field-input mono" value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} />
            </div>
            <div className="form-field">
              <label className="form-label">Booking Status</label>
              <select className="field-select" value={status} onChange={(e) => setStatus(e.target.value as BookingStatus)}>
                <option value="Confirmed">Confirmed</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
                <option value="No-Show">No-Show</option>
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Payout Status</label>
              <select className="field-select" value={payoutStatus} onChange={(e) => setPayoutStatus(e.target.value as PayoutStatus)}>
                <option value="Pending">Pending</option>
                <option value="Invoiced">Invoiced</option>
                <option value="Paid">Paid</option>
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Notes</label>
              <input className="field-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Late arrival, airport pickup..." />
            </div>
            <div className="form-field full">
              <div className="calc-strip">
                <div className="calc-cell">
                  <div className="calc-cell-label">Nights</div>
                  <div className="calc-cell-val">{fin.nights}</div>
                </div>
                <div className="calc-cell">
                  <div className="calc-cell-label">OTA Fee</div>
                  <div className="calc-cell-val">{formatMoney(fin.otaFeeAmt, currency, rates)}</div>
                </div>
                <div className="calc-cell">
                  <div className="calc-cell-label">Agency Comm</div>
                  <div className="calc-cell-val text-gold">
                    {isBillable(status) ? formatMoney(fin.earnedComm, currency, rates) : 'Excluded'}
                  </div>
                </div>
                <div className="calc-cell">
                  <div className="calc-cell-label">Net to Owner</div>
                  <div className="calc-cell-val">{formatMoney(fin.netOwner, currency, rates)}</div>
                </div>
              </div>
            </div>
            {conflicts.length > 0 && (
              <div className="form-field full">
                <div className="inline-warning">
                  <strong>
                    Date overlap detected with:{' '}
                    {conflicts.map((c) => `${c.id} (${c.ota}, ${formatShortDate(c.checkIn)}–${formatShortDate(c.checkOut)})`).join(', ')}
                  </strong>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={overrideCheck} onChange={(e) => setOverrideCheck(e.target.checked)} />
                    <span>Override conflict warning and save anyway</span>
                  </label>
                  <input
                    className="field-input"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Required reason (e.g. Guest moved to spare villa)"
                  />
                </div>
              </div>
            )}
          </div>
        </form>
        <div className="modal-foot">
          {initial && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              style={{ marginRight: 'auto' }}
              onClick={() => onDelete(initial.id)}
            >
              Delete
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" form="bk-form" className="btn btn-primary">Save Booking</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Onboarding Modal ---------- */
export function OnboardingModal({
  open,
  initialPropertyId,
  properties,
  agencyName,
  onCopy,
  onClose,
}: {
  open: boolean;
  initialPropertyId: string;
  properties: PropertyRecord[];
  agencyName: string;
  onCopy: (text: string) => void;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const [hotel, setHotel] = useState('');
  const [owner, setOwner] = useState('');
  const [whatsapp, setWhatsapp] = useState('+94');
  const [district, setDistrict] = useState('');
  const [commPct, setCommPct] = useState('15');
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    setSelectedId(initialPropertyId);
    const p = properties.find((x) => x.id === initialPropertyId);
    setHotel(p?.name || '');
    setOwner(p?.owner || '');
    setWhatsapp(p?.whatsapp || '+94');
    setDistrict(p?.district || '');
    setCommPct(String(p?.commissionPct ?? 15));
  }, [open, initialPropertyId, properties]);

  if (!open) return null;

  const msg = buildOnboardingMessage({ agencyName, hotel, owner, district, commPct, checked });
  const doneCount = ONBOARDING_CHECKLIST_ITEMS.filter((i) => checked[i.id]).length;
  const phone = cleanWaPhone(whatsapp);
  const waHref = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">Client Onboarding Checklist</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="form-grid" style={{ marginBottom: 16 }}>
            <div className="form-field">
              <label className="form-label">Prefill from Property</label>
              <select
                className="field-select"
                value={selectedId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedId(id);
                  const p = properties.find((x) => x.id === id);
                  setHotel(p?.name || '');
                  setOwner(p?.owner || '');
                  setWhatsapp(p?.whatsapp || '+94');
                  setDistrict(p?.district || '');
                  setCommPct(String(p?.commissionPct ?? 15));
                }}
              >
                <option value="">New Client (Blank Form)</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Hotel / Villa Name</label>
              <input className="field-input" value={hotel} onChange={(e) => setHotel(e.target.value)} />
            </div>
            <div className="form-field">
              <label className="form-label">Owner Name</label>
              <input className="field-input" value={owner} onChange={(e) => setOwner(e.target.value)} />
            </div>
            <div className="form-field">
              <label className="form-label">Owner WhatsApp</label>
              <input className="field-input mono" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
            </div>
            <div className="form-field">
              <label className="form-label">District</label>
              <input className="field-input" value={district} onChange={(e) => setDistrict(e.target.value)} />
            </div>
            <div className="form-field">
              <label className="form-label">Agreed Commission %</label>
              <input type="number" className="field-input mono" value={commPct} onChange={(e) => setCommPct(e.target.value)} />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span className="form-label">Zero-Upfront Intake Checklist</span>
            <span className="mono text-gold" style={{ fontSize: 12 }}>
              {doneCount} / {ONBOARDING_CHECKLIST_ITEMS.length} received
            </span>
          </div>
          <div className="checklist">
            {ONBOARDING_CHECKLIST_ITEMS.map((item) => (
              <label key={item.id} className="check-item">
                <input
                  type="checkbox"
                  checked={Boolean(checked[item.id])}
                  onChange={(e) => setChecked((prev) => ({ ...prev, [item.id]: e.target.checked }))}
                />
                <span style={{ fontSize: 13 }}>{item.label}</span>
              </label>
            ))}
          </div>

          <div className="form-field" style={{ marginTop: 16 }}>
            <label className="form-label">WhatsApp Onboarding Message</label>
            <textarea className="field-textarea mono" style={{ minHeight: 160, fontSize: 12 }} value={msg} readOnly />
          </div>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
          <a className="btn btn-secondary" href={waHref} target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>
          <button type="button" className="btn btn-primary" onClick={() => onCopy(msg)}>Copy WhatsApp Message</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- iCal Modal (with Google Calendar Picker & Create) ---------- */
export function IcalModal({
  open,
  initial,
  properties,
  googleCalendars,
  onCreateCalendar,
  isCreatingCal,
  onSave,
  onClose,
}: {
  open: boolean;
  initial: IcalRecord | null;
  properties: PropertyRecord[];
  googleCalendars: GoogleCalendarSummary[];
  onCreateCalendar: (summary: string, desc: string) => Promise<GoogleCalendarSummary | null>;
  isCreatingCal: boolean;
  onSave: (record: IcalRecord) => void;
  onClose: () => void;
}) {
  const [propertyId, setPropertyId] = useState('');
  const [roomType, setRoomType] = useState('');
  const [googleCalId, setGoogleCalId] = useState('');
  const [bookingIcsUrl, setBookingIcsUrl] = useState('');
  const [agodaIcsUrl, setAgodaIcsUrl] = useState('');

  useEffect(() => {
    if (!open) return;
    setPropertyId(initial?.propertyId || properties[0]?.id || '');
    setRoomType(initial?.roomType || properties[0]?.rooms[0] || '');
    setGoogleCalId(initial?.googleCalId || '');
    setBookingIcsUrl(initial?.bookingIcsUrl || '');
    setAgodaIcsUrl(initial?.agodaIcsUrl || '');
  }, [open, initial, properties]);

  if (!open) return null;

  const prop = properties.find((p) => p.id === propertyId);

  const handleCreate = async () => {
    const label = `${prop?.name || propertyId} - ${roomType || 'Room'}`;
    const created = await onCreateCalendar(label, `OTA Control Hub calendar for ${label}`);
    if (created?.id) setGoogleCalId(created.id);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">iCal &amp; Google Calendar Mapping</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <form
          id="ical-form"
          className="modal-body"
          onSubmit={(e) => {
            e.preventDefault();
            if (!propertyId || !roomType.trim()) return;
            onSave({
              propertyId,
              roomType: roomType.trim(),
              googleCalId: googleCalId.trim(),
              bookingIcsUrl: bookingIcsUrl.trim(),
              agodaIcsUrl: agodaIcsUrl.trim(),
            });
          }}
        >
          <div className="form-grid">
            <div className="form-field">
              <label className="form-label">Property *</label>
              <select className="field-select" value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Room Type *</label>
              <input className="field-input" value={roomType} onChange={(e) => setRoomType(e.target.value)} placeholder="Deluxe Cabana" />
            </div>
            <div className="form-field full">
              <label className="form-label">Select Existing Google Calendar</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select
                  className="field-select"
                  style={{ flex: 1, minWidth: 200 }}
                  value={googleCalendars.some((c) => c.id === googleCalId) ? googleCalId : ''}
                  onChange={(e) => setGoogleCalId(e.target.value)}
                >
                  <option value="">— Pick from your Google Calendars —</option>
                  {googleCalendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.summary}{c.primary ? ' (Primary)' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCreate}
                  disabled={isCreatingCal}
                >
                  {isCreatingCal ? 'Creating...' : 'Create Room Calendar'}
                </button>
              </div>
            </div>
            <div className="form-field full">
              <label className="form-label">Google Calendar ID</label>
              <input className="field-input mono" value={googleCalId} onChange={(e) => setGoogleCalId(e.target.value)} placeholder="c_abc123@group.calendar.google.com" />
            </div>
            <div className="form-field full">
              <label className="form-label">Booking.com .ics Export URL</label>
              <input type="url" className="field-input mono" value={bookingIcsUrl} onChange={(e) => setBookingIcsUrl(e.target.value)} placeholder="https://admin.booking.com/..." />
            </div>
            <div className="form-field full">
              <label className="form-label">Agoda .ics Export URL</label>
              <input type="url" className="field-input mono" value={agodaIcsUrl} onChange={(e) => setAgodaIcsUrl(e.target.value)} placeholder="https://ycs.agoda.com/..." />
            </div>
          </div>
        </form>
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" form="ical-form" className="btn btn-primary">Save Mapping</button>
        </div>
      </div>
    </div>
  );
}
