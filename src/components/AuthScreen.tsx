import { CalendarCheck2 } from 'lucide-react';

interface AuthScreenProps {
  onSignIn: () => void;
  onContinueLocal: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export function AuthScreen({ onSignIn, onContinueLocal, isSigningIn, notice }: AuthScreenProps) {
  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="brand-mark" aria-hidden="true">
            <CalendarCheck2 size={17} strokeWidth={2.2} />
          </span>
          <span className="brand-name" style={{ fontSize: 16 }}>
            OTA Commission &amp; Booking Control Hub
          </span>
        </div>

        <div>
          <h1 className="auth-title">Use your free Google account or run locally</h1>
          <p className="auth-desc" style={{ marginTop: 8 }}>
            No Google One or paid Google Workspace subscription required. Sign in with any free Gmail account for Sheets &amp; Calendar sync, or continue locally in your browser.
          </p>
        </div>

        <ul className="auth-list">
          <li>
            <strong style={{ color: 'var(--text-primary)' }}>Google Sheets &amp; Drive:</strong>{' '}
            Create, browse, pull, and update your Properties, Bookings, and iCal_Links spreadsheets.
          </li>
          <li>
            <strong style={{ color: 'var(--text-primary)' }}>Google Calendar:</strong>{' '}
            View room availability, create property calendars, and sync confirmed bookings.
          </li>
          <li>
            <strong style={{ color: 'var(--text-primary)' }}>Free Local Mode:</strong>{' '}
            Keep all data in browser storage, export CSV/JSON, or sync via a free Google Apps Script URL.
          </li>
        </ul>

        {notice && <div className="auth-notice">{notice}</div>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button
            type="button"
            className="gsi-material-button"
            onClick={onSignIn}
            disabled={isSigningIn}
          >
            <span className="gsi-material-button-icon" aria-hidden="true">
              <svg viewBox="0 0 48 48" width="19" height="19" style={{ display: 'block' }}>
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
            </span>
            <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: '100%', minHeight: 42 }}
            onClick={onContinueLocal}
            disabled={isSigningIn}
          >
            Continue in Free Local Mode (No Sign-In)
          </button>
        </div>
      </div>
    </main>
  );
}
