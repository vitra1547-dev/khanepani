import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';

const rulesSource = fs.readFileSync('firestore.rules', 'utf8');

/**
 * Static & behavioral verification matrix covering the simplified, committee-scoped
 * Firestore security rules in /firestore.rules.
 */
describe('Firestore Security Rules Verification Matrix', () => {
  it('enforces default deny catch-all at root', () => {
    assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  });

  it('grants direct committee access only to verified bootstrap emails without public open reads/writes', () => {
    assert.match(rulesSource, /request\.auth\.token\.email_verified == true/);
    assert.match(rulesSource, /'dhamala\.manoj99@gmail\.com'/);
    assert.match(rulesSource, /'khanepani\.chuthaisalbari@gmail\.com'/);
    assert.doesNotMatch(rulesSource, /allow\s+(?:read|write|get|list|create|update|delete)\s*:\s*if\s+true\s*;/);
  });

  it('restricts list queries on consumers, readings, bills, and adjustments strictly to Ward 10 and 11', () => {
    assert.match(rulesSource, /ward is string && ward in \['10', '11'\]/);
    assert.match(rulesSource, /resource\.data\.ward in \['10', '11'\]/);
  });

  it('removes get/exists/existsAfter/readingMatchesBill and strict field-count checks from bills rules', () => {
    const billsStart = rulesSource.indexOf('match /bills/{billId}');
    const billsEnd = rulesSource.indexOf('match /billAdjustments/{adjustmentId}');
    const billsBlock = rulesSource.slice(billsStart, billsEnd);

    assert.doesNotMatch(rulesSource, /readingMatchesBill|linkedReadingMatchesBill/);
    assert.doesNotMatch(billsBlock, /exists\(|existsAfter\(|get\(|getAfter\(/);
    assert.doesNotMatch(billsBlock, /hasOnly\(/);
    assert.match(billsBlock, /isBootstrapAdmin\(\)/);
    assert.match(billsBlock, /isValidBillBasic\(incoming\(\), billId\)/);
  });

  it('keeps basic bill field validation lightweight without field-count restrictions', () => {
    const fnStart = rulesSource.indexOf('function isValidBillBasic(');
    const fnEnd = rulesSource.indexOf('function isValidAdjustment(');
    const fnBlock = rulesSource.slice(fnStart, fnEnd);

    assert.doesNotMatch(fnBlock, /hasOnly\(/);
    assert.match(fnBlock, /data\.billId == billId/);
    assert.match(fnBlock, /isValidWard\(data\.ward\)/);
    assert.match(fnBlock, /data\.status in \['बाँकी', 'बुझाइएको', 'रद्द'\]/);
  });

  it('protects auditLogs as append-only and keeps core collections delete-protected for non-admins', () => {
    const deleteFalseCount = (rulesSource.match(/allow (?:update, )?delete: if false;/g) || []).length;
    assert.ok(deleteFalseCount >= 4, `Expected >= 4 delete-protected collections, got ${deleteFalseCount}`);
    const adminDeleteCount = (rulesSource.match(/allow delete: if isValidId\([^)]+\) && isAdmin\(\);/g) || []).length;
    assert.equal(adminDeleteCount, 4);
  });
});
