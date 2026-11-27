import { format } from 'date-fns';
import * as xlsx from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { pctOf, SOURCE_LABELS, STATUS_COLORS, STUDENT_COLORS, BRAND, monthLabel, actionOnly, supervisorLabel, CONTACT_METHOD_LABELS, CONTACT_STATE_LABELS } from './submissionsCalc';

/*
 * Document Submissions export. `options` comes from the export dialog:
 *   { format: 'pdf' | 'excel' | 'word',
 *     sections: { summary, charts, supervisors, notSubmitted, submitted, details },
 *     scope: 'all' | 'action',
 *     groupBy: 'student' | 'supervisor' }
 */

export const SECTION_LABELS = {
  summary: 'Summary figures',
  charts: 'Charts',
  supervisors: 'By supervisor',
  notSubmitted: 'Students who never submitted',
  submitted: 'Students who submitted',
  details: 'Document details',
};

const day = (d) => (d ? format(new Date(d), 'yyyy-MM-dd') : '—');
const stamp = () => format(new Date(), 'yyyyMMdd_HHmmss');
const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/* ---------- rows shared by Excel and PDF ---------- */

const summaryRows = (summary) => {
  const t = summary.totals;
  return [
    ['Supervised students', t.students],
    [`  supervised for ${summary.recentDays} days or less (new)`, t.newStudents],
    ['Students who submitted', `${t.submitted} (${pctOf(t.submitted, t.students)}%)`],
    ['Students who never submitted', `${t.notSubmitted} (${pctOf(t.notSubmitted, t.students)}%)`],
    ['  of which new', t.notSubmittedNew],
    ['  of which need follow-up', t.notSubmitted - t.notSubmittedNew],
    ['Documents submitted', t.documents],
    ['Documents reviewed', `${t.reviewed} (${pctOf(t.reviewed, t.documents)}%)`],
    ['Documents not reviewed', t.notReviewed],
    [`  waiting (within ${summary.reviewSlaDays} days)`, t.pending],
    [`  overdue (over ${summary.reviewSlaDays} days)`, t.overdue],
  ];
};

const supervisorHead = ['Supervisor', 'Students', 'Submitted', 'Never submitted', 'Never submitted (new)', 'Documents', 'Reviewed', 'Waiting', 'Overdue'];
const supervisorRow = (r) => [r.name, r.students, r.submittedStudents, r.notSubmitted, r.notSubmittedNew, r.submitted, r.reviewed, r.pending, r.overdue];

const since = (s) => `${day(s.supervisedSince)}${s.supervisedSinceSource === 'RECORDED' ? '' : ' *'}`;
const method = (c) => (c ? CONTACT_METHOD_LABELS[c.method] || c.method : '');

// Excel: one column per field.
const notSubmittedHead = ['Student', 'Reg. No.', 'School', 'Supervisor(s)', 'Supervised since', 'Days waiting', 'New', 'Email', 'Phone',
  'Follow-up', 'Last contacted', 'How', 'Contacted by', 'Times contacted', 'Last note'];
const notSubmittedRow = (s) => {
  const c = s.contact.last;
  return [s.fullName, s.registrationNumber, s.school?.name || '—', s.supervisorNames.join('; '), since(s), s.daysSupervised ?? '—', s.isNew ? 'Yes' : '',
    s.email || '', s.phoneNumber || '', CONTACT_STATE_LABELS[s.contact.state], c ? day(c.contactedAt) : '', method(c), c?.contactedByName || '', s.contact.count, c?.note || ''];
};

// PDF: contact fields combined so the table fits a landscape page.
const notSubmittedPdfHead = ['Student', 'Reg. No.', 'Supervisor(s)', 'Supervised since', 'Days waiting', 'Email / phone', 'Follow-up'];
const notSubmittedPdfRow = (s) => {
  const c = s.contact.last;
  const followUp = c
    ? `${CONTACT_STATE_LABELS[s.contact.state]}\nLast: ${day(c.contactedAt)}, ${method(c)}, ${c.contactedByName}${s.contact.count > 1 ? ` (${s.contact.count} times)` : ''}`
    : CONTACT_STATE_LABELS.NONE;
  return [`${s.fullName}${s.isNew ? ' (New)' : ''}`, s.registrationNumber, s.supervisorNames.join('; '), since(s), s.daysSupervised ?? '—',
    [s.email, s.phoneNumber].filter(Boolean).join('\n') || '—', followUp];
};

