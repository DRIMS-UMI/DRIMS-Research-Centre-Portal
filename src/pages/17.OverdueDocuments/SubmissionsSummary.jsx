import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { useGetSubmissionsSummary, useGetLoggedInUserDetails } from '../../store/tanstackStore/services/queries';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { FiSearch, FiInfo, FiDownload, FiCopy } from 'react-icons/fi';
import { buildSummary, periodRange, pctOf, supervisorLabel, SOURCE_LABELS, CONTACT_STATE_LABELS } from './submissionsCalc';
import { exportSubmissions } from './exportSubmissionsSummary';
import ExportSubmissionsDialog from './ExportSubmissionsDialog';
import SubmissionsCharts from './SubmissionsCharts';
import { ContactDetails, ContactStatus, copyText } from './StudentContact';

const PERIODS = [
  { value: 'all', label: 'All time' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'year', label: 'This year' },
  { value: 'custom', label: 'Custom range' },
];

const ROWS_SHOWN = 50;

const selectClass = 'h-9 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#23388F]/30';
const day = (d) => (d ? format(new Date(d), 'dd MMM yyyy') : '—');

const NewBadge = () => (
  <Badge className="ml-2 bg-blue-100 text-blue-700 border-blue-200 hover:bg-blue-100">New</Badge>
);

const StatCard = ({ label, value, hint, tone = 'default', children }) => {
  const tones = {
    default: 'text-gray-900',
    good: 'text-green-700',
    warn: 'text-amber-700',
    bad: 'text-red-700',
  };
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</div>
        <div className={`mt-1 text-2xl font-semibold tabular-nums ${tones[tone]}`}>{value}</div>
        {hint && <div className="mt-1 text-xs text-gray-500">{hint}</div>}
        {children}
      </CardContent>
    </Card>
  );
};

const SupervisedSince = ({ student }) => (
  <span title={SOURCE_LABELS[student.supervisedSinceSource]} className="whitespace-nowrap">
    {day(student.supervisedSince)}
    {student.supervisedSinceSource !== 'RECORDED' && <span className="text-gray-400"> *</span>}
  </span>
);

