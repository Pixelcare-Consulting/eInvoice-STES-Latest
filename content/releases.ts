export type ReleaseNoteType = 'feature' | 'improvement' | 'fix';

export interface ReleaseNoteItem {
  type: ReleaseNoteType;
  items: string[];
}

export interface ReleaseNote {
  version: string;
  date: string;
  title: string;
  notes: ReleaseNoteItem[];
}

/**
 * End-user release notes.
 * Order within each release: feature → improvement → fix.
 * Same-day updates are consolidated into a single version entry.
 */
export const releases: ReleaseNote[] = [
  {
    version: '1.2.7',
    date: '2026-09-14',
    title: 'Inbound refresh for new invoices',
    notes: [
      {
        type: 'feature',
        items: [
          'Newly submitted invoices and credit notes now show in Inbound after you click Refresh, even when MyInvois is still finishing a few of them.',
        ],
      },
      {
        type: 'improvement',
        items: [
          'Refresh now names invoices that could not be copied and tells you when some are still validating, instead of a generic error after a successful sync.',
        ],
      },
      {
        type: 'fix',
        items: [
          'Valid invoices that were missing from Inbound after Refresh are copied in correctly, including credit notes that were previously skipped.',
        ],
      },
    ],
  },
  {
    version: '1.2.6',
    date: '2026-08-24',
    title: 'Invoice PDF blank reference lines',
    notes: [
      {
        type: 'fix',
        items: [
          'Invoice PDF copies now keep blank (NA) reference lines in place, so purchase order and delivery order numbers stay in the correct slots when more than one line is NA.',
        ],
      },
    ],
  },
  {
    version: '1.2.5',
    date: '2026-08-20',
    title: 'Invoice PDF refresh',
    notes: [
      {
        type: 'fix',
        items: [
          'Invoice PDF copies now refresh correctly after you resubmit an invoice, so reference numbers match what LHDN has on file.',
        ],
      },
      {
        type: 'improvement',
        items: [
          'Document Details now includes Regenerate PDF and Print buttons for a more reliable PDF copy.',
        ],
      },
    ],
  },
  {
    version: '1.2.4',
    date: '2026-08-20',
    title: 'Invoice PDF reference order',
    notes: [
      {
        type: 'fix',
        items: [
          'Invoice PDF copies now show exemption certificate, customer purchase order, and delivery order numbers in the same order as entered in SAP, including when the first line is marked NA.',
        ],
      },
    ],
  },
  {
    version: '1.2.3',
    date: '2026-08-20',
    title: 'Invoice reference submission and PDF',
    notes: [
      {
        type: 'fix',
        items: [
          'Exemption certificate, customer purchase order, and delivery order numbers are now sent correctly to LHDN and appear on invoice PDF copies instead of showing blank or NA.',
        ],
      },
    ],
  },
  {
    version: '1.2.2',
    date: '2026-08-20',
    title: 'Invoice PDF document references',
    notes: [
      {
        type: 'improvement',
        items: [
          'Invoice PDF copies now fill Exemption Certificate, customer purchase order, and delivery order numbers from the extra document-reference lines, including when those numbers are stored in the description field.',
        ],
      },
    ],
  },
  {
    version: '1.2.1',
    date: '2026-08-19',
    title: 'Portal start after updates',
    notes: [
      {
        type: 'fix',
        items: [
          'The portal could fail to start after installing updates. Installing the latest package now completes reliably so the portal can start as expected.',
        ],
      },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-08-18',
    title: 'LHDN MyInvois SDK 1.0 compliance',
    notes: [
      {
        type: 'feature',
        items: [
          'Stronger checks for invoice amounts, passport IDs, and field length limits before submission',
          'Foreign-currency invoices now require a valid exchange rate to Malaysian Ringgit',
        ],
      },
      {
        type: 'improvement',
        items: [
          'Buyer and delivery party IDs now support BRN, NRIC, passport, and army identification types',
          'Clearer validation messages when addresses, postcodes, state codes, or dates are incomplete or invalid',
          'When LHDN rejects an invoice, you now see what is wrong, why it matters, and which field to fix before resubmitting',
        ],
      },
      {
        type: 'fix',
        items: [
          'Tax-exempt lines can now include the exempted tax amount with a reason, matching current LHDN guidance',
          'Stopped filling missing address and date fields with placeholder “NA” values that caused rejections',
        ],
      },
    ],
  },
];
