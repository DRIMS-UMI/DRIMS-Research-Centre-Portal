import { format } from 'date-fns';
import { saveAs } from 'file-saver';
import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, Packer, PageNumber,
  Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun, WidthType,
} from 'docx';
import { STATUS_COLORS, STUDENT_COLORS, BRAND, monthLabel } from './submissionsCalc';
import {
  summaryRows, supervisorHead, supervisorRow, notSubmittedPdfHead, notSubmittedPdfRow,
  submittedHead, submittedRow, groupDocuments, detailHead, detailRow,
} from './exportSubmissionsSummary';

/*
 * Word (.docx) versions of the Document Submissions report (same sections and options as
 * the PDF) and of the Overdue list. Charts are drawn on a canvas and inserted as pictures.
 */

const FONT = 'Calibri';
const BRAND_HEX = BRAND.replace('#', '');
const MUTED_HEX = '626263';
const stamp = () => format(new Date(), 'yyyyMMdd_HHmmss');

/* ---------- building blocks ---------- */

const text = (value, opts = {}) => new TextRun({ text: value == null ? '' : String(value), font: FONT, ...opts });

// A cell value may contain line breaks (e.g. "email\nphone"); each line becomes its own paragraph.
const cellParagraphs = (value, run = {}) => String(value ?? '').split('\n')
  .map((line) => new Paragraph({ spacing: { before: 20, after: 20 }, children: [text(line, { size: 16, ...run })] }));

// Portrait A4 (11906 twips wide) minus 720-twip (1.27 cm) margins each side.
const PAGE_MARGIN = 720;
const PAGE_WIDTH = 11906 - 2 * PAGE_MARGIN;
// The same width in pixels (96 dpi), for chart pictures.
const CHART_WIDTH = Math.floor((PAGE_WIDTH / 1440) * 96) - 4;

// Fixed column widths (twips) from relative weights. Without explicit widths, Google Docs,
// LibreOffice and Quick Look collapse the columns to a few characters.
const columnWidths = (count, weights, total = PAGE_WIDTH) => {
  const w = weights && weights.length === count ? weights : Array(count).fill(1);
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => Math.floor((x / sum) * total));
};

const cell = (value, { head = false, fill, color, bold, span, width } = {}) => new TableCell({
  columnSpan: span,
  width: width ? { size: width, type: WidthType.DXA } : undefined,
  shading: head ? { type: ShadingType.CLEAR, color: 'auto', fill: BRAND_HEX } : fill ? { type: ShadingType.CLEAR, color: 'auto', fill } : undefined,
  margins: { top: 40, bottom: 40, left: 80, right: 80 },
  children: cellParagraphs(value, head ? { bold: true, color: 'FFFFFF' } : { color, bold }),
});

const BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'D9DDE6' };
const BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER, insideHorizontal: BORDER, insideVertical: BORDER };

/** rows: arrays of values, or (widths) => TableRow for custom rows such as group headings. */
const table = (head, rows, { rowStyle, weights, total = PAGE_WIDTH } = {}) => {
  const widths = columnWidths(head.length, weights, total);
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: BORDERS,
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: head.map((h, j) => cell(h, { head: true, width: widths[j] })) }),
      ...rows.map((r, i) => (typeof r === 'function' ? r(widths) : new TableRow({
        cantSplit: true,
        children: r.map((v, j) => cell(v, { width: widths[j], fill: i % 2 ? 'F5F7FA' : undefined, ...(rowStyle?.(r, j) || {}) })),
      }))),
    ],
  });
};

const heading = (value) => new Paragraph({
  heading: HeadingLevel.HEADING_2,
  spacing: { before: 320, after: 120 },
  keepNext: true,
  children: [text(value, { bold: true, size: 26, color: '14142B' })],
});
const note = (value) => new Paragraph({ spacing: { after: 120 }, keepNext: true, children: [text(value, { size: 17, color: MUTED_HEX })] });
const spacer = () => new Paragraph({ spacing: { after: 80 }, children: [] });

const statusStyle = (statusCol) => (row, j) => {
  const color = j === statusCol && STATUS_COLORS[row[j]];
  return color ? { color: color.replace('#', ''), bold: true } : {};
};