const submittedHead = ['Student', 'Reg. No.', 'School', 'Supervisor(s)', 'Documents', 'Reviewed', 'Waiting', 'Overdue', 'Last submission', 'New'];
const submittedRow = (s) => [s.fullName, s.registrationNumber, s.school?.name || '—', s.supervisorNames.join('; '), s.stats.submitted, s.stats.reviewed, s.stats.pending, s.stats.overdue, day(s.stats.lastSubmittedAt), s.isNew ? 'Yes' : ''];

/** Groups document rows by student or by supervisor (a document sent to no one in particular appears under each of the student's supervisors). */
const groupDocuments = (summary, groupBy, supervisorsById) => {
  const groups = new Map();
  const add = (key, label, doc) => {
    if (!groups.has(key)) groups.set(key, { label, docs: [] });
    groups.get(key).docs.push(doc);
  };
  for (const d of summary.documents) {
    if (groupBy === 'supervisor') {
      for (const id of d.forSupervisorIds) add(id, supervisorLabel(supervisorsById.get(id)), d);
    } else {
      const s = d.student;
      add(s.id, `${s.fullName}  ·  ${s.registrationNumber}  ·  ${s.school?.name || 'No school'}  ·  Supervisor(s): ${s.supervisorNames.join(', ')}`, d);
    }
  }
  return [...groups.values()]
    .map((g) => ({ ...g, docs: g.docs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) }))
    .sort((a, b) => a.label.localeCompare(b.label));
};

const detailHead = (groupBy) => (groupBy === 'supervisor'
  ? ['Student', 'Reg. No.', 'Type', 'Title', 'Submitted', 'Reviewed on', 'Status', 'Days waiting']
  : ['Type', 'Title', 'Sent to', 'Submitted', 'Reviewed on', 'Status', 'Days waiting']);
const detailRow = (d, groupBy) => (groupBy === 'supervisor'
  ? [d.student.fullName, d.student.registrationNumber, d.type, d.title || '—', day(d.createdAt), day(d.reviewedAt), d.status, d.daysWaiting ?? '']
  : [d.type, d.title || '—', d.sentTo, day(d.createdAt), day(d.reviewedAt), d.status, d.daysWaiting ?? '']);

/* ---------- Excel ---------- */

const exportExcel = (summary, options, filterText, supervisorsById) => {
  const { sections, groupBy, scope } = options;
  const wb = xlsx.utils.book_new();
  const sheet = (name, rows) => xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(rows), name);

  sheet('Report info', [
    ['Report', 'Document Submissions'],
    ['Filters', filterText],
    ['Rows', scope === 'action' ? 'Only items needing action' : 'All'],
    ['Generated', format(new Date(), 'dd MMM yyyy HH:mm')],
    ['Scope', 'Students still studying (not graduated or deregistered) with at least one supervisor'],
    ['New', `Supervised for ${summary.recentDays} days or less`],
    ['Overdue', `Not reviewed after ${summary.reviewSlaDays} days`],
    ['*', 'Supervised-since date estimated (assignment dates were not recorded before this release)'],
    ['Contact again', `Last follow-up contact was more than ${summary.recontactDays} days ago`],
    ['Personal data', 'Contains student contact details. Share only with staff who need them.'],
    ...(sections.charts ? [['Charts', 'Charts are included in the PDF export only']] : []),
  ]);
  if (sections.summary) sheet('Summary', [['Metric', 'Value'], ...summaryRows(summary)]);
  if (sections.supervisors) sheet('By supervisor', [supervisorHead, ...summary.bySupervisor.map(supervisorRow)]);
  if (sections.notSubmitted) sheet('Never submitted', [[...notSubmittedHead, 'Date source'], ...summary.notSubmitted.map((s) => [...notSubmittedRow(s), SOURCE_LABELS[s.supervisedSinceSource]])]);
  if (sections.submitted) sheet('Submitted', [submittedHead, ...summary.submitted.map(submittedRow)]);
  if (sections.details) {
    const groups = groupDocuments(summary, groupBy, supervisorsById);
    const rows = groupBy === 'supervisor'
      ? [['Supervisor', ...detailHead('supervisor')], ...groups.flatMap((g) => g.docs.map((d) => [g.label, ...detailRow(d, 'supervisor')]))]
      : [['Student', 'Reg. No.', 'School', 'Supervisor(s)', ...detailHead('student')],
        ...groups.flatMap((g) => g.docs.map((d) => [d.student.fullName, d.student.registrationNumber, d.student.school?.name || '—', d.student.supervisorNames.join('; '), ...detailRow(d, 'student')]))];
    sheet('Document details', rows);
  }
  xlsx.writeFile(wb, `Document_Submissions_${stamp()}.xlsx`);
};

