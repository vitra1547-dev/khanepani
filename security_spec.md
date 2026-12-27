# Security Specification — चुथाई सालबारी खानेपानी तथा सरसफाई उपभोक्ता समिति

## 1. Data Invariants
1. **Ward Isolation:** All `consumers`, `meterReadings`, `bills`, and `billAdjustments` MUST have `ward in ['10', '11']`.
2. **Deterministic Locked Bills:** Every `/bills/{billId}` MUST use ID `${consumerId}_${billingYear}_${billingMonthNum}`, set `isLocked == true`, and reference an existing `/meterReadings/{linkedReadingId}` whose `consumerId`, `billingMonth`, and `consumedUnits` match exactly.
3. **1-to-1 Reading Lock:** On `/meterReadings` update, `linkedBillNo` is strictly immutable (`existing().linkedBillNo == incoming().linkedBillNo`).
4. **Single Payment Lock & Audit:** A bill transitioning from `बाँकी` to `बुझाइएको` MUST match `paidAmount`, record non-empty `paymentDate` and `paidAt`, and cannot be paid a second time (`existing().status == 'बाँकी'`).
5. **Maker-Checker Adjustment Approval:** Transitioning `/billAdjustments` from `PENDING_ADMIN` to `APPROVED` or `REJECTED` strictly requires `request.auth.uid != existing().requestedByUid` and `isAdmin()`.
6. **Immutable Audit Trail:** `/auditLogs` is strictly append-only (`allow update, delete: if false;`).
7. **Balanced Journal Posting:** Every `/journalEntries` document requires `totalDebit == totalCredit` and `lines.size() >= 2 && lines.size() <= 12`.
8. **Zero Hard Deletes:** Business records (`consumers`, `meterReadings`, `bills`, `billAdjustments`, `journalEntries`, `auditLogs`) forbid `delete` in Firestore rules; only soft-delete/void (`isVoided: true`) is allowed.
9. **Verified Users & Role Gate:** Every write requires `request.auth != null && request.auth.token.email_verified == true`. Admin email bootstrap (`dhamala.manoj99@gmail.com`) checks `email_verified == true`.

## 2. The "Dirty Dozen" Malicious Payloads
1. **Unverified Admin Email Spoof:** `email: "dhamala.manoj99@gmail.com"`, `email_verified: false` writing to `/settings/organization`. -> DENIED.
2. **Invalid Ward Injection:** Creating consumer with `ward: "05"` or `ward: "12"`. -> DENIED.
3. **Shadow Ghost Field Injection:** Creating `/bills/{id}` with extra field `isOverride: true`. -> DENIED.
4. **Orphan Bill Creation:** Creating `/bills/CUST001_2083_09` where `linkedReadingId` does not exist. -> DENIED.
5. **Mismatched Reading-Bill Units:** Creating `/bills/CUST001_2083_09` with `consumedUnits: 5` when linked reading has `consumedUnits: 12`. -> DENIED.
6. **Bill Overwrite / Re-bill:** Updating locked bill `estimatedAmount` or `minCharge`. -> DENIED.
7. **Unpaid-to-Paid Without Payment Date:** Updating `/bills/{id}` to `status: "बुझाइएको"` with missing or empty `paymentDate` / `paidAt`. -> DENIED.
8. **Double Payment Attack:** Updating `/bills/{id}` when `existing().status == "बुझाइएको"` back to `"बुझाइएको"` with different `paidAmount`. -> DENIED.
9. **Reading `linkedBillNo` Tampering:** Updating `/meterReadings/{id}` changing `linkedBillNo`. -> DENIED.
10. **Self-Approval Maker-Checker Bypass:** Approving `/billAdjustments/{id}` where `request.auth.uid == existing().requestedByUid`. -> DENIED.
11. **Unbalanced Journal Entry:** Creating `/journalEntries/{id}` with `totalDebit: 150, totalCredit: 125`. -> DENIED.
12. **Audit Log Deletion / Edit:** Attempting `update` or `delete` on `/auditLogs/{id}`. -> DENIED.