const buildDocument = (children, reportName = 'Document Submissions') => new Document({
  creator: 'DRIMS',
  title: `${reportName} Report`,
  styles: { default: { document: { run: { font: FONT, size: 20 } } } },
  sections: [{
    properties: {
      page: {
        // A4 portrait
        size: { width: 11906, height: 16838 },
        margin: { top: PAGE_MARGIN, bottom: PAGE_MARGIN, left: PAGE_MARGIN, right: PAGE_MARGIN },
      },
    },
    footers: {
      default: new Footer({
        children: [new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [text(`${reportName}  ·  page `, { size: 15, color: MUTED_HEX }),
            new TextRun({ children: [PageNumber.CURRENT], size: 15, color: MUTED_HEX, font: FONT }),
            text(' of ', { size: 15, color: MUTED_HEX }),
            new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 15, color: MUTED_HEX, font: FONT })],
        })],
      }),
    },
    children,
  }],
});

const title = (value, lines) => [
  new Paragraph({ spacing: { after: 80 }, children: [text(value, { bold: true, size: 36, color: BRAND_HEX })] }),
  ...lines.map((l) => new Paragraph({ spacing: { after: 40 }, children: [text(l, { size: 17, color: MUTED_HEX })] })),
];

/* ---------- charts (canvas -> PNG) ---------- */

const CHART_FONT = '12px Calibri, Arial, sans-serif';

const toPng = (width, height, draw) => {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  draw(ctx);
  const b64 = canvas.toDataURL('image/png').split(',')[1];
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Paragraph({
    keepNext: false,
    spacing: { after: 160 },
    children: [new ImageRun({ type: 'png', data: bytes, transformation: { width, height } })],
  });
};

const legend = (ctx, x, y, entries) => {
  ctx.font = CHART_FONT;
  let lx = x;
  entries.forEach(([name, color]) => {
    ctx.fillStyle = color;
    ctx.fillRect(lx, y - 9, 10, 10);
    ctx.fillStyle = '#555';
    ctx.fillText(name, lx + 14, y);
    lx += ctx.measureText(name).width + 30;
  });
};

const chartTitle = (ctx, value) => {
  ctx.font = 'bold 14px Calibri, Arial, sans-serif';
  ctx.fillStyle = '#1E1E1E';
  ctx.fillText(value, 0, 16);
};

/** Stacked columns, one per category. */
const columnChart = ({ width, height, title: t, categories, series }) => toPng(width, height, (ctx) => {
  chartTitle(ctx, t);
  legend(ctx, 0, 38, series.map((s) => [s.name, s.color]));
  const top = 56, left = 34, bottom = height - 24, plotW = width - left - 8, plotH = bottom - top;
  const totals = categories.map((_, i) => series.reduce((sum, s) => sum + s.values[i], 0));
  const max = Math.max(1, ...totals);
  ctx.font = CHART_FONT;
  [0, 0.5, 1].forEach((f) => {
    const gy = bottom - f * plotH;
    ctx.strokeStyle = '#E1E4EB';
    ctx.beginPath(); ctx.moveTo(left, gy); ctx.lineTo(left + plotW, gy); ctx.stroke();
    ctx.fillStyle = '#777';
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(f * max)), left - 6, gy + 4);
  });
  const slot = plotW / Math.max(1, categories.length);
  const barW = Math.min(40, slot * 0.65);
  const every = Math.ceil(categories.length / 14);
  ctx.textAlign = 'center';
  categories.forEach((label, i) => {
    let y = bottom;
    const x = left + i * slot + (slot - barW) / 2;
    series.forEach((s) => {
      const v = s.values[i];
      if (!v) return;
      const h = (v / max) * plotH;
      ctx.fillStyle = s.color;
      ctx.fillRect(x, y - h, barW, h);
      y -= h;
    });
    ctx.fillStyle = '#333';
    if (totals[i]) ctx.fillText(String(totals[i]), x + barW / 2, y - 4);
    if (i % every === 0) { ctx.fillStyle = '#777'; ctx.fillText(label, x + barW / 2, bottom + 16); }
  });
  ctx.textAlign = 'left';
});