/* ---------- PDF ---------- */

const MARGIN = 14;
const MUTED = [98, 98, 99];
const GRID = [225, 228, 235];

class Pdf {
  constructor() {
    this.doc = new jsPDF('l', 'mm', 'a4');
    this.pageWidth = this.doc.internal.pageSize.getWidth();
    this.pageHeight = this.doc.internal.pageSize.getHeight();
    this.width = this.pageWidth - MARGIN * 2;
    this.y = 20;
  }

  ensureSpace(h) {
    if (this.y + h > this.pageHeight - 12) {
      this.doc.addPage();
      this.y = 18;
    }
  }

  heading(text, note) {
    this.ensureSpace(note ? 30 : 24);
    const { doc } = this;
    doc.setFillColor(...hexToRgb(BRAND));
    doc.rect(MARGIN, this.y - 4.5, 1.5, 6, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(20, 20, 20);
    doc.text(text, MARGIN + 4, this.y);
    this.y += 4;
    if (note) {
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED);
      const lines = doc.splitTextToSize(note, this.width);
      doc.text(lines, MARGIN, this.y + 1);
      this.y += lines.length * 3.5 + 1;
    }
  }

  table(head, body, extra = {}) {
    autoTable(this.doc, {
      startY: this.y,
      head: [head],
      body,
      styles: { fontSize: 8, cellPadding: 1.6 },
      headStyles: { fillColor: hexToRgb(BRAND) },
      alternateRowStyles: { fillColor: [245, 247, 250] },
      margin: { left: MARGIN, right: MARGIN, top: 16 },
      ...extra,
    });
    this.y = this.doc.lastAutoTable.finalY + 10;
  }

  legend(x, y, entries) {
    const { doc } = this;
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED);
    let lx = x;
    entries.forEach(([name, color]) => {
      doc.setFillColor(...hexToRgb(color));
      doc.rect(lx, y - 2.5, 3, 3, 'F');
      doc.text(name, lx + 4.5, y);
      lx += doc.getTextWidth(name) + 11;
    });
  }

  chartTitle(x, y, title) {
    this.doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(30, 30, 30);
    this.doc.text(title, x, y);
  }

  /** Stacked vertical bars, one per category. Returns the y below the chart. */
  columnChart({ x, y, w, h, title, categories, series }) {
    const { doc } = this;
    this.chartTitle(x, y, title);
    this.legend(x, y + 5.5, series.map((s) => [s.name, s.color]));
    const top = y + 12;
    const left = x + 9;
    const width = w - 9;
    const totals = categories.map((_, i) => series.reduce((sum, s) => sum + s.values[i], 0));
    const max = Math.max(1, ...totals);
    doc.setDrawColor(...GRID).setLineWidth(0.15);
    doc.setFont('helvetica', 'normal').setFontSize(6.5).setTextColor(...MUTED);
    [0, 0.5, 1].forEach((f) => {
      const gy = top + h - f * h;
      doc.line(left, gy, left + width, gy);
      doc.text(String(Math.round(f * max)), left - 1.5, gy + 1, { align: 'right' });
    });
    const slot = width / Math.max(1, categories.length);
    const barW = Math.min(12, slot * 0.65);
    const every = Math.ceil(categories.length / 14);
    categories.forEach((label, i) => {
      let stackTop = top + h;
      series.forEach((s) => {
        const v = s.values[i];
        if (!v) return;
        const bh = (v / max) * h;
        doc.setFillColor(...hexToRgb(s.color));
        doc.rect(left + i * slot + (slot - barW) / 2, stackTop - bh, barW, bh, 'F');
        stackTop -= bh;
      });
      if (totals[i]) {
        doc.setFontSize(6.5).setTextColor(60, 60, 60);
        doc.text(String(totals[i]), left + i * slot + slot / 2, stackTop - 1, { align: 'center' });
      }
      if (i % every === 0) {
        doc.setFontSize(6.5).setTextColor(...MUTED);
        doc.text(label, left + i * slot + slot / 2, top + h + 4, { align: 'center' });
      }
    });
    return top + h + 8;
  }

  /** Stacked horizontal bars, one per row. Returns the y below the chart. */
  barChart({ x, y, w, title, rows, series, labelWidth = 48, rowH = 6, showLegend = true }) {
    const { doc } = this;
    this.chartTitle(x, y, title);
    let top = y + 3;
    if (showLegend) {
      this.legend(x, y + 5.5, series.map((s) => [s.name, s.color]));
      top = y + 8;
    }
    const left = x + labelWidth;
    const width = w - labelWidth - 10;
    const max = Math.max(1, ...rows.map((r) => r.values.reduce((a, b) => a + b, 0)));
    rows.forEach((r, i) => {
      const ry = top + i * rowH;
      doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(50, 50, 50);
      const label = doc.splitTextToSize(r.label, labelWidth - 2)[0];
      doc.text(label, left - 2, ry + rowH / 2 + 1, { align: 'right' });
      let bx = left;
      r.values.forEach((v, j) => {
        if (!v) return;
        const bw = (v / max) * width;
        doc.setFillColor(...hexToRgb(series[j].color));
        doc.rect(bx, ry + 1, bw, rowH - 2, 'F');
        bx += bw;
      });
      const total = r.values.reduce((a, b) => a + b, 0);
      doc.setFontSize(6.5).setTextColor(60, 60, 60);
      doc.text(String(total), bx + 1.5, ry + rowH / 2 + 1);
    });
    return top + rows.length * rowH + 6;
  }

  save(name) {
    const { doc } = this;
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i += 1) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...MUTED);
      doc.text(`Document Submissions  ·  page ${i} of ${pages}`, this.pageWidth - MARGIN, this.pageHeight - 6, { align: 'right' });
    }
    doc.save(name);
  }
}

