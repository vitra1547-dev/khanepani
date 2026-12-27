import React, { useState } from 'react';
import { CheckCircle2, LogOut, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import { COMMITTEE_GMAIL_EMAIL } from '../lib/firebase';
import { useWater } from './WaterContext';

interface GmailConnectionBarProps {
  compact?: boolean;
}

export const GmailConnectionBar: React.FC<GmailConnectionBarProps> = ({ compact = false }) => {
  const {
    gmailConnectedEmail,
    gmailError,
    isGmailConnected,
    isCommitteeOfficialGmail,
    connectGmail,
    disconnectGmail,
    isStaff,
  } = useWater();
  const [busy, setBusy] = useState(false);

  const handleConnect = async () => {
    setBusy(true);
    try {
      await connectGmail();
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await disconnectGmail();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 ${
        compact ? 'py-2.5' : 'py-3'
      } text-xs ${
        isGmailConnected && isCommitteeOfficialGmail
          ? 'border-positive/35 bg-positive/5'
          : isGmailConnected
            ? 'border-caution/40 bg-caution/10'
            : 'border-line bg-surface-elevated'
      }`}
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <div
          className={`rounded-lg p-1.5 shrink-0 ${
            isGmailConnected && isCommitteeOfficialGmail
              ? 'bg-positive/15 text-positive'
              : isGmailConnected
                ? 'bg-caution/20 text-caution'
                : 'bg-secondary text-primary'
          }`}
        >
          <Mail className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="font-bold text-ink flex flex-wrap items-center gap-1.5">
            <span>स्वचालित Gmail प्रेषण ({COMMITTEE_GMAIL_EMAIL})</span>
            {isGmailConnected && isCommitteeOfficialGmail ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-positive">
                <CheckCircle2 className="h-3.5 w-3.5" />
                सक्रिय
              </span>
            ) : isGmailConnected ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-caution">
                <ShieldAlert className="h-3.5 w-3.5" />
                अर्को खाता: {gmailConnectedEmail}
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-caution">जडान आवश्यक</span>
            )}
          </div>
          {!compact && (
            <p className="text-[11px] text-ink-muted mt-0.5">
              {isGmailConnected
                ? `सक्रिय प्रेषक: ${gmailConnectedEmail} • बिल जारी तथा भुक्तानी पक्का हुँदा PDF रसिद/बिल स्वतः उपभोक्ताको इमेलमा पठाइन्छ (दोहोरो इमेल लक सक्रिय)।`
                : `समितिको आधिकारिक Gmail खाता (${COMMITTEE_GMAIL_EMAIL}) जडान गरेपछि बिल र रसिद PDF स्वतः इमेल हुनेछ।`}
            </p>
          )}
        </div>
      </div>

      {isStaff && (
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleConnect}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:opacity-50 whitespace-nowrap shrink-0 ${
              isGmailConnected
                ? 'border border-line bg-surface text-ink hover:bg-secondary'
                : 'bg-primary text-primary-ink hover:opacity-90'
            }`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            {busy
              ? 'जडान हुँदै...'
              : isGmailConnected
                ? 'Gmail खाता बदल्नुहोस्'
                : 'Gmail जडान गर्नुहोस्'}
          </button>
          {isGmailConnected && (
            <button
              type="button"
              disabled={busy}
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink-muted hover:text-danger hover:border-danger/40 disabled:opacity-50 whitespace-nowrap shrink-0"
              title="Gmail जडान हटाउनुहोस्"
            >
              <LogOut className="h-3.5 w-3.5" />
              हटाउनुहोस्
            </button>
          )}
        </div>
      )}

      {gmailError && (
        <div className="w-full rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-[11px] font-medium text-danger leading-relaxed">
          {gmailError}
        </div>
      )}
    </div>
  );
};
