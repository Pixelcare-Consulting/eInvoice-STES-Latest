const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  LEGACY_INVOICE_CUTOFF,
  isExcludedByLegacyInvoiceCutoff,
  isWithinBackfillWindow,
  getBackfillSinceDate,
  hasUsableUuid,
  resolveBackfillAction,
  mapDocumentDetailsForInbound,
  synthesizeInboundDocFromOutbound,
  mapSubmissionDocsForInbound,
  inboundDocsFromPoll
} = require('./inboundSync.helpers');

function expect(actual) {
  return {
    toBe(expected) {
      assert.strictEqual(actual, expected);
    },
    toEqual(expected) {
      assert.deepStrictEqual(actual, expected);
    },
    toHaveLength(n) {
      assert.equal(actual.length, n);
    }
  };
}

describe('date-based backfill selection', () => {
  const now = new Date('2026-09-14T08:00:00.000Z');

  it('includes credit notes and numeric invoice numbers that the old ARINV cutoff skipped', () => {
    expect(isExcludedByLegacyInvoiceCutoff('ARCN900922', LEGACY_INVOICE_CUTOFF)).toBe(true);
    expect(isExcludedByLegacyInvoiceCutoff('900922', LEGACY_INVOICE_CUTOFF)).toBe(true);
    expect(isExcludedByLegacyInvoiceCutoff('129268', LEGACY_INVOICE_CUTOFF)).toBe(true);
    expect(isExcludedByLegacyInvoiceCutoff('ARINV129268', LEGACY_INVOICE_CUTOFF)).toBe(false);

    const submittedAt = new Date('2026-09-14T07:30:00.000Z');
    expect(isWithinBackfillWindow(submittedAt, now)).toBe(true);
  });

  it('keeps a 31-day lookback window', () => {
    const since = getBackfillSinceDate(now, 31);
    expect(isWithinBackfillWindow(since, now, 31)).toBe(true);
    expect(isWithinBackfillWindow(new Date('2026-08-01T00:00:00.000Z'), now, 31)).toBe(false);
  });
});

describe('Valid+UUID copy without Get Submission', () => {
  it('routes UUID rows to document details before polling', () => {
    const record = {
      invoice_number: 'ARINV129268',
      UUID: 'uuid-valid-1',
      status: 'Valid'
    };

    expect(hasUsableUuid(record)).toBe(true);
    expect(resolveBackfillAction(record)).toBe('document_details');
  });

  it('copies inbound from document details without a successful Get Submission', () => {
    const record = {
      invoice_number: 'ARINV129268',
      UUID: 'uuid-valid-1',
      submissionUid: 'sub-1',
      status: 'Valid',
      supplier: 'Pinnacle',
      receiver: 'Buyer'
    };

    const inbound = mapDocumentDetailsForInbound({
      uuid: 'uuid-valid-1',
      internalId: 'ARINV129268',
      status: 'Valid',
      submissionUid: 'sub-1',
      longId: 'long-1'
    }, record);

    expect(inbound.uuid).toBe('uuid-valid-1');
    expect(inbound.internalId).toBe('ARINV129268');
    expect(inbound.status).toBe('Valid');
    expect(resolveBackfillAction(record, { success: false, error: 'polling_failed' })).toBe('fail');
  });

  it('falls back to assumed valid when Get Submission returns an unexpected 200', () => {
    const record = {
      invoice_number: 'ARINV129269',
      UUID: 'uuid-valid-2',
      status: 'Valid'
    };

    expect(resolveBackfillAction(record, {
      success: false,
      error: 'Invalid response format for status: 200'
    })).toBe('assumed_valid');

    const synthesized = synthesizeInboundDocFromOutbound(record, { status: 'Valid' });
    expect(synthesized.uuid).toBe('uuid-valid-2');
    expect(synthesized.internalId).toBe('ARINV129269');
  });

  it('treats still-processing polls as pending, not failures', () => {
    expect(resolveBackfillAction(
      { invoice_number: 'ARINV129271', UUID: 'uuid-processing' },
      { success: false, pending: true, status: 'in_progress' }
    )).toBe('pending');
  });
});

describe('mapSubmissionDocsForInbound empty synthesis', () => {
  it('keeps poll documents when present', () => {
    const docs = mapSubmissionDocsForInbound({
      documentDetails: {
        uuid: 'uuid-1',
        internalId: 'ARINV129274',
        status: 'Valid'
      }
    });
    expect(docs).toHaveLength(1);
    expect(docs[0].uuid).toBe('uuid-1');
  });

  it('synthesizes an inbound row from outbound when Get Submission has no documents', () => {
    const record = {
      invoice_number: 'ARINV129274',
      UUID: 'uuid-274',
      submissionUid: 'sub-274',
      status: 'Valid'
    };
    const docs = inboundDocsFromPoll({ success: true, status: 'valid', documentDetails: {} }, record);
    expect(docs).toHaveLength(1);
    expect(docs[0].uuid).toBe('uuid-274');
    expect(docs[0].internalId).toBe('ARINV129274');
  });
});