const statusCellColor = (statusCol) => (data) => {
  if (data.section !== 'body' || data.column.index !== statusCol) return;
  const color = STATUS_COLORS[data.cell.raw];
  if (color) {
    data.cell.styles.textColor = hexToRgb(color);
    data.cell.styles.fontStyle = 'bold';
  }
};

const STATUS_KEYS = ['Reviewed', 'Waiting', 'Overdue'];

const drawCharts = (pdf, summary) => {
  const { charts } = summary;
  const statusSeries = STATUS_KEYS.map((k) => ({ name: k, color: STATUS_COLORS[k] }));
  // Keep the heading on the same page as the first chart.
  pdf.ensureSpace(charts.monthly.length ? 92 : 50);
  pdf.heading('Charts');

  if (charts.monthly.length) {
    pdf.y = pdf.columnChart({
      x: MARGIN, y: pdf.y + 4, w: pdf.width, h: 45,
      title: 'Documents submitted per month (coloured by review status today)',
      categories: charts.monthly.map((m) => monthLabel(m.month)),
      series: statusSeries.map((s) => ({ ...s, values: charts.monthly.map((m) => m[s.name]) })),
    });
  }

  // Students and document types side by side.
  const half = (pdf.width - 10) / 2;
  const typeRows = charts.types.slice(0, 8);
  pdf.ensureSpace(22 + Math.max(2, typeRows.length) * 6);
  const studentKeys = Object.keys(charts.students);
  const startY = pdf.y + 4;
  const yStudents = pdf.barChart({
    x: MARGIN, y: startY, w: half, title: 'Supervised students', labelWidth: 18, rowH: 9,
    rows: [{ label: 'Students', values: studentKeys.map((k) => charts.students[k]) }],
    series: studentKeys.map((k) => ({ name: k, color: STUDENT_COLORS[k] })),
  });
  const yTypes = typeRows.length ? pdf.barChart({
    x: MARGIN + half + 10, y: startY, w: half, title: 'Documents by type', showLegend: false, labelWidth: 30,
    rows: typeRows.map((t) => ({ label: t.type, values: [t.count] })),
    series: [{ name: 'Documents', color: BRAND }],
  }) : startY;
  pdf.y = Math.max(yStudents, yTypes) + 2;

  if (charts.supervisors.length) {
    pdf.ensureSpace(18 + charts.supervisors.length * 6);
    pdf.y = pdf.barChart({
      x: MARGIN, y: pdf.y + 4, w: pdf.width, labelWidth: 55,
      title: `Documents by supervisor (top ${charts.supervisors.length}, most overdue first)`,
      rows: charts.supervisors.map((r) => ({ label: r.name, values: STATUS_KEYS.map((k) => r[k]) })),
      series: statusSeries,
    }) + 4;
  }
};

