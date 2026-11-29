import test from 'node:test';
import assert from 'node:assert/strict';
import {customerErrorMessage} from '../src/features/errors/customer-message';
test('customer errors explain recovery without exposing internal codes',()=>{
 assert.match(customerErrorMessage('UNAUTHORIZED',401),/Sign in again/);
 assert.match(customerErrorMessage('CONFIRMATION_REQUIRED',422,'analysis'),/confirmation/);
 assert.match(customerErrorMessage('INVALID_FILE',400,'upload'),/supported CSV/);
 assert.match(customerErrorMessage('CONNECTOR_AUTH_REQUIRED',401,'connection'),/Reconnect/);
 assert.match(customerErrorMessage('BILLING_CHECKOUT_RECOVERY_REQUIRED',409,'billing'),/Averidi Support/);
 assert.match(customerErrorMessage('UNKNOWN_INTERNAL_CODE',503),/support@averidi.com/);
 assert.doesNotMatch(customerErrorMessage('UNKNOWN_INTERNAL_CODE',503),/UNKNOWN_INTERNAL_CODE/);
});
test('customer errors give contextual recovery for common HTTP statuses',()=>{
 assert.match(customerErrorMessage('',413,'upload'),/smaller file/);
 assert.match(customerErrorMessage('',409),/Refresh/);
 assert.match(customerErrorMessage('',429),/Wait/);
});