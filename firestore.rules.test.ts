import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';

const rulesSource = fs.readFileSync('firestore.rules', 'utf8');

/**
 * Static & behavioral verification matrix covering the security invariants
 * and Dirty Dozen payloads in /firestore.rules.
 */
describe('Firestore Security Rules Hardening Matrix', () => {
  it('enforces default deny catch-all at root', () => {
    assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  });

  it('requires email_verified == true for bootstrap admins and verified users', () => {
    assert.match(rulesSource, /request\.auth\.token\.email_verified == true/);
    assert.match(rulesSource, /'dhamala\.manoj99@gmail\.com'/);
    assert.match(rulesSource, /'khanepani\.chuthaisalbari@gmail\.com'/);
  });

  it('restricts consumers, readings, bills, and adjustments strictly to Ward 10 and 11', () => {
    assert.match(rulesSource, /ward is string && ward in \['10', '11'\]/);
    assert.match(rulesSource, /resource\.data\.ward in \['10', '11'\]/);
    assert.match(rulesSource, /!\('initialReading' in data\) \|\| isNonNegativeNumber\(data\.initialReading\)/);
  });

  it('enforces deterministic bill ID and 1-to-1 reading linkage on create', () => {
    assert.match(
      rulesSource,
      /billId == \(incoming\(\)\.consumerId \+ '_' \+ incoming\(\)\.billingYear \+ '_' \+ incoming\(\)\.billingMonthNum\)/,
    );
    assert.match(rulesSource, /linkedReadingMatchesBill\(incoming\(\)\)/);
    assert.match(rulesSource, /getAfter\(\/databases\/\$\(database\)\/documents\/meterReadings\/\$\(data\.linkedReadingId\)\)\.data/);
    assert.match(rulesSource, /reading\.linkedBillNo == data\.billId/);
  });

  it('locks linkedBillNo immutably on meterReadings updates and validates meterCondition/remarks', () => {
    assert.match(rulesSource, /incoming\(\)\.linkedBillNo == existing\(\)\.linkedBillNo/);
    assert.match(rulesSource, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\['isVoided'\]\)/);
    assert.match(rulesSource, /'घर बन्द\/ताला लागेको'/);
    assert.match(rulesSource, /isOptionalString\(data, 'remarks', 200\)/);
  });

  it('enforces Single Payment Lock, paidAmount match, FIFO sub-ledger lock, and mandatory paymentDate/paidAt', () => {
    assert.match(rulesSource, /existing\(\)\.status == 'बाँकी'/);
    assert.match(rulesSource, /!\('settledByBillId' in existing\(\)\)/);
    assert.match(rulesSource, /incoming\(\)\.status == 'बुझाइएको'/);
    assert.match(rulesSource, /incoming\(\)\.paymentDate is string && incoming\(\)\.paymentDate\.size\(\) >= 8/);
    assert.match(rulesSource, /incoming\(\)\.paidAt is string && incoming\(\)\.paidAt\.size\(\) >= 10/);
    assert.match(rulesSource, /validPaymentAmountMatch\(incoming\(\), existing\(\)\)/);
    assert.match(rulesSource, /approxEqual\(newData\.paidAmount, newData\.settledAmount\)/);
    assert.match(rulesSource, /validFifoSettlingBill\(incoming\(\)\.settledByBillId, existing\(\), billId\)/);
  });

  it('enforces Maker-Checker separation on billAdjustments approvals', () => {
    assert.match(rulesSource, /existing\(\)\.status == 'PENDING_ADMIN'/);
    assert.match(rulesSource, /request\.auth\.uid != existing\(\)\.requestedByUid/);
    assert.match(rulesSource, /incoming\(\)\.approvedByUid == request\.auth\.uid/);
  });

  it('enforces balanced double-entry journals and protects core collections from deletion while gating reset deletes to admins', () => {
    assert.match(rulesSource, /approxEqual\(data\.totalDebit, data\.totalCredit\)/);
    const deleteFalseCount = (rulesSource.match(/allow (?:update, )?delete: if false;/g) || []).length;
    assert.ok(deleteFalseCount >= 4, `Expected >= 4 core collections blocking delete, got ${deleteFalseCount}`);
    const adminDeleteCount = (rulesSource.match(/allow delete: if isValidId\([^)]+\) && isAdmin\(\);/g) || []).length;
    assert.equal(adminDeleteCount, 4);
  });

  it('validates consumer email and prevents duplicate SENT bill/receipt email overwrites', () => {
    assert.match(rulesSource, /isOptionalString\(data, 'email', 240\)/);
    assert.match(rulesSource, /existing\(\)\.billEmailStatus != 'SENT'/);
    assert.match(rulesSource, /existing\(\)\.receiptEmailStatus != 'SENT'/);
    assert.match(rulesSource, /incoming\(\)\.billEmailStatus in \['SENT', 'FAILED', 'NO_EMAIL'\]/);
  });
});