const exportPdf = (summary, options, filterText, supervisorsById) => {
  const { sections, groupBy, scope } = options;
  const pdf = new Pdf();
  const { doc } = pdf;

  doc.setFont('helvetica', 'bold').setFontSize(17).setTextColor(...hexToRgb(BRAND));
  doc.text('Document Submissions Report', MARGIN, 18);
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...MUTED);
  const meta = doc.splitTextToSize(
    `${filterText}   |   Rows: ${scope === 'action' ? 'only items needing action' : 'all'}   |   Generated ${format(new Date(), 'dd MMM yyyy HH:mm')}`,
    pdf.width,
  );
  doc.text(meta, MARGIN, 24);
  doc.text(
    `Students still studying with at least one supervisor. New = supervised for ${summary.recentDays} days or less. Overdue = not reviewed after ${summary.reviewSlaDays} days.`,
    MARGIN, 24 + meta.length * 3.6,
  );
  pdf.y = 38 + meta.length * 3.6;

  if (sections.summary) {
    pdf.heading('Summary');
    pdf.table(['Metric', 'Value'], summaryRows(summary), { tableWidth: 140 });
  }
  if (sections.charts) drawCharts(pdf, summary);
  if (sections.supervisors) {
    pdf.heading(`By supervisor (${summary.bySupervisor.length})`, 'A student with more than one supervisor is counted under each. Documents count for the supervisor they were sent to.');
    pdf.table(supervisorHead, summary.bySupervisor.map(supervisorRow));
  }
  if (sections.notSubmitted) {
    pdf.heading(`Students who never submitted (${summary.notSubmitted.length})`, 'Longest-supervised first. * = supervised-since date estimated, because assignment dates were not recorded before this release.');
    pdf.table(notSubmittedPdfHead, summary.notSubmitted.map(notSubmittedPdfRow), { columnStyles: { 5: { cellWidth: 58 }, 6: { cellWidth: 62 } } });
  }
  if (sections.submitted) {
    pdf.heading(`Students who submitted (${summary.submitted.length})`);
    pdf.table(submittedHead, summary.submitted.map(submittedRow));
  }
  if (sections.details) {
    const groups = groupDocuments(summary, groupBy, supervisorsById);
    const head = detailHead(groupBy);
    const body = groups.flatMap((g) => [
      [{ content: `${g.label}   (${g.docs.length} document${g.docs.length === 1 ? '' : 's'})`, colSpan: head.length, styles: { fillColor: [228, 233, 246], fontStyle: 'bold', textColor: [25, 35, 80] } }],
      ...g.docs.map((d) => detailRow(d, groupBy)),
    ]);
    pdf.heading(
      `Document details by ${groupBy} (${summary.documents.length} document${summary.documents.length === 1 ? '' : 's'})`,
      groupBy === 'supervisor' ? 'A document not sent to a particular supervisor is listed under each of the student\'s supervisors.' : null,
    );
    if (body.length) pdf.table(head, body, { alternateRowStyles: {}, didParseCell: statusCellColor(head.indexOf('Status')) });
    else pdf.table(['Documents'], [['No documents for these filters.']]);
  }
  pdf.save(`Document_Submissions_${stamp()}.pdf`);
};

export const exportSubmissions = async (data, fullSummary, options, filterText) => {
  const summary = options.scope === 'action' ? actionOnly(fullSummary) : fullSummary;
  const supervisorsById = new Map((data?.supervisors || []).map((s) => [s.id, s]));
  if (options.format === 'excel') exportExcel(summary, options, filterText, supervisorsById);
  else if (options.format === 'word') {
    // Loaded on demand: the Word library is large and only needed here.
    const { exportSubmissionsWord } = await import('./exportSubmissionsWord');
    await exportSubmissionsWord(summary, options, filterText, supervisorsById);
  } else exportPdf(summary, options, filterText, supervisorsById);
};

// Shared with the Word export so all formats show the same columns.
export {
  day, summaryRows, supervisorHead, supervisorRow, notSubmittedPdfHead, notSubmittedPdfRow,
  submittedHead, submittedRow, groupDocuments, detailHead, detailRow,
};
