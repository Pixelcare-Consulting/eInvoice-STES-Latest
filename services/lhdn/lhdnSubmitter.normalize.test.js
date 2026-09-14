const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeSubmissionOverallStatus,
  classifySubmissionOverallStatus
} = require('./submissionStatus');

function expect(actual) {
  return {
    toBe(expected) {
      assert.strictEqual(actual, expected);
    },
    toEqual(expected) {
      assert.deepStrictEqual(actual, expected);
    }
  };
}

describe('normalizeSubmissionOverallStatus', () => {
  it('strips spaces and lowercases InProgress', () => {
    expect(normalizeSubmissionOverallStatus('InProgress')).toBe('inprogress');
    expect(normalizeSubmissionOverallStatus('in progress')).toBe('inprogress');
    expect(normalizeSubmissionOverallStatus('IN PROGRESS')).toBe('inprogress');
  });

  it('strips spaces for PartiallyValid', () => {
    expect(normalizeSubmissionOverallStatus('PartiallyValid')).toBe('partiallyvalid');
    expect(normalizeSubmissionOverallStatus('partially valid')).toBe('partiallyvalid');
  });
});

describe('classifySubmissionOverallStatus', () => {
  it('treats InProgress as pending instead of an invalid 200 format', () => {
    expect(classifySubmissionOverallStatus('InProgress')).toEqual({
      compact: 'inprogress',
      canonical: 'in_progress',
      isFinal: false,
      isPending: true
    });
  });

  it('treats PartiallyValid as a final status', () => {
    expect(classifySubmissionOverallStatus('PartiallyValid')).toEqual({
      compact: 'partiallyvalid',
      canonical: 'partially valid',
      isFinal: true,
      isPending: false
    });
  });

  it('treats Valid and Invalid as final statuses', () => {
    assert.equal(classifySubmissionOverallStatus('VALID').isFinal, true);
    expect(classifySubmissionOverallStatus('Invalid').canonical).toBe('invalid');
  });
});
