const prisma = require('../../src/lib/prisma');
const LHDNSubmitter = require('./lhdnSubmitter');
const { loadPollConfig } = require('./lhdnRequestGovernor');
const { getDocumentDetails } = require('./lhdnService');
const { getTokenSession } = require('../token-prisma.service');
const inboundSyncHelpers = require('./inboundSync.helpers');
const {
    getBackfillSinceDate,
    hasUsableUuid,
    resolveBackfillAction,
    mapDocumentDetailsForInbound,
    synthesizeInboundDocFromOutbound,
    normalizeOutboundStatus,
    isFinalStatus,
    inboundDocsFromPoll
} = inboundSyncHelpers;

function emptyBackfillResult(overrides = {}) {
    return {
        processed: 0,
        successCount: 0,
        failedCount: 0,
        pendingCount: 0,
        remaining: 0,
        failures: [],
        ...overrides
    };
}

function getSaveInboundStatus() {
    // Circular: routes/api/lhdn.js requires this service during inbound refresh.
    const { saveInboundStatus } = require('../../routes/api/lhdn');
    return saveInboundStatus;
}

async function getStuckOutboundRecords({ afterInvoice, sinceDate } = {}) {
    const since = sinceDate || getBackfillSinceDate();
    const where = {
        status: { in: ['Submitted', 'Processing'] },
        UUID: { not: null, notIn: ['NA', ''] },
        submissionUid: { not: 'NA' },
        OR: [
            { date_submitted: { gte: since } },
            { AND: [{ date_submitted: null }, { created_at: { gte: since } }] }
        ]
    };

    if (afterInvoice) {
        where.invoice_number = { gt: afterInvoice };
    }

    return prisma.wP_OUTBOUND_STATUS.findMany({
        where,
        orderBy: { invoice_number: 'asc' }
    });
}

async function getMissingInboundOutboundRecords({ afterInvoice, sinceDate } = {}) {
    const since = sinceDate || getBackfillSinceDate();

    if (afterInvoice) {
        return prisma.$queryRaw`
            SELECT o.*
            FROM WP_OUTBOUND_STATUS o
            LEFT JOIN WP_INBOUND_STATUS i ON i.uuid = o.UUID
            WHERE COALESCE(o.date_submitted, o.created_at) >= ${since}
              AND o.invoice_number > ${afterInvoice}
              AND o.status IN ('Valid', 'Partially Valid', 'Submitted', 'Processing')
              AND o.UUID IS NOT NULL AND o.UUID NOT IN ('NA', '')
              AND o.submissionUid IS NOT NULL AND o.submissionUid <> 'NA'
              AND i.uuid IS NULL
            ORDER BY COALESCE(o.date_submitted, o.created_at) DESC, o.invoice_number ASC
        `;
    }

    return prisma.$queryRaw`
        SELECT o.*
        FROM WP_OUTBOUND_STATUS o
        LEFT JOIN WP_INBOUND_STATUS i ON i.uuid = o.UUID
        WHERE COALESCE(o.date_submitted, o.created_at) >= ${since}
          AND o.status IN ('Valid', 'Partially Valid', 'Submitted', 'Processing')
          AND o.UUID IS NOT NULL AND o.UUID NOT IN ('NA', '')
          AND o.submissionUid IS NOT NULL AND o.submissionUid <> 'NA'
          AND i.uuid IS NULL
        ORDER BY COALESCE(o.date_submitted, o.created_at) DESC, o.invoice_number ASC
    `;
}

async function saveInboundDocs(docs, req) {
    if (!docs.length) return;
    const saveInboundStatus = getSaveInboundStatus();
    await saveInboundStatus({ result: docs }, req);
}

async function copyFromDocumentDetails(record, token, req, submitter) {
    if (!hasUsableUuid(record)) {
        return false;
    }

    try {
        const details = await getDocumentDetails(record.UUID, token);
        const payload = details?.data;
        if (details?.status !== 'success' || !payload) {
            return false;
        }

        const inboundDoc = mapDocumentDetailsForInbound(payload, record);
        if (!inboundDoc.uuid) {
            return false;
        }

        await saveInboundDocs([inboundDoc], req);

        if (submitter && isFinalStatus(inboundDoc.status)) {
            await submitter.updateSubmissionStatus({
                invoice_number: record.invoice_number,
                uuid: inboundDoc.uuid,
                submissionUid: record.submissionUid,
                fileName: record.fileName,
                filePath: record.filePath,
                status: normalizeOutboundStatus(inboundDoc.status),
                longId: inboundDoc.longId,
                type: record.type || record.document_type,
                company: record.company,
                date: record.date
            });
        }

        return true;
    } catch (error) {
        console.warn(`[inbound-sync] getDocumentDetails failed for ${record.invoice_number}:`, error.message);
        return false;
    }
}

