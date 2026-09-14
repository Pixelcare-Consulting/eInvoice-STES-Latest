function normalizeSubmissionOverallStatus(status) {
  return String(status || '').toLowerCase().replace(/\s+/g, '');
}

function classifySubmissionOverallStatus(status) {
  const compact = normalizeSubmissionOverallStatus(status);
  switch (compact) {
    case 'valid':
      return { compact, canonical: 'valid', isFinal: true, isPending: false };
    case 'invalid':
      return { compact, canonical: 'invalid', isFinal: true, isPending: false };
    case 'partiallyvalid':
      return { compact, canonical: 'partially valid', isFinal: true, isPending: false };
    case 'inprogress':
    case 'submitted':
      return { compact, canonical: 'in_progress', isFinal: false, isPending: true };
    default:
      return { compact, canonical: status || '', isFinal: false, isPending: false };
  }
}

module.exports = {
  normalizeSubmissionOverallStatus,
  classifySubmissionOverallStatus
};