const SubmissionsSummary = () => {
  const { data, isLoading, error } = useGetSubmissionsSummary();
  const { data: userDetails } = useGetLoggedInUserDetails();
  const currentUser = userDetails?.user;
  // Auditors can see contact details and history, but only these roles can record contacts.
  const canRecordContact = ['SUPERADMIN', 'RESEARCH_ADMIN'].includes(currentUser?.role);

  const [period, setPeriod] = useState('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [supervisorId, setSupervisorId] = useState('');
  const [cohort, setCohort] = useState('');
  const [studentView, setStudentView] = useState('notSubmitted');
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [contactFilter, setContactFilter] = useState('ALL');

  const options = useMemo(() => {
    const uniq = (items) => [...new Map(items.filter(Boolean).map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name));
    const students = data?.students || [];
    return {
      schools: uniq(students.map((s) => s.school)),
      campuses: uniq(students.map((s) => s.campus)),
      cohorts: [...new Set(students.map((s) => s.cohort).filter(Boolean))].sort(),
      supervisors: [...(data?.supervisors || [])].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [data]);

  const summary = useMemo(() => {
    if (!data) return null;
    const [from, to] = periodRange(period, customFrom, customTo);
    return buildSummary(data, { schoolId, campusId, supervisorId, cohort, from, to });
  }, [data, period, customFrom, customTo, schoolId, campusId, supervisorId, cohort]);

  const allTime = period === 'all';
  const periodLabel = period === 'custom'
    ? `${customFrom || 'start'} to ${customTo || 'today'}`
    : PERIODS.find((p) => p.value === period)?.label;

  const filterText = [
    `Period: ${periodLabel}`,
    schoolId && `School: ${options.schools.find((s) => s.id === schoolId)?.name}`,
    campusId && `Campus: ${options.campuses.find((c) => c.id === campusId)?.name}`,
    supervisorId && `Supervisor: ${supervisorLabel(options.supervisors.find((s) => s.id === supervisorId))}`,
    cohort && `Cohort: ${cohort}`,
  ].filter(Boolean).join(' | ');

  const studentRows = useMemo(() => {
    if (!summary) return [];
    let base = studentView === 'notSubmitted' ? summary.notSubmitted : summary.submitted;
    if (studentView === 'notSubmitted' && contactFilter !== 'ALL') base = base.filter((s) => s.contact.state === contactFilter);
    const term = search.trim().toLowerCase();
    if (!term) return base;
    return base.filter((s) => [s.fullName, s.registrationNumber, s.school?.name, s.email, s.phoneNumber, ...s.supervisorNames]
      .some((v) => (v || '').toLowerCase().includes(term)));
  }, [summary, studentView, search, contactFilter]);

  if (isLoading) {
    return (
      <div className="flex justify-center items-center py-16">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#23388F]" />
      </div>
    );
  }
  if (error || !summary) {
    return <div className="text-center py-16 text-red-600">Failed to load the submissions summary. Please try again.</div>;
  }

  const t = summary.totals;
  const submittedWord = allTime ? 'Never submitted' : 'No submission in period';
  const shownRows = showAll ? studentRows : studentRows.slice(0, ROWS_SHOWN);

  return (
    <div className="space-y-6">
      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
              Period
              <select className={selectClass} value={period} onChange={(e) => setPeriod(e.target.value)}>
                {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </label>
            {period === 'custom' && (
              <>
                <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
                  From
                  <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="h-9 w-40" />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
                  To
                  <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="h-9 w-40" />
                </label>
              </>
            )}
            <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
              School
              <select className={selectClass} value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
                <option value="">All schools</option>
                {options.schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
              Campus
              <select className={selectClass} value={campusId} onChange={(e) => setCampusId(e.target.value)}>
                <option value="">All campuses</option>
                {options.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
              Supervisor
              <select className={`${selectClass} max-w-[220px]`} value={supervisorId} onChange={(e) => setSupervisorId(e.target.value)}>
                <option value="">All supervisors</option>
                {options.supervisors.map((s) => <option key={s.id} value={s.id}>{supervisorLabel(s)}</option>)}
              </select>
            </label>
            {options.cohorts.length > 0 && (
              <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
                Cohort
                <select className={selectClass} value={cohort} onChange={(e) => setCohort(e.target.value)}>
                  <option value="">All cohorts</option>
                  {options.cohorts.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            )}
            <div className="ml-auto flex gap-2">
              <Button size="sm" onClick={() => setExportOpen(true)} disabled={!t.students} className="bg-[#23388F] hover:bg-[#1a2a6c]">
                <FiDownload className="mr-2 h-4 w-4" /> Export report
              </Button>
            </div>
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-xs text-gray-500">
            <FiInfo className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Counts students who are still studying and have at least one supervisor
            {data.meta?.excluded?.noSupervisor ? ` (${data.meta.excluded.noSupervisor} active students without a supervisor are not included)` : ''}.
            &quot;New&quot; means supervised for {summary.recentDays} days or less.
            The period applies to documents and to whether a student submitted.
          </p>
        </CardContent>
      </Card>

      {/* Students */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Supervised students" value={t.students} hint={`${t.newStudents} new in the last ${summary.recentDays} days`} />
        <StatCard
          label={allTime ? 'Have submitted' : 'Submitted in period'}
          value={t.submitted}
          tone="good"
          hint={`${pctOf(t.submitted, t.students)}% of supervised students`}
        />
        <StatCard label={submittedWord} value={t.notSubmitted} tone={t.notSubmitted - t.notSubmittedNew > 0 ? 'warn' : 'default'}>
          <div className="mt-1 text-xs text-gray-500">
            <span className="font-medium text-blue-700">{t.notSubmittedNew} new</span>
            {' · '}
            <span className="font-medium text-amber-700">{t.notSubmitted - t.notSubmittedNew} need follow-up</span>
          </div>
          <div className="mt-1 text-xs text-gray-500">
            <span className="font-medium text-green-700">{t.contacted} contacted</span>
            {' · '}
            <span className="font-medium text-amber-700">{t.contactAgain} contact again</span>
            {' · '}
            <span>{t.notContacted} not yet</span>
          </div>
        </StatCard>
      </div>

      {/* Documents */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Documents submitted" value={t.documents} hint={allTime ? 'All time' : periodLabel} />
        <StatCard label="Reviewed" value={t.reviewed} tone="good" hint={`${pctOf(t.reviewed, t.documents)}% of documents submitted`} />
        <StatCard label="Not reviewed" value={t.notReviewed} hint={`${t.pending} still within ${summary.reviewSlaDays} days`} />
        <StatCard label="Overdue" value={t.overdue} tone={t.overdue ? 'bad' : 'default'} hint={`Not reviewed after ${summary.reviewSlaDays} days`} />
      </div>

      <SubmissionsCharts charts={summary.charts} recentDays={summary.recentDays} />

      {/* By supervisor */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">By supervisor</CardTitle>
          <p className="text-xs text-gray-500">
            A student with more than one supervisor is counted under each. Documents count for the supervisor they were sent to.
          </p>
        </CardHeader>
        <CardContent>
          {summary.bySupervisor.length === 0 ? (
            <div className="py-8 text-center text-gray-500">No supervised students match these filters.</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Supervisor</TableHead>
                    <TableHead className="text-right">Students</TableHead>
                    <TableHead className="text-right">Submitted</TableHead>
                    <TableHead className="text-right">{allTime ? 'Never submitted' : 'Not submitted'}</TableHead>
                    <TableHead className="text-right">Documents</TableHead>
                    <TableHead className="text-right">Reviewed</TableHead>
                    <TableHead className="text-right">Within {summary.reviewSlaDays}d</TableHead>
                    <TableHead className="text-right">Overdue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.bySupervisor.map((r) => (
                    <TableRow key={r.id} className="cursor-pointer" onClick={() => setSupervisorId(r.id)} title="Show only this supervisor">
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.students}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.submittedStudents}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {r.notSubmitted}
                        {r.notSubmittedNew > 0 && <span className="text-xs text-blue-700"> ({r.notSubmittedNew} new)</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.submitted}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.reviewed}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.pending}</TableCell>
                      <TableCell className={`text-right tabular-nums ${r.overdue ? 'font-semibold text-red-700' : ''}`}>{r.overdue}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Students */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg bg-muted p-1 text-sm">
              {[
                ['notSubmitted', `${submittedWord} (${t.notSubmitted})`],
                ['submitted', `${allTime ? 'Have submitted' : 'Submitted'} (${t.submitted})`],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => { setStudentView(key); setShowAll(false); }}
                  className={`rounded-md px-3 py-1 font-medium transition-all ${studentView === key ? 'bg-background text-foreground shadow' : 'text-muted-foreground'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative">
              <FiSearch className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input placeholder="Search student, reg. no., supervisor..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-72 pl-9" />
            </div>
          </div>
          {studentView === 'notSubmitted' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by contact status">
                  {[
                    ['ALL', `All (${t.notSubmitted})`],
                    ['NONE', `${CONTACT_STATE_LABELS.NONE} (${t.notContacted})`],
                    ['AGAIN', `${CONTACT_STATE_LABELS.AGAIN} (${t.contactAgain})`],
                    ['CONTACTED', `${CONTACT_STATE_LABELS.CONTACTED} (${t.contacted})`],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={contactFilter === key}
                      onClick={() => { setContactFilter(key); setShowAll(false); }}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${contactFilter === key ? 'border-[#23388F] bg-[#23388F] text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!studentRows.some((s) => s.email)}
                  onClick={() => {
                    const emails = [...new Set(studentRows.map((s) => s.email).filter(Boolean))];
                    copyText(emails.join(', '), `${emails.length} email${emails.length === 1 ? '' : 's'}`);
                  }}
                >
                  <FiCopy className="mr-2 h-4 w-4" /> Copy emails
                </Button>
              </div>
              <p className="text-xs text-gray-500">
                Longest-supervised first. <NewBadge /> students were given a supervisor in the last {summary.recentDays} days, so not having submitted yet is expected.
                {' '}&quot;Contact again&quot; means the last contact was more than {summary.recontactDays} days ago.
              </p>
            </>
          )}
        </CardHeader>
        <CardContent>
          {studentRows.length === 0 ? (
            <div className="py-8 text-center text-gray-500">
              {search ? 'No students match your search.'
                : studentView === 'notSubmitted'
                  ? (contactFilter === 'ALL' ? 'Every supervised student has submitted.' : 'No students with this contact status.')
                  : 'No students have submitted yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Reg. No.</TableHead>
                    <TableHead>School</TableHead>
                    <TableHead>Supervisor(s)</TableHead>
                    <TableHead>Supervised since</TableHead>
                    {studentView === 'notSubmitted' ? (
                      <>
                        <TableHead className="text-right">Days waiting</TableHead>
                        <TableHead>Contact details</TableHead>
                        <TableHead>Follow-up</TableHead>
                      </>
                    ) : (
                      <>
                        <TableHead className="text-right">Documents</TableHead>
                        <TableHead className="text-right">Reviewed</TableHead>
                        <TableHead className="text-right">Overdue</TableHead>
                        <TableHead>Last submission</TableHead>
                      </>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shownRows.map((s) => (
                    <TableRow key={s.id} className={s.isNew ? 'bg-blue-50/50' : ''}>
                      <TableCell className="font-medium whitespace-nowrap">{s.fullName}{s.isNew && <NewBadge />}</TableCell>
                      <TableCell>{s.registrationNumber}</TableCell>
                      <TableCell>{s.school?.name || '—'}</TableCell>
                      <TableCell>{s.supervisorNames.join(', ')}</TableCell>
                      <TableCell><SupervisedSince student={s} /></TableCell>
                      {studentView === 'notSubmitted' ? (
                        <>
                          <TableCell className={`text-right tabular-nums ${!s.isNew && s.daysSupervised > 90 ? 'font-semibold text-amber-700' : ''}`}>
                            {s.daysSupervised ?? '—'}
                          </TableCell>
                          <TableCell><ContactDetails student={s} /></TableCell>
                          <TableCell>
                            <ContactStatus student={s} canEdit={canRecordContact} currentUserId={currentUser?.id} recontactDays={summary.recontactDays} />
                          </TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell className="text-right tabular-nums">{s.stats.submitted}</TableCell>
                          <TableCell className="text-right tabular-nums">{s.stats.reviewed}</TableCell>
                          <TableCell className={`text-right tabular-nums ${s.stats.overdue ? 'font-semibold text-red-700' : ''}`}>{s.stats.overdue}</TableCell>
                          <TableCell className="whitespace-nowrap">{day(s.stats.lastSubmittedAt)}</TableCell>
                        </>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {studentRows.length > ROWS_SHOWN && (
                <div className="mt-3 text-center">
                  <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
                    {showAll ? 'Show fewer' : `Show all ${studentRows.length}`}
                  </Button>
                </div>
              )}
              <p className="mt-3 text-xs text-gray-500">
                * Supervisor assignment dates were not recorded before this release. These dates are estimated from the
                student&apos;s first &quot;Normal Progress&quot; status, or the date they were added to DRIMS. Hover a date to see which.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <ExportSubmissionsDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        filterText={filterText}
        onExport={(options) => exportSubmissions(data, summary, options, filterText)
          .catch((e) => { console.error(e); toast.error('Could not prepare the report. Please try again.'); })}
      />
    </div>
  );
};

export default SubmissionsSummary;