async function copyAssumedValidFromOutbound(record, req, submitter) {
    const inboundDoc = synthesizeInboundDocFromOutbound(record, {
        status: record.status && isFinalStatus(record.status) ? record.status : 'Valid'
    });

    if (!inboundDoc.uuid) {
        return false;
    }

    await saveInboundDocs([inboundDoc], req);

    if (submitter) {
        await submitter.updateSubmissionStatus({
            invoice_number: record.invoice_number,
            uuid: inboundDoc.uuid,
            submissionUid: record.submissionUid,
            fileName: record.fileName,
            filePath: record.filePath,
            status: 'Valid',
            longId: inboundDoc.longId,
            type: record.type || record.document_type,
            company: record.company,
            date: record.date
        });
    }

    return true;
}

async function backfillStuckOutbound(req, { afterInvoice, maxCount, sinceDate } = {}, { onProgress } = {}) {
    const config = await loadPollConfig();

    if (!config.pollEnabled) {
        return emptyBackfillResult({
            skipped: true,
            reason: 'polling_disabled'
        });
    }

    const allMissing = await getMissingInboundOutboundRecords({ afterInvoice, sinceDate });
    const cap = maxCount ?? config.maxBackfillPerRefresh;
    const batch = allMissing.slice(0, cap);
    const remaining = Math.max(0, allMissing.length - batch.length);

    if (batch.length === 0) {
        return emptyBackfillResult();
    }

    const token = await getTokenSession();
    if (!token) {
        return emptyBackfillResult({
            processed: 0,
            successCount: 0,
            failedCount: batch.length,
            remaining,
            failures: [{ reason: 'no_token' }]
        });
    }

    const submitter = new LHDNSubmitter(req);
    const failures = [];
    let successCount = 0;
    let pendingCount = 0;

    for (let index = 0; index < batch.length; index++) {
        const record = batch[index];
        const current = index + 1;
        const total = batch.length;

        onProgress?.({
            current,
            total,
            invoice_number: record.invoice_number,
            status: 'processing'
        });

        try {
            console.log(`[inbound-sync] Backfilling ${record.invoice_number} (${record.submissionUid})`);

            if (resolveBackfillAction(record) === 'document_details') {
                const copied = await copyFromDocumentDetails(record, token, req, submitter);
                if (copied) {
                    successCount++;
                    onProgress?.({
                        current,
                        total,
                        invoice_number: record.invoice_number,
                        status: 'success'
                    });
                    continue;
                }
            }

            const pollResult = await submitter.getSubmissionDetails(record.submissionUid, token);
            const action = resolveBackfillAction(record, pollResult);

            if (action === 'pending') {
                pendingCount++;
                onProgress?.({
                    current,
                    total,
                    invoice_number: record.invoice_number,
                    status: 'pending'
                });
                continue;
            }

            if (action === 'submission') {
                const statusLabel = normalizeOutboundStatus(pollResult.status);

                await submitter.updateSubmissionStatus({
                    invoice_number: record.invoice_number,
                    uuid: pollResult.documentDetails?.uuid || record.UUID || 'NA',
                    submissionUid: record.submissionUid,
                    fileName: record.fileName,
                    filePath: record.filePath,
                    status: statusLabel,
                    longId: pollResult.longId,
                    type: record.type || record.document_type,
                    company: record.company,
                    date: record.date
                });

                if (isFinalStatus(pollResult.status)) {
                    await saveInboundDocs(inboundDocsFromPoll(pollResult, record), req);
                }

                successCount++;
                onProgress?.({
                    current,
                    total,
                    invoice_number: record.invoice_number,
                    status: 'success'
                });
                continue;
            }

            if (action === 'assumed_valid') {
                console.log(`[inbound-sync] Unexpected 200 for ${record.invoice_number}, copying known UUID`);
                await copyAssumedValidFromOutbound(record, req, submitter);
                successCount++;
                onProgress?.({
                    current,
                    total,
                    invoice_number: record.invoice_number,
                    status: 'success'
                });
                continue;
            }

            const reason = pollResult.error || 'polling_failed';
            failures.push({
                invoice_number: record.invoice_number,
                reason
            });
            onProgress?.({
                current,
                total,
                invoice_number: record.invoice_number,
                status: 'failed',
                reason
            });
        } catch (recordError) {
            const reason = recordError.response?.status === 404
                ? '404 not_found'
                : recordError.message;
            console.error(`[inbound-sync] Error for ${record.invoice_number}:`, recordError.message);
            failures.push({
                invoice_number: record.invoice_number,
                reason
            });
            onProgress?.({
                current,
                total,
                invoice_number: record.invoice_number,
                status: 'failed',
                reason
            });
        }
    }

    return emptyBackfillResult({
        processed: batch.length,
        successCount,
        failedCount: failures.length,
        pendingCount,
        remaining,
        failures
    });
}

module.exports = {
    ...inboundSyncHelpers,
    getStuckOutboundRecords,
    getMissingInboundOutboundRecords,
    backfillStuckOutbound
};
