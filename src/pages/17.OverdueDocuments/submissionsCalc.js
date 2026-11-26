// Pure calculations for the Document Submissions summary. Input is the payload of
// GET /management/documents/submissions-summary; nothing here touches React.

const DAY_MS = 24 * 60 * 60 * 1000;

export const SOURCE_LABELS = {
  RECORDED: 'Recorded when the supervisor was assigned',
  STATUS: 'Estimated from the student\'s first "Normal Progress" status',
  ADDED: 'Not recorded; date the student was added to DRIMS',
};

const toTime = (d) => (d ? new Date(d).getTime() : null);
const daysBetween = (a, b) => Math.floor((b - a) / DAY_MS);

export const supervisorLabel = (sup) => (sup ? [sup.title, sup.name].filter(Boolean).join(' ') : 'Unknown supervisor');

/** Resolves a period key (or custom range) to [fromMs | null, toMs | null]. */
export const periodRange = (period, customFrom, customTo, now = Date.now()) => {
  switch (period) {
    case '30d': return [now - 30 * DAY_MS, null];
    case '90d': return [now - 90 * DAY_MS, null];
    case 'year': return [new Date(new Date(now).getFullYear(), 0, 1).getTime(), null];
    case 'custom': return [
      customFrom ? new Date(`${customFrom}T00:00:00`).getTime() : null,
      customTo ? new Date(`${customTo}T23:59:59.999`).getTime() : null,
    ];
    default: return [null, null];
  }
};

/**
 * Builds every number and table the Summary tab shows.
 * filters: { schoolId, campusId, supervisorId, cohort, from, to }  (from/to in ms or null)
 */