/** Stacked horizontal bars, one per row. */
const barChart = ({ width, title: t, rows, series, labelWidth = 150, rowH = 24, showLegend = true }) => {
  const top = showLegend ? 52 : 30;
  const height = top + rows.length * rowH + 8;
  return toPng(width, height, (ctx) => {
    chartTitle(ctx, t);
    if (showLegend) legend(ctx, 0, 38, series.map((s) => [s.name, s.color]));
    const plotW = width - labelWidth - 44;
    const max = Math.max(1, ...rows.map((r) => r.values.reduce((a, b) => a + b, 0)));
    ctx.font = CHART_FONT;
    rows.forEach((r, i) => {
      const y = top + i * rowH;
      ctx.fillStyle = '#333';
      ctx.textAlign = 'right';
      let label = r.label;
      while (ctx.measureText(label).width > labelWidth - 10 && label.length > 3) label = `${label.slice(0, -2)}…`;
      ctx.fillText(label, labelWidth - 8, y + rowH / 2 + 4);
      ctx.textAlign = 'left';
      let x = labelWidth;
      r.values.forEach((v, j) => {
        if (!v) return;
        const w = (v / max) * plotW;
        ctx.fillStyle = series[j].color;
        ctx.fillRect(x, y + 3, w, rowH - 6);
        x += w;
      });
      ctx.fillStyle = '#333';
      ctx.fillText(String(r.values.reduce((a, b) => a + b, 0)), x + 6, y + rowH / 2 + 4);
    });
  });
};

const STATUS_KEYS = ['Reviewed', 'Waiting', 'Overdue'];

const chartBlocks = (summary) => {
  // Canvas is only available in a browser.
  if (typeof document === 'undefined') return [note('Charts are not available in this export.')];
  const { charts } = summary;
  const statusSeries = STATUS_KEYS.map((k) => ({ name: k, color: STATUS_COLORS[k] }));
  const blocks = [heading('Charts')];
  if (charts.monthly.length) {
    blocks.push(columnChart({
      width: CHART_WIDTH, height: 260,
      title: 'Documents submitted per month (coloured by review status today)',
      categories: charts.monthly.map((m) => monthLabel(m.month)),
      series: statusSeries.map((s) => ({ ...s, values: charts.monthly.map((m) => m[s.name]) })),
    }));
  }
  const studentKeys = Object.keys(charts.students);
  blocks.push(barChart({
    width: CHART_WIDTH, title: 'Supervised students', labelWidth: 70, rowH: 30,
    rows: [{ label: 'Students', values: studentKeys.map((k) => charts.students[k]) }],
    series: studentKeys.map((k) => ({ name: k, color: STUDENT_COLORS[k] })),
  }));
  if (charts.types.length) {
    blocks.push(barChart({
      width: CHART_WIDTH, title: 'Documents by type', showLegend: false, labelWidth: 110,
      rows: charts.types.slice(0, 8).map((t) => ({ label: t.type, values: [t.count] })),
      series: [{ name: 'Documents', color: BRAND }],
    }));
  }
  if (charts.supervisors.length) {
    blocks.push(barChart({
      width: CHART_WIDTH, labelWidth: 170,
      title: `Documents by supervisor (top ${charts.supervisors.length}, most overdue first)`,
      rows: charts.supervisors.map((r) => ({ label: r.name, values: STATUS_KEYS.map((k) => r[k]) })),
      series: statusSeries,
    }));
  }
  return blocks;
};

/* ---------- Document Submissions report ---------- */

const save = async (doc, name) => saveAs(await Packer.toBlob(doc), name);

