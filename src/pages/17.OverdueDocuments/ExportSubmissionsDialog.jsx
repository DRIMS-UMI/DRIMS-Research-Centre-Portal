import React, { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import { RiFileExcel2Line, RiFilePdf2Line, RiFileWord2Line } from 'react-icons/ri';
import { SECTION_LABELS } from './exportSubmissionsSummary';

const STORAGE_KEY = 'drims.submissionsExport.v1';

const DEFAULTS = {
  format: 'pdf',
  sections: { summary: true, charts: true, supervisors: true, notSubmitted: true, submitted: true, details: true },
  scope: 'all',
  groupBy: 'student',
};

// Last choices are a per-browser convenience; the dialog works the same without them.
const loadSaved = () => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    if (!saved) return DEFAULTS;
    return { ...DEFAULTS, ...saved, sections: { ...DEFAULTS.sections, ...saved.sections } };
  } catch {
    return DEFAULTS;
  }
};
const save = (options) => {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(options)); } catch { /* storage unavailable */ }
};

const Choice = ({ name, value, current, onChange, children, hint }) => (
  <label className={`flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-sm transition-colors ${current === value ? 'border-[#23388F] bg-[#23388F]/5' : 'border-gray-200 hover:bg-gray-50'}`}>
    <input type="radio" name={name} value={value} checked={current === value} onChange={() => onChange(value)} className="mt-0.5 accent-[#23388F]" />
    <span>
      <span className="font-medium text-gray-900">{children}</span>
      {hint && <span className="block text-xs text-gray-500">{hint}</span>}
    </span>
  </label>
);

const ExportSubmissionsDialog = ({ open, onOpenChange, filterText, onExport }) => {
  const [options, setOptions] = useState(loadSaved);
  const set = (patch) => setOptions((o) => ({ ...o, ...patch }));
  const toggle = (key) => setOptions((o) => ({ ...o, sections: { ...o.sections, [key]: !o.sections[key] } }));
  const noneSelected = !Object.values(options.sections).some(Boolean);

  const [busy, setBusy] = useState(false);
  const run = async () => {
    save(options);
    setBusy(true);
    try {
      await onExport(options);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  const FORMAT_LABEL = { pdf: 'PDF', word: 'Word', excel: 'Excel' };
  const FormatIcon = { pdf: RiFilePdf2Line, word: RiFileWord2Line, excel: RiFileExcel2Line }[options.format] || RiFilePdf2Line;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Export submissions report</DialogTitle>
          <DialogDescription>Uses the filters on the page: {filterText}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-gray-800">Format</legend>
            <div className="grid grid-cols-3 gap-2">
              <Choice name="format" value="pdf" current={options.format} onChange={(v) => set({ format: v })}>
                <RiFilePdf2Line className="mr-1 inline h-4 w-4" />PDF
              </Choice>
              <Choice name="format" value="word" current={options.format} onChange={(v) => set({ format: v })} hint="Editable">
                <RiFileWord2Line className="mr-1 inline h-4 w-4" />Word
              </Choice>
              <Choice name="format" value="excel" current={options.format} onChange={(v) => set({ format: v })} hint="Charts are PDF only">
                <RiFileExcel2Line className="mr-1 inline h-4 w-4" />Excel
              </Choice>
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-gray-800">Include</legend>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              {Object.entries(SECTION_LABELS).map(([key, label]) => {
                const disabled = key === 'charts' && options.format === 'excel';
                return (
                  <label key={key} className={`flex items-center gap-2 text-sm ${disabled ? 'text-gray-400' : 'text-gray-800'}`}>
                    <input
                      type="checkbox"
                      checked={options.sections[key] && !disabled}
                      disabled={disabled}
                      onChange={() => toggle(key)}
                      className="h-4 w-4 accent-[#23388F]"
                    />
                    {label}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {options.sections.details && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-gray-800">Group document details by</legend>
              <div className="grid grid-cols-2 gap-2">
                <Choice name="groupBy" value="student" current={options.groupBy} onChange={(v) => set({ groupBy: v })} hint="Each student's documents together">Student</Choice>
                <Choice name="groupBy" value="supervisor" current={options.groupBy} onChange={(v) => set({ groupBy: v })} hint="Each supervisor's documents together">Supervisor</Choice>
              </div>
            </fieldset>
          )}

          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-gray-800">Rows</legend>
            <div className="grid grid-cols-1 gap-2">
              <Choice name="scope" value="all" current={options.scope} onChange={(v) => set({ scope: v })}>Everything</Choice>
              <Choice
                name="scope"
                value="action"
                current={options.scope}
                onChange={(v) => set({ scope: v })}
                hint="Overdue documents, students still to contact (not new, not contacted in the last 14 days), and the supervisors concerned. Summary figures and charts still cover everything."
              >
                Only items needing action
              </Choice>
            </div>
          </fieldset>
        </div>

        <DialogFooter className="mt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={run} disabled={noneSelected || busy} className="bg-[#23388F] hover:bg-[#1a2a6c]">
            <FormatIcon className="mr-2 h-4 w-4" />
            {busy ? 'Preparing...' : `Export ${FORMAT_LABEL[options.format] || 'PDF'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ExportSubmissionsDialog;