export const buildSummary = (data, filters, now = Date.now()) => {
  const reviewSlaDays = data?.meta?.reviewSlaDays ?? 14;
  const recentDays = data?.meta?.recentDays ?? 30;
  const recontactDays = data?.meta?.recontactDays ?? 14;
  const supervisorsById = new Map((data?.supervisors || []).map((s) => [s.id, s]));
  const { schoolId, campusId, supervisorId, cohort, from, to } = filters;

  // A document counts for a supervisor when it was sent to them, or sent to no one in particular.
  const docIsFor = (doc, supId) => !doc.supervisorId || doc.supervisorId === supId;
  const inPeriod = (doc) => {
    const t = toTime(doc.createdAt);
    return (from == null || t >= from) && (to == null || t <= to);
  };

  const describeDocs = (docs) => {
    let reviewed = 0, pending = 0, overdue = 0, last = null;
    for (const d of docs) {
      const created = toTime(d.createdAt);
      if (last == null || created > last) last = created;
      if (d.reviewedAt) {
        reviewed += 1;
      } else if (daysBetween(created, now) > reviewSlaDays) {
        overdue += 1;
      } else {
        pending += 1;
      }
    }
    return { submitted: docs.length, reviewed, pending, overdue, lastSubmittedAt: last };
  };

  const students = (data?.students || [])
    .filter((s) => !schoolId || s.school?.id === schoolId)
    .filter((s) => !campusId || s.campus?.id === campusId)
    .filter((s) => !cohort || s.cohort === cohort)
    .filter((s) => !supervisorId || s.supervisors.some((x) => x.id === supervisorId))
    .map((s) => {
      const docs = s.documents.filter((d) => inPeriod(d) && (!supervisorId || docIsFor(d, supervisorId)));
      const since = toTime(s.supervisedSince);
      const daysSupervised = since == null ? null : daysBetween(since, now);
      // Main supervisor first, then the rest in assignment order.
      const sups = [...s.supervisors].sort((a, b) => (b.role === 'MAIN') - (a.role === 'MAIN'));
      return {
        ...s,
        periodDocuments: docs,
        stats: describeDocs(docs),
        daysSupervised,
        isNew: daysSupervised != null && daysSupervised <= recentDays,
        contact: describeContacts(s.contacts || [], recontactDays, now),
        supervisorNames: sups.map((x) => supervisorLabel(supervisorsById.get(x.id))),
      };
    });

  const submitted = students.filter((s) => s.stats.submitted > 0);
  const notSubmitted = students.filter((s) => s.stats.submitted === 0);
  const countContact = (state) => notSubmitted.filter((s) => s.contact.state === state).length;
  const allDocs = students.flatMap((s) => s.periodDocuments);
  const docStats = describeDocs(allDocs);

  // Per supervisor: their students, and those students' documents meant for them.
  const supRows = new Map();
  for (const s of students) {
    for (const { id } of s.supervisors) {
      if (supervisorId && id !== supervisorId) continue;
      if (!supRows.has(id)) {
        supRows.set(id, { id, name: supervisorLabel(supervisorsById.get(id)), students: 0, submittedStudents: 0, notSubmitted: 0, notSubmittedNew: 0, docs: [] });
      }
      const row = supRows.get(id);
      const docs = s.periodDocuments.filter((d) => docIsFor(d, id));
      row.students += 1;
      row.docs.push(...docs);
      if (s.stats.submitted > 0) row.submittedStudents += 1;
      else {
        row.notSubmitted += 1;
        if (s.isNew) row.notSubmittedNew += 1;
      }
    }
  }
  const bySupervisor = [...supRows.values()].map(({ docs, ...row }) => ({ ...row, ...describeDocs(docs) })).sort((a, b) => b.overdue - a.overdue || b.notSubmitted - a.notSubmitted || a.name.localeCompare(b.name));

  // Top 10 supervisors by overdue, then by documents, for the chart.
  const supervisorChart = [...bySupervisor]
    .sort((a, b) => b.overdue - a.overdue || b.submitted - a.submitted)
    .slice(0, 10)
    .map((r) => ({ name: r.name, Reviewed: r.reviewed, Waiting: r.pending, Overdue: r.overdue }));

  // One row per submitted document, for the detailed report.
  const statusOf = (d) => {
    if (d.reviewedAt) return 'Reviewed';
    return daysBetween(toTime(d.createdAt), now) > reviewSlaDays ? 'Overdue' : 'Waiting';
  };
  const documents = students.flatMap((s) => s.periodDocuments.map((d) => {
    const status = statusOf(d);
    return {
      id: d.id,
      student: s,
      title: d.title,
      type: (d.type || 'OTHER').toUpperCase(),
      createdAt: d.createdAt,
      reviewedAt: d.reviewedAt,
      status,
      daysWaiting: status === 'Reviewed' ? null : daysBetween(toTime(d.createdAt), now),
      sentToId: d.supervisorId || null,
      sentTo: d.supervisorId ? supervisorLabel(supervisorsById.get(d.supervisorId)) : 'Any supervisor',
      // Supervisors this document counts for (same rule as the By supervisor table).
      forSupervisorIds: s.supervisors.map((x) => x.id).filter((id) => docIsFor(d, id) && (!supervisorId || id === supervisorId)),
    };
  })).sort((a, b) => toTime(b.createdAt) - toTime(a.createdAt));

  // Chart data.
  const monthKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const months = new Map();
  if (documents.length) {
    const first = new Date(Math.min(...documents.map((d) => toTime(d.createdAt))));
    const last = new Date(to != null ? Math.min(to, now) : now);
    for (let d = new Date(first.getFullYear(), first.getMonth(), 1); d <= last; d.setMonth(d.getMonth() + 1)) {
      months.set(monthKey(d), { month: monthKey(d), Reviewed: 0, Waiting: 0, Overdue: 0 });
    }
    for (const doc of documents) {
      const bucket = months.get(monthKey(doc.createdAt));
      if (bucket) bucket[doc.status] += 1;
    }
  }
  const typeCounts = new Map();
  for (const d of documents) typeCounts.set(d.type, (typeCounts.get(d.type) || 0) + 1);

  return {
    reviewSlaDays,
    recentDays,
    recontactDays,
    documents,
    charts: {
      // At most the last 24 months so bars stay readable.
      monthly: [...months.values()].slice(-24),
      students: {
        Submitted: submitted.length,
        'Never submitted (new)': notSubmitted.filter((s) => s.isNew).length,
        'Never submitted (follow-up)': notSubmitted.filter((s) => !s.isNew).length,
      },
      supervisors: supervisorChart,
      types: [...typeCounts.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
    },
    totals: {
      students: students.length,
      submitted: submitted.length,
      notSubmitted: notSubmitted.length,
      notSubmittedNew: notSubmitted.filter((s) => s.isNew).length,
      newStudents: students.filter((s) => s.isNew).length,
      documents: docStats.submitted,
      reviewed: docStats.reviewed,
      pending: docStats.pending,
      overdue: docStats.overdue,
      notReviewed: docStats.pending + docStats.overdue,
      // Follow-up contacts, among students who have not submitted.
      contacted: countContact('CONTACTED'),
      contactAgain: countContact('AGAIN'),
      notContacted: countContact('NONE'),
    },
    bySupervisor,
    // Longest without a submission first: they need following up most.
    notSubmitted: [...notSubmitted].sort((a, b) => (b.daysSupervised ?? -1) - (a.daysSupervised ?? -1)),
    submitted: [...submitted].sort((a, b) => b.stats.overdue - a.stats.overdue || (b.stats.lastSubmittedAt ?? 0) - (a.stats.lastSubmittedAt ?? 0)),
  };
};

export const CONTACT_METHOD_LABELS = {
  CALL: 'Call',
  EMAIL: 'Email',
  SMS: 'SMS',
  WHATSAPP: 'WhatsApp',
  IN_PERSON: 'In person',
};

export const CONTACT_STATE_LABELS = {
  NONE: 'Not contacted',
  CONTACTED: 'Contacted',
  AGAIN: 'Contact again',
};

/**
 * Contact status from a student's contact history (newest first):
 * NONE = never contacted; CONTACTED = last contact within recontactDays; AGAIN = older than that.
 */
export function describeContacts(contacts, recontactDays, now = Date.now()) {
  const sorted = [...contacts].sort((a, b) => toTime(b.contactedAt) - toTime(a.contactedAt));
  const last = sorted[0] || null;
  if (!last) return { state: 'NONE', last: null, count: 0, history: [], daysSince: null };
  const daysSince = daysBetween(toTime(last.contactedAt), now);
  return { state: daysSince > recontactDays ? 'AGAIN' : 'CONTACTED', last, count: sorted.length, history: sorted, daysSince };
}

export const pctOf = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

export const STATUS_COLORS = { Reviewed: '#2E9E5B', Waiting: '#E0A526', Overdue: '#D64545' };
export const STUDENT_COLORS = { Submitted: '#2E9E5B', 'Never submitted (new)': '#3B82F6', 'Never submitted (follow-up)': '#E0A526' };
export const BRAND = '#23388F';

export const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  return `${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[m - 1]} ${String(y).slice(-2)}`;
};

/** Keeps only what needs action: overdue documents, students still to contact, supervisors with overdue or follow-ups. */
export const actionOnly = (summary) => ({
  ...summary,
  bySupervisor: summary.bySupervisor.filter((r) => r.overdue > 0 || r.notSubmitted - r.notSubmittedNew > 0),
  // Still needs contacting: not new, and not contacted in the last recontactDays.
  notSubmitted: summary.notSubmitted.filter((s) => !s.isNew && s.contact.state !== 'CONTACTED'),
  submitted: summary.submitted.filter((s) => s.stats.overdue > 0),
  documents: summary.documents.filter((d) => d.status === 'Overdue'),
});
