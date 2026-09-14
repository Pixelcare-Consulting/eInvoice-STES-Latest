const BACKFILL_LOOKBACK_DAYS = 31;
const LEGACY_INVOICE_CUTOFF = 'ARINV128682';

function getBackfillSinceDate(now = new Date(), lookbackDays = BACKFILL_LOOKBACK_DAYS) {
    const since = new Date(now);
    since.setDate(since.getDate() - lookbackDays);
    return since;
}

function isWithinBackfillWindow(dateValue, now = new Date(), lookbackDays = BACKFILL_LOOKBACK_DAYS) {
    if (!dateValue) return false;
    const date = dateValue instanceof Date ? dateValue : new Date(dateValue);
    if (Number.isNaN(date.getTime())) return false;
    return date >= getBackfillSinceDate(now, lookbackDays);
}

function isExcludedByLegacyInvoiceCutoff(invoiceNumber, cutoff = LEGACY_INVOICE_CUTOFF) {
    return String(invoiceNumber || '') <= cutoff;
}

function hasUsableUuid(record) {
    const uuid = record?.UUID;
    return Boolean(uuid && uuid !== 'NA' && String(uuid).trim() !== '');
}

function isUnexpected200FormatError(errorOrResult) {
    const message = errorOrResult?.error || errorOrResult?.message || '';
    return String(message).includes('Invalid response format for status: 200');
}

function resolveBackfillAction(record, pollResult = null) {
    if (hasUsableUuid(record) && !pollResult) {
        return 'document_details';
    }
    if (pollResult?.pending) {
        return 'pending';
    }
    if (pollResult?.success) {
        return 'submission';
    }
    if (isUnexpected200FormatError(pollResult) && hasUsableUuid(record)) {
        return 'assumed_valid';
    }
    return 'fail';
}

function mapSubmissionDocsForInbound(result) {
    const rawDocs = [];
    if (result.data?.documentSummary && Array.isArray(result.data.documentSummary)) {
        rawDocs.push(...result.data.documentSummary);
    } else if (result.documentDetails && Object.keys(result.documentDetails).length > 0) {
        rawDocs.push(result.documentDetails);
    }

    return rawDocs.map((doc) => ({
        ...doc,
        uuid: doc.uuid,
        submissionUid: doc.submissionUid,
        longId: doc.longId,
        internalId: doc.internalId,
        typeName: doc.typeName,
        typeVersionName: doc.typeVersionName,
        issuerTin: doc.issuerTin,
        issuerName: doc.issuerName,
        receiverId: doc.receiverId,
        receiverName: doc.receiverName,
        dateTimeReceived: doc.dateTimeReceived,
        dateTimeValidated: doc.dateTimeValidated,
        status: doc.status,
        documentStatusReason: doc.documentStatusReason,
        totalSales: doc.totalSales || doc.totalPayableAmount,
        totalExcludingTax: doc.totalExcludingTax,
        totalDiscount: doc.totalDiscount,
        totalNetAmount: doc.totalNetAmount,
        totalPayableAmount: doc.totalPayableAmount
    }));
}

function mapDocumentDetailsForInbound(data, record = {}) {
    const src = data && typeof data === 'object' ? data : {};
    return {
        uuid: src.uuid || record.UUID,
        submissionUid: src.submissionUid || record.submissionUid,
        longId: src.longId || 'NA',
        internalId: src.internalId || record.invoice_number,
        typeName: src.typeName || record.document_type || record.type,
        typeVersionName: src.typeVersionName || null,
        issuerTin: src.issuerTin || null,
        issuerName: src.issuerName || record.supplier || record.company || null,
        receiverId: src.receiverId || null,
        receiverName: src.receiverName || record.receiver || null,
        dateTimeReceived: src.dateTimeReceived || null,
        dateTimeValidated: src.dateTimeValidated || null,
        status: src.status || record.status,
        documentStatusReason: src.documentStatusReason || null,
        totalSales: src.totalSales || src.totalPayableAmount || record.amount,
        totalExcludingTax: src.totalExcludingTax || 0,
        totalDiscount: src.totalDiscount || 0,
        totalNetAmount: src.totalNetAmount || 0,
        totalPayableAmount: src.totalPayableAmount || record.amount
    };
}

function synthesizeInboundDocFromOutbound(record, extras = {}) {
    const submittedAt = record.date_submitted
        ? new Date(record.date_submitted).toISOString()
        : null;

    return {
        uuid: extras.uuid || record.UUID,
        submissionUid: extras.submissionUid || record.submissionUid,
        longId: extras.longId || 'NA',
        internalId: extras.internalId || record.invoice_number,
        typeName: extras.typeName || record.document_type || record.type || null,
        typeVersionName: extras.typeVersionName || null,
        issuerTin: extras.issuerTin || null,
        issuerName: extras.issuerName || record.supplier || record.company || null,
        receiverId: extras.receiverId || null,
        receiverName: extras.receiverName || record.receiver || null,
        dateTimeReceived: extras.dateTimeReceived || submittedAt,
        dateTimeValidated: extras.dateTimeValidated || null,
        status: extras.status || record.status,
        documentStatusReason: extras.documentStatusReason || null,
        totalSales: extras.totalSales || record.amount,
        totalExcludingTax: extras.totalExcludingTax || 0,
        totalDiscount: extras.totalDiscount || 0,
        totalNetAmount: extras.totalNetAmount || 0,
        totalPayableAmount: extras.totalPayableAmount || record.amount
    };
}

function normalizeOutboundStatus(status) {
    const lower = String(status || '').toLowerCase().replace(/\s+/g, '');
    if (lower === 'valid') return 'Valid';
    if (lower === 'invalid') return 'Invalid';
    if (lower === 'partiallyvalid') return 'Partially Valid';
    return 'Processing';
}

function isFinalStatus(status) {
    const lower = String(status || '').toLowerCase().replace(/\s+/g, '');
    return lower === 'valid' || lower === 'invalid' || lower === 'partiallyvalid';
}

function inboundDocsFromPoll(pollResult, record) {
    const docs = mapSubmissionDocsForInbound(pollResult).map((doc) => ({
        ...doc,
        internalId: doc.internalId || record.invoice_number,
        uuid: doc.uuid || record.UUID
    }));

    if (docs.length) {
        return docs;
    }

    if (!hasUsableUuid(record)) {
        return [];
    }

    return [synthesizeInboundDocFromOutbound(record, {
        uuid: pollResult.documentDetails?.uuid || record.UUID,
        submissionUid: record.submissionUid,
        longId: pollResult.longId,
        status: pollResult.status || record.status,
        internalId: record.invoice_number
    })];
}

module.exports = {
    BACKFILL_LOOKBACK_DAYS,
    LEGACY_INVOICE_CUTOFF,
    getBackfillSinceDate,
    isWithinBackfillWindow,
    isExcludedByLegacyInvoiceCutoff,
    hasUsableUuid,
    isUnexpected200FormatError,
    resolveBackfillAction,
    mapSubmissionDocsForInbound,
    mapDocumentDetailsForInbound,
    synthesizeInboundDocFromOutbound,
    normalizeOutboundStatus,
    isFinalStatus,
    inboundDocsFromPoll
};
