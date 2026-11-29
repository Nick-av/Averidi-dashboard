import {test} from 'node:test';
import assert from 'node:assert/strict';
import {datasetVersionChangeLabel,datasetVersionImportModeLabel,datasetVersionRecordCount,datasetVersionSourceLabel,datasetVersionStatusLabel,sanitizeDatasetSourceFileName} from '../src/features/datasets/version-history';

test('dataset version history shows source, status, update mode and actual record count',()=>{
 const summary={sourceFileName:'monthly-sales.csv',inputRows:12};
 assert.equal(datasetVersionSourceLabel(summary,'CSV'),'monthly-sales.csv');
 assert.equal(datasetVersionSourceLabel({sourceFormat:'CSV'},'JSON'),'CSV file');
 assert.equal(datasetVersionStatusLabel('READY'),'Available');
 assert.equal(datasetVersionImportModeLabel('REPLACE'),'Replace');
 assert.equal(datasetVersionRecordCount(10,summary),'10');
 assert.equal(datasetVersionRecordCount(null,summary),'12 submitted · processing');
 assert.equal(datasetVersionRecordCount(null,summary,'FAILED'),'12 submitted · failed');
});

test('append and synchronize history summaries expose their actual effects',()=>{
 assert.equal(datasetVersionChangeLabel('APPEND',{addedRows:8,duplicateRowsSkipped:2}),'8 added · 2 identical duplicates skipped');
 assert.equal(datasetVersionChangeLabel('APPEND',{addedRows:8,duplicateRowsSkipped:2},2,'PENDING'),'8 to add · 2 identical duplicates will be skipped');
 assert.equal(datasetVersionChangeLabel('APPEND',{addedRows:8},2,'FAILED'),'Not applied: 8 added');
 assert.equal(datasetVersionChangeLabel('SYNCHRONIZE',{addedRows:3,updatedRows:4,removedRows:1}),'3 added · 4 updated · 1 removed');
 assert.equal(datasetVersionChangeLabel('SYNCHRONIZE',{addedRows:3,updatedRows:4,removedRows:1},2,'PENDING'),'3 to add · 4 to update · 1 to remove');
 assert.equal(datasetVersionChangeLabel('REPLACE',{},1),'Initial dataset upload');
 assert.equal(datasetVersionChangeLabel('REPLACE',{},2),'Previous records replaced after validation');
});

test('source filename metadata cannot contain a path or control characters',()=>{
 assert.equal(sanitizeDatasetSourceFileName('C:\\private\\monthly-sales.csv'),'monthly-sales.csv');
 assert.equal(sanitizeDatasetSourceFileName('../monthly-sales.csv'),'monthly-sales.csv');
 assert.equal(sanitizeDatasetSourceFileName(String.fromCharCode(0,7)),'Uploaded file');
 assert.equal(sanitizeDatasetSourceFileName('a'.repeat(300)).length,255);
});
