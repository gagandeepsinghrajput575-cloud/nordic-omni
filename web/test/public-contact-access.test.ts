import test from 'node:test';
import assert from 'node:assert/strict';
import { canUseCustomerLink } from '../src/lib/auth/customer-links';

test('customer links respect the workspace and password state of signed-in staff', () => {
  const staff = { tenantIds: ['office'], isAgency: false, mustChangePassword: false };
  assert.equal(canUseCustomerLink(null, 'office'), true);
  assert.equal(canUseCustomerLink(staff, 'office'), true);
  assert.equal(canUseCustomerLink(staff, 'elsewhere'), false);
  assert.equal(canUseCustomerLink({ ...staff, isAgency: true }, 'elsewhere'), true);
  assert.equal(canUseCustomerLink({ ...staff, mustChangePassword: true }, 'office'), false);
});
