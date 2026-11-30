import {test} from "node:test";
import assert from "node:assert/strict";
import {retryDelay,workerErrorCode} from "../src/worker/job-claim";
test("worker retries use bounded exponential backoff",()=>{
 assert.equal(retryDelay(1),30000);
 assert.equal(retryDelay(2),60000);
 assert.equal(retryDelay(3),120000);
 assert.equal(retryDelay(50),3600000);
});
test("worker failure reporting preserves known recovery codes and hides raw errors",()=>{
 assert.equal(workerErrorCode(new Error("LEASE_EXPIRED")),"LEASE_EXPIRED");
 assert.equal(workerErrorCode(new Error("JOB_TIMEOUT")),"JOB_TIMEOUT");
 assert.equal(workerErrorCode(new Error("database password must not be exposed")),"PROCESSING_FAILED");
});
