// Release notes shown to research centre staff after the app updates.
//
// Add a new entry at the top whenever the version in package.json is bumped.
// Keep this list cumulative: someone jumping several releases sees every entry
// between their old version and the new one, so never delete old entries.
//
// Notes are bundled with the app rather than fetched, which guarantees a user
// can never see notes that disagree with the code they are running.
export const CHANGELOG = [
  {
    version: '2.2.9',
    date: '2026-11-27',
    notes: [
      'Document Submissions reports can now be exported as a Word document, with the same sections, grouping and charts as the PDF.',
      'The Overdue tab has a new "Export Word" button.',
      'Word exports use portrait A4 and can be edited before sharing.',
    ],
  },
  {
    version: '2.2.8',
    date: '2026-11-27',
    notes: [
      'Support tickets from students who are not signed in now show the registration number they gave.',
      'If the number matches a student, the ticket shows their name (linked to their profile), school and supervisors. If it does not match, the ticket is flagged "Registration number not found".',
      'The tickets table and its Excel export have a new Reg. No. column.',
    ],
  },
  {
    version: '2.2.7',
    date: '2026-11-27',
    notes: [
      'Students who have never submitted now show their email and phone number, so the team can reach them directly.',
      '"Mark contacted" records the date, how the student was contacted (call, email, SMS, WhatsApp or in person) and an optional note. The full history is kept.',
      'Students contacted more than 14 days ago who still have not submitted are marked "Contact again".',
      'Filter the list by contact status, and copy all the listed emails at once.',
      'Exports include contact details and follow-up history. "Only items needing action" now leaves out students contacted in the last 14 days.',
      'The Document Submissions page no longer shows a "Last login" line under its title.',
    ],
  },
  {
    version: '2.2.6',
    date: '2026-11-26',
    notes: [
      '"Overdue Documents" is now "Document Submissions", with a new Summary tab alongside the overdue list.',
      'The Summary shows how many supervised students have submitted or never submitted, and how many documents are reviewed, waiting, or overdue, with a breakdown by supervisor.',
      'Students given a supervisor in the last 30 days are marked "New", so they are not mistaken for students who need following up.',
      'Charts show documents per month, students who have or have not submitted, documents by type, and documents by supervisor.',
      'Filter by period, school, campus, supervisor or cohort.',
      'Export report lets you choose PDF or Excel, which sections to include, and whether to list everything or only what needs action.',
      'Exports can include a detailed list of every document, grouped by student or by supervisor.',
    ],
  },
  {
    version: '2.2.5',
    date: '2026-11-11',
    notes: [
      'A student\'s User Access tab now has a "Send reset link" button that emails them a link to choose their own password.',
      'The System Status Report now counts student password resets: requested, sent by staff, and completed.',
    ],
  },
  {
    version: '2.2.3',
    date: '2026-09-28',
    notes: [
      'Settings now has a "Check for updates" button that tells you when a new version is ready to install.',
      'The update reminder no longer disappears for the rest of the session after you dismiss it.',
      'You now see release notes like these each time the app updates.',
      'If an update ever gets stuck, Settings has a "Clear cache & reload" option.',
    ],
  },
  {
    version: '2.2.2',
    date: '2026-09-25',
    notes: [
      'You can now search the list of recent supervisor changes to find the one you are looking for.',
      'Registration numbers no longer keep stray spaces when they are copied in or pasted.',
      'Full names entered as all lower case are now capitalised automatically.',
    ],
  },
  {
    version: '2.2.1',
    date: '2026-09-17',
    notes: [
      'Routine maintenance release. No functional changes.',
    ],
  },
  {
    version: '2.2.0',
    date: '2026-09-16',
    notes: [
      'A supervisor change now has to declare what type of change it is, and it is checked for correctness before it goes through.',
      'Study mode now covers evening and weekend schedules, not just weekdays.',
    ],
  },
];
