import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import type { BillPdfDocumentData } from '../types/water';
import { generateBillOrReceiptPdfDocument } from '../utils/billPdfExport';
import { buildBillEmailSubjectAndBody, buildGmailRawMimeMessage } from '../utils/gmailMime';
import {
  clearCachedGmailSession,
  getCachedGmailSession,
  gmailAuth,
  gmailProvider,
  setCachedGmailSession,
} from './firebase';

export async function connectCommitteeGmail(
  loginHint?: string | null,
): Promise<{ email: string; accessToken: string }> {
  try {
    const hint = (loginHint || gmailAuth.currentUser?.email || '').trim();
    if (hint) {
      gmailProvider.setCustomParameters({ login_hint: hint });
    }
    const result = await signInWithPopup(gmailAuth, gmailProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gmail पठाउने अनुमति टोकन प्राप्त हुन सकेन। कृपया पुनः प्रयास गर्नुहोस्।');
    }
    const email = result.user.email || '';
    setCachedGmailSession(email, credential.accessToken);
    return { email, accessToken: credential.accessToken };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const lower = raw.toLowerCase();
    if (lower.includes('popup-closed-by-user') || lower.includes('cancelled-popup-request')) {
      throw new Error('Gmail अनुमति विन्डो पूरा नहुँदै बन्द भयो वा Google ले परीक्षण अवस्थाका कारण रोक्यो। कृपया Google Cloud Console -> Google Auth Platform -> Audience -> Test users मा khanepani.chuthaisalbari@gmail.com र dhamala.manoj99@gmail.com थपिएको सुनिश्चित गर्नुहोस्।');
    }
    if (lower.includes('popup-blocked')) {
      throw new Error('ब्राउजरले पप-अप रोक्यो। कृपया पप-अप अनुमति दिएर पुनः प्रयास गर्नुहोस्।');
    }
    if (lower.includes('access_denied') || lower.includes('verification') || lower.includes('403')) {
      throw new Error('Google OAuth परीक्षण (Testing) अवस्थामा छ: Google Cloud Console -> Google Auth Platform -> Audience -> Test users मा khanepani.chuthaisalbari@gmail.com थपेपछि मात्र Gmail पठाउने अनुमति चल्नेछ।');
    }
    throw error instanceof Error ? error : new Error(raw);
  }
}

export async function disconnectCommitteeGmail(): Promise<void> {
  clearCachedGmailSession();
  try {
    await signOut(gmailAuth);
  } catch {
    // Ignore sign-out errors on secondary sender instance
  }
}

export async function sendBillPdfViaGmail(params: {
  toEmails: string[];
  data: BillPdfDocumentData;
}): Promise<{ messageId: string; sentTo: string; senderEmail: string }> {
  const session = getCachedGmailSession();
  if (!session.accessToken || !session.email) {
    throw new Error('Gmail खाता जडान गरिएको छैन। कृपया पहिले समितिको Gmail जडान गर्नुहोस्।');
  }

  const { base64, filename } = await generateBillOrReceiptPdfDocument(params.data);
  if (!base64) {
    throw new Error('PDF फाइल तयार गर्न असफल भयो।');
  }

  const { subject, body } = buildBillEmailSubjectAndBody(params.data);
  const raw = buildGmailRawMimeMessage({
    fromEmail: session.email,
    toEmails: params.toEmails,
    subject,
    textBody: body,
    pdfFileName: filename,
    pdfBase64: base64,
  });

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (response.status === 401 || response.status === 403) {
    clearCachedGmailSession();
    throw new Error('Gmail अनुमति म्याद सकिएको वा अस्वीकृत भएको छ। कृपया पुनः Gmail जडान गर्नुहोस्।');
  }

  if (!response.ok) {
    let errDetail = `HTTP ${response.status}`;
    try {
      const errJson = (await response.json()) as { error?: { message?: string } };
      if (errJson.error?.message) errDetail = errJson.error.message;
    } catch {
      // Ignore JSON parse error
    }
    throw new Error(`Gmail मार्फत इमेल पठाउन असफल: ${errDetail}`);
  }

  const result = (await response.json()) as { id?: string };
  return {
    messageId: result.id || `GMAIL_${Date.now()}`,
    sentTo: params.toEmails.join(', '),
    senderEmail: session.email,
  };
}
