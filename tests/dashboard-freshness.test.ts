import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deriveDashboardFreshnessStatus} from '../src/features/analysis/freshness-status';

test('dashboard freshness distinguishes data updates, calculations, failures and review states',()=>{
 assert.equal(deriveDashboardFreshnessStatus({dataJobStatus:'RUNNING',analysisStatus:'READY'}),'UPDATING');
 assert.equal(deriveDashboardFreshnessStatus({pendingDataVersion:true,analysisStatus:'READY'}),'UPDATING');
 assert.equal(deriveDashboardFreshnessStatus({sourceNeedsProcessing:true,analysisStatus:'READY'}),'UPDATING');
 assert.equal(deriveDashboardFreshnessStatus({calculationJobStatus:'QUEUED',analysisStatus:'READY'}),'CALCULATING');
 assert.equal(deriveDashboardFreshnessStatus({sourceJobStatus:'FAILED',analysisStatus:'READY'}),'REFRESH_FAILED');
 assert.equal(deriveDashboardFreshnessStatus({calculationJobStatus:'FAILED',analysisStatus:'READY'}),'CALCULATION_FAILED');
 assert.equal(deriveDashboardFreshnessStatus({analysisStatus:'BLOCKED'}),'NEEDS_REVIEW');
 assert.equal(deriveDashboardFreshnessStatus({analysisStatus:'READY'}),'READY');
 assert.equal(deriveDashboardFreshnessStatus({}),'NOT_CALCULATED');
});