export const buildSubmissionsWord = (summary, options, filterText, supervisorsById) => {
  const { sections, groupBy, scope } = options;
  const children = title('Document Submissions Report', [
    `${filterText}   |   Rows: ${scope === 'action' ? 'only items needing action' : 'all'}   |   Generated ${format(new Date(), 'dd MMM yyyy HH:mm')}`,
    `Students still studying with at least one supervisor. New = supervised for ${summary.recentDays} days or less. Overdue = not reviewed after ${summary.reviewSlaDays} days.`,
  ]);

  if (sections.summary) {
    children.push(heading('Summary'), table(['Metric', 'Value'], summaryRows(summary), { weights: [3, 1], total: Math.round(PAGE_WIDTH * 0.7) }));
  }
  if (sections.charts) children.push(...chartBlocks(summary));
  if (sections.supervisors) {
    children.push(heading(`By supervisor (${summary.bySupervisor.length})`),
      note('A student with more than one supervisor is counted under each. Documents count for the supervisor they were sent to.'),
      table(supervisorHead, summary.bySupervisor.map(supervisorRow), { weights: [3, 1, 1, 1.2, 1.2, 1, 1, 1, 1] }));
  }
  if (sections.notSubmitted) {
    children.push(heading(`Students who never submitted (${summary.notSubmitted.length})`),
      note('Longest-supervised first. * = supervised-since date estimated, because assignment dates were not recorded before this release. Contains contact details: share only with staff who need them.'),
      table(notSubmittedPdfHead, summary.notSubmitted.map(notSubmittedPdfRow), { weights: [2.1, 2.5, 2.1, 1.3, 1, 2.6, 2.6] }));
  }
  if (sections.submitted) {
    children.push(heading(`Students who submitted (${summary.submitted.length})`),
      table(submittedHead, summary.submitted.map(submittedRow), { weights: [2.1, 2.5, 2, 2.1, 1.1, 1.1, 1, 1, 1.4, 0.7] }));
  }
  if (sections.details) {
    const groups = groupDocuments(summary, groupBy, supervisorsById);
    const head = detailHead(groupBy);
    const statusCol = head.indexOf('Status');
    children.push(heading(`Document details by ${groupBy} (${summary.documents.length} document${summary.documents.length === 1 ? '' : 's'})`));
    if (groupBy === 'supervisor') children.push(note('A document not sent to a particular supervisor is listed under each of the student\'s supervisors.'));
    if (!groups.length) children.push(note('No documents for these filters.'));
    else {
      const rows = groups.flatMap((g) => [
        (widths) => new TableRow({
          cantSplit: true,
          children: [cell(`${g.label}   (${g.docs.length} document${g.docs.length === 1 ? '' : 's'})`, {
            fill: 'E4E9F6', bold: true, color: '192350', span: head.length, width: widths.reduce((a, b) => a + b, 0),
          })],
        }),
        ...g.docs.map((d) => (widths) => {
          const r = detailRow(d, groupBy);
          return new TableRow({ cantSplit: true, children: r.map((v, j) => cell(v, { width: widths[j], ...statusStyle(statusCol)(r, j) })) });
        }),
      ]);
      const weights = groupBy === 'supervisor' ? [2.1, 2.5, 1.5, 2.7, 1.3, 1.3, 1.2, 1] : [1.5, 3.4, 2.2, 1.3, 1.3, 1.2, 1];
      children.push(table(head, rows, { weights }));
    }
  }
  children.push(spacer());
  return buildDocument(children);
};

export const exportSubmissionsWord = async (summary, options, filterText, supervisorsById) => {
  await save(buildSubmissionsWord(summary, options, filterText, supervisorsById), `Document_Submissions_${stamp()}.docx`);
};

/* ---------- Overdue list ---------- */

export const buildOverdueWord = (documents, { searchTerm } = {}) => buildDocument([
  ...title('Overdue Documents Report', [
    `Documents not reviewed within 14 days${searchTerm ? `   |   Search: "${searchTerm}"` : ''}   |   Generated ${format(new Date(), 'dd MMM yyyy HH:mm')}`,
    `Total overdue: ${documents.length}`,
  ]),
  spacer(),
  documents.length
    ? table(
      ['Student', 'Reg. No.', 'Supervisor', 'Type', 'Title', 'Upload date', 'Days overdue'],
      documents.map((d) => [
        d.student?.fullName || '—', d.student?.registrationNumber || '—', d.supervisor?.name || '—', d.type || '—', d.title || '—',
        format(new Date(d.createdAt), 'yyyy-MM-dd'), `${d.daysOverdue} days`,
      ]),
      {
        weights: [2, 2.5, 2, 1.5, 2.6, 1.3, 1.1],
        rowStyle: (r, j) => (j === 6 ? { bold: true, color: parseInt(r[6], 10) >= 60 ? 'B42318' : parseInt(r[6], 10) >= 30 ? 'C2410C' : 'A16207' } : {}),
      },
    )
    : note('No documents overdue past 14 days.'),
], 'Overdue Documents');

export const exportOverdueWord = async (documents, options) => {
  await save(buildOverdueWord(documents, options), `Overdue_Documents_${stamp()}.docx`);
};
