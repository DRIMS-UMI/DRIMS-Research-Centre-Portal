import React, { useState } from 'react';
import { format } from 'date-fns';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FiMail, FiPhone, FiCopy, FiCheckCircle, FiClock, FiTrash2 } from 'react-icons/fi';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { recordStudentContactService, deleteStudentContactService } from '../../store/tanstackStore/services/api';
import { CONTACT_METHOD_LABELS } from './submissionsCalc';

// Calendar day in Uganda time, matching the server's rules for "today".
export const ugDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(d));

const fmtDay = (d) => format(new Date(d), 'dd MMM yyyy');

export const copyText = async (text, what) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error(`Could not copy ${what.toLowerCase()}`);
  }
};

/** Email and phone, tappable. */
export const ContactDetails = ({ student }) => {
  const phone = student.phoneNumber?.trim();
  return (
    <div className="space-y-1 text-sm">
      {student.email ? (
        <a href={`mailto:${student.email}`} className="flex items-center gap-1.5 text-[#23388F] hover:underline break-all">
          <FiMail className="h-3.5 w-3.5 shrink-0" /> {student.email}
        </a>
      ) : <span className="text-gray-400">No email</span>}
      {phone ? (
        <div className="flex items-center gap-1.5">
          <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="flex items-center gap-1.5 text-[#23388F] hover:underline whitespace-nowrap">
            <FiPhone className="h-3.5 w-3.5 shrink-0" /> {phone}
          </a>
          <button type="button" onClick={() => copyText(phone, 'Phone number')} className="text-gray-400 hover:text-gray-700" aria-label="Copy phone number" title="Copy phone number">
            <FiCopy className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : <span className="block text-gray-400">No phone</span>}
    </div>
  );
};

const useInvalidateSummary = () => {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['submissions-summary'] });
};

const MarkContactedDialog = ({ student, open, onOpenChange }) => {
  const today = ugDay();
  const [contactedOn, setContactedOn] = useState(today);
  const [method, setMethod] = useState('CALL');
  const [note, setNote] = useState('');
  const invalidate = useInvalidateSummary();

  const mutation = useMutation({
    mutationFn: () => recordStudentContactService(student.id, { contactedOn, method, note: note.trim() || undefined }),
    onSuccess: () => {
      toast.success(`Contact with ${student.fullName} recorded`);
      invalidate();
      setNote('');
      onOpenChange(false);
    },
    onError: (error) => toast.error(error?.message || 'Could not record the contact'),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Mark as contacted</DialogTitle>
          <DialogDescription>{student.fullName} · {student.registrationNumber}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }}
        >
          <label className="block text-sm font-medium text-gray-800">
            Date contacted
            <Input type="date" value={contactedOn} max={today} onChange={(e) => setContactedOn(e.target.value)} required className="mt-1" />
          </label>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-gray-800">How</legend>
            <div className="flex flex-wrap gap-2">
              {Object.entries(CONTACT_METHOD_LABELS).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setMethod(value)}
                  aria-pressed={method === value}
                  className={`rounded-full border px-3 py-1 text-sm transition-colors ${method === value ? 'border-[#23388F] bg-[#23388F] text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm font-medium text-gray-800">
            Note <span className="font-normal text-gray-500">(optional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="e.g. Says chapter 1 will be ready next week"
              className="mt-1 w-full rounded-md border border-input px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#23388F]/30"
            />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending || !contactedOn} className="bg-[#23388F] hover:bg-[#1a2a6c]">
              {mutation.isPending ? 'Saving...' : 'Save contact'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const ContactHistoryDialog = ({ student, open, onOpenChange, currentUserId, canEdit, onAddAnother }) => {
  const invalidate = useInvalidateSummary();
  const today = ugDay();
  const mutation = useMutation({
    mutationFn: (contactId) => deleteStudentContactService(student.id, contactId),
    onSuccess: () => { toast.success('Contact entry removed'); invalidate(); },
    onError: (error) => toast.error(error?.message || 'Could not remove the entry'),
  });
  const { history } = student.contact;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Contact history</DialogTitle>
          <DialogDescription>{student.fullName} · {student.registrationNumber} · contacted {history.length} time{history.length === 1 ? '' : 's'}</DialogDescription>
        </DialogHeader>
        <ol className="max-h-[50vh] space-y-3 overflow-y-auto">
          {history.map((c) => {
            const canDelete = canEdit && c.contactedById === currentUserId && ugDay(c.createdAt) === today;
            return (
              <li key={c.id} className="rounded-md border border-gray-200 p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-medium text-gray-900">{fmtDay(c.contactedAt)}</span>
                    <span className="text-gray-500"> · {CONTACT_METHOD_LABELS[c.method] || c.method} · by {c.contactedByName}</span>
                  </div>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => mutation.mutate(c.id)}
                      disabled={mutation.isPending}
                      className="text-gray-400 hover:text-red-600"
                      title="Remove (only today, only your own entries)"
                      aria-label="Remove this contact entry"
                    >
                      <FiTrash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                {c.note && <p className="mt-1 whitespace-pre-wrap text-gray-700">{c.note}</p>}
              </li>
            );
          })}
        </ol>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          {canEdit && <Button onClick={onAddAnother} className="bg-[#23388F] hover:bg-[#1a2a6c]">Mark contacted again</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Contact status for a student who has not submitted, plus the Mark contacted button. */
export const ContactStatus = ({ student, canEdit, currentUserId, recontactDays }) => {
  const [markOpen, setMarkOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const { state, last, count, daysSince } = student.contact;

  return (
    <div className="min-w-[180px] space-y-1.5 text-sm">
      {state === 'NONE' ? (
        <div className="text-gray-500">Not contacted</div>
      ) : (
        <button type="button" onClick={() => setHistoryOpen(true)} className="block text-left hover:underline" title="Show contact history">
          <span className={`flex items-center gap-1.5 font-medium ${state === 'AGAIN' ? 'text-amber-700' : 'text-green-700'}`}>
            {state === 'AGAIN' ? <FiClock className="h-3.5 w-3.5" /> : <FiCheckCircle className="h-3.5 w-3.5" />}
            {state === 'AGAIN' ? 'Contact again' : 'Contacted'} {fmtDay(last.contactedAt)}
          </span>
          <span className="block text-xs text-gray-500">
            {CONTACT_METHOD_LABELS[last.method] || last.method} · by {last.contactedByName}
            {count > 1 ? ` · ${count} times` : ''}
            {state === 'AGAIN' ? ` · ${daysSince} days ago (over ${recontactDays})` : ''}
          </span>
        </button>
      )}
      {canEdit && (
        <Button size="sm" variant={state === 'CONTACTED' ? 'outline' : 'default'} onClick={() => setMarkOpen(true)}
          className={state === 'CONTACTED' ? 'h-7 text-xs' : 'h-7 bg-[#23388F] text-xs hover:bg-[#1a2a6c]'}>
          {state === 'NONE' ? 'Mark contacted' : 'Contacted again'}
        </Button>
      )}
      {markOpen && <MarkContactedDialog student={student} open={markOpen} onOpenChange={setMarkOpen} />}
      {historyOpen && (
        <ContactHistoryDialog
          student={student}
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          currentUserId={currentUserId}
          canEdit={canEdit}
          onAddAnother={() => { setHistoryOpen(false); setMarkOpen(true); }}
        />
      )}
    </div>
  );
};
