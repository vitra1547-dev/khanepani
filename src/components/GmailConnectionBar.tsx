import React, { useState } from 'react';
import { CheckCircle2, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import { COMMITTEE_GMAIL_EMAIL } from '../lib/firebase';
import { useWater } from './WaterContext';

interface GmailConnectionBarProps {
  compact?: boolean;
}

export const GmailConnectionBar: React.FC<GmailConnectionBarProps> = ({ compact = false }) => {
  const {
    gmailConnectedEmail,
    gmailRememberedEmail,
    gmailError,
    isGmailConnected,
    isCommitteeOfficialGmail,
    connectGmail,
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

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 sm:px-5 ${
        compact ? 'py-3' : 'py-4'
      } text-sm sm:text-base ${
        isGmailConnected && isCommitteeOfficialGmail
          ? 'border-positive/35 bg-positive/5'
          : isGmailConnected
            ? 'border-caution/40 bg-caution/10'
            : 'border-line bg-surface-elevated'
      }`}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div
          className={`rounded-xl p-2 shrink-0 ${
            isGmailConnected && isCommitteeOfficialGmail
              ? 'bg-positive/15 text-positive'
              : isGmailConnected
                ? 'bg-caution/20 text-caution'
                : 'bg-secondary text-primary'
          }`}
        >
          <Mail className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <div className="font-bold text-ink flex flex-wrap items-center gap-2">
            <span>स्वचालित Gmail प्रेषण ({COMMITTEE_GMAIL_EMAIL})</span>
            {isGmailConnected && isCommitteeOfficialGmail ? (
              <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-positive">
                <CheckCircle2 className="h-4 w-4" />
                सक्रिय
              </span>
            ) : isGmailConnected ? (
              <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-caution">
                <ShieldAlert className="h-4 w-4" />
                अर्को खाता: {gmailConnectedEmail}
              </span>
            ) : gmailRememberedEmail ? (
              <span className="text-xs sm:text-sm font-semibold text-caution">
                सत्र सुरक्षित ({gmailRememberedEmail})
              </span>
            ) : (
              <span className="text-xs sm:text-sm font-semibold text-caution">जडान आवश्यक</span>
            )}
          </div>
          {!compact && (
            <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed">
              {isGmailConnected
                ? `सक्रिय प्रेषक: ${gmailConnectedEmail} • बिल जारी तथा भुक्तानी पक्का हुँदा PDF रसिद/बिल स्वतः उपभोक्ताको इमेलमा पठाइन्छ (दोहोरो इमेल लक सक्रिय)।`
                : gmailRememberedEmail
                  ? `खाता स्थायी रूपमा सुरक्षित छ (${gmailRememberedEmail})। Google सुरक्षा नीतिका कारण करिब १ घण्टामा वा पृष्ठ रिफ्रेसपछि तलको बटनले १-क्लिकमा पुनः सक्रिय गर्नुहोस्।`
                  : `समितिको आधिकारिक Gmail खाता (${COMMITTEE_GMAIL_EMAIL}) जडान गरेपछि बिल र रसिद PDF स्वतः इमेल हुनेछ।`}
            </p>
          )}
        </div>
      </div>

      {isStaff && !isGmailConnected && (
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleConnect}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink transition hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
            {busy
              ? 'सक्रिय हुँदै...'
              : gmailRememberedEmail
                ? '१-क्लिक पुनः सक्रिय'
                : 'Gmail जडान गर्नुहोस्'}
          </button>
        </div>
      )}

      {gmailError && (
        <div className="w-full rounded-xl border border-danger/35 bg-danger/10 px-4 py-2.5 text-xs sm:text-sm font-semibold text-danger leading-relaxed">
          {gmailError}
        </div>
      )}
    </div>
  );
};
