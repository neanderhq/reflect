'use client';

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Choice, Field, LongField, PanelFooter, usePanel } from './parts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { reviewTypes, type Assignment, type Cycle, type Template } from '@/server/model';
import type { DevelopmentAction } from '@/server/model';
import type { workspace } from '@/server/policy';

type Values = Record<string, unknown>;
type Save = (value: Values) => Promise<void>;
const ratingScale = [1, 2, 3, 4, 5].map(rating => [String(rating), `${rating} / 5`] as const);
export const roleNames: Record<string, string> = { all: 'Everyone', hr_admin: 'HR administrator', manager: 'Manager', employee: 'Employee' };
export const typeNames: Record<string, string> = { self: 'Self reflection', manager: 'Manager review', upward: 'Upward feedback', peer: 'Peer review' };
export const progressNames: Record<string, string> = { planned: 'Planned', in_progress: 'In progress', complete: 'Complete' };
const choices = (names: Record<string, string>) => Object.entries(names);
const Group = ({ name, children }: { name: string; children: ReactNode }) => <fieldset className="form-group"><legend>{name}</legend>{children}</fieldset>;

function useSave() {
  const [pending, setPending] = useState(false);
  const { saving } = usePanel();
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>) {
    setPending(true); saving(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Save failed.');
    } finally {
      setPending(false); saving(false);
    }
  }
  return { pending, error, run };
}

const formErrors: Record<string, string> = {
  REVISION_CONFLICT: 'Someone changed this record. Your input is preserved. Compare the latest version before retrying.',
  TEMPLATE_MISSING: 'Select a template version for every review type (self, manager, upward and peer) that applies to each participant\'s role. Create the missing templates in the Question library first.',
  DEADLINE_ORDER: 'Use ordered dates: start, nomination deadline, review deadline, release date.',
  REQUIRED_ANSWER: 'Please answer each required question.',
  CYCLE_LOCKED: 'This cycle is closed or archived. HR must reopen it before changes can be made.',
  PHASE_NOT_STARTED: 'This phase has not started. Check the cycle dates.',
  PHASE_DEADLINE_PASSED: 'This phase has ended. HR can extend its deadline while the cycle is open.',
  INVALID_MIN_GROUP: 'Choose a minimum group size from 3 to 100.',
  INVALID_OWNER: 'Choose an owner permitted for this employee.',
  INVALID_DATE: 'Enter a valid due date.',
};
function ErrorMessage({ text }: { text: string }) {
  return text ? <p role="alert" className="text-sm text-destructive">{formErrors[text] || (text.charAt(0) + text.slice(1).toLowerCase()).replaceAll('_', ' ') + '.'}</p> : null;
}

export function ReviewEditor({ assignment, locked, save }: {
  assignment: Assignment;
  locked: boolean;
  save: (answers: Assignment['answers'], submit: boolean) => Promise<void>;
}) {
  const state = useSave();
  const [answers, setAnswers] = useState(assignment.answers);
  const [invalidQuestions, setInvalidQuestions] = useState<string[]>([]);
  const errorPrefix = useId();
  const { changed } = usePanel();

  function updateAnswer(id: string, value: string | number) {
    setAnswers(current => ({ ...current, [id]: value }));
    if (String(value).trim()) {
      setInvalidQuestions(current => current.filter(questionId => questionId !== id));
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || state.pending) return;
    const missing = assignment.questions.filter(question =>
      question.required && !String(answers[question.id] ?? '').trim(),
    );
    setInvalidQuestions(missing.map(question => question.id));
    if (missing.length) {
      document.getElementById(missing[0].id)?.focus();
      return;
    }
    void state.run(() => save(answers, true));
  }

  return <form id={errorPrefix} className="grid gap-5" method="post" onSubmit={submit}>
    {locked&&<p role="status">Editing is locked. Reviews must be within the cycle dates and open for submission. HR can reopen a submitted review.</p>}
    {assignment.questions.map(question => {
      const invalid = invalidQuestions.includes(question.id);
      const errorId = `${errorPrefix}-${question.id}`;
      const field = {
        id: question.id,
        disabled: locked,
        value: answers[question.id] ?? '',
        'aria-required': question.required || undefined,
        'aria-invalid': invalid || undefined,
        'aria-describedby': invalid ? errorId : undefined,
      };
      return <div className="form-field" key={question.id}>
        {question.kind === 'written'
          ? <><Label htmlFor={question.id}>{question.text} {question.required && '(required)'}</Label>
            <Textarea {...field} rows={4} onChange={event => updateAnswer(question.id, event.target.value)}/></>
          : <Choice id={question.id} label={question.text + (question.required ? ' (required)' : '')} placeholder="Select a rating" disabled={locked} options={ratingScale}
            value={String(answers[question.id] ?? '')} invalid={invalid ? errorId : undefined} onChange={value => { changed(); updateAnswer(question.id, Number(value)); }}/>}
        {invalid && <p id={errorId} role="alert" className="text-sm text-destructive">
          {question.kind === 'rating' ? 'Select a rating for this question.' : 'Enter an answer to this question.'}
        </p>}
      </div>;
    })}
    <ErrorMessage text={state.error}/>
    {!locked && <PanelFooter cancel={false}>
      <Button type="button" variant="outline" disabled={state.pending} onClick={() => {
        setInvalidQuestions([]);
        void state.run(() => save(answers, false));
      }}>Save draft</Button>
      <Button type="submit" form={errorPrefix} disabled={state.pending}>Submit review</Button>
    </PanelFooter>}
  </form>;
}

export function ImportPeople({ preview, apply }: {
  preview: (csv: string) => Promise<{ errors: { row: number; message: string }[]; rows: unknown[]; directoryVersion:string }>;
  apply: (csv: string, directoryVersion:string) => Promise<void>;
}) {
  const state = useSave();
  const [csv, updateCsv] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof preview>>>();
  const update = (value: string) => { updateCsv(value); setResult(undefined); };
  const ready = !!result && !result.errors.length;
  return <div className="grid gap-5 text-sm [&>label]:-mb-3">
    <div><Button asChild variant="outline"><a href="/api/people/template">Download CSV template</a></Button></div>
    <Label htmlFor="csv-file">Choose a CSV file</Label>
    <Input type="file" accept=".csv,text/csv" id="csv-file" onChange={async event => {
      const file = event.target.files?.[0];
      if (file) await state.run(async () => update(await file.text()));
    }}/>
    <Label htmlFor="csv-content">CSV content</Label>
    <Textarea id="csv-content" rows={7} value={csv} onChange={event => update(event.target.value)}/>
    <ErrorMessage text={state.error}/>
    {result?.errors.map((error, index) => <p role="alert" key={index}>Row {error.row}: {error.message.toLowerCase().replaceAll('_', ' ')}</p>)}
    {ready && <p role="status">Validation passed. The workspace will contain {result.rows.length} people.</p>}
    <PanelFooter busy={state.pending}>{ready
      ? <Button type="button" disabled={state.pending} onClick={() => void state.run(() => apply(csv, result.directoryVersion))}>Apply import</Button>
      : <Button type="button" disabled={!csv || state.pending} onClick={() => void state.run(async () => setResult(await preview(csv)))}>Check file</Button>}</PanelFooter>
  </div>;
}

type EditableQuestion = Pick<Template['questions'][number], 'text' | 'kind' | 'required'>;
const writtenQuestion: EditableQuestion = { text: '', kind: 'written', required: true };

export function TemplateEditor({ template, save }: { template?: Template; save: Save }) {
  const state = useSave();
  const [questions, setQuestions] = useState<EditableQuestion[]>(template?.questions ?? [writtenQuestion]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void state.run(() => save({ ...fields, ...(template ? { family: template.family } : {}), questions }));
  }
  const id = useId(), { changed } = usePanel();
  const edit = (index: number, change: Partial<EditableQuestion>) => { changed(); setQuestions(questions.map((item, i) => i === index ? { ...item, ...change } : item)); };
  return <form id={id} className="grid gap-5" method="post" onSubmit={submit}>
    <Field label="Template name" name="name" required defaultValue={template?.name}/>
    <div className="grid gap-5 sm:grid-cols-2"><Choice label="Review type" name="type" initial={template?.type ?? 'self'} options={choices(typeNames)}/>
      <Choice label="Participant role" name="role" initial={template?.role ?? 'all'} options={choices(roleNames)}/></div>
    {questions.map((question, index) => <Group key={index} name={`Question ${index + 1}`}>
      <Input aria-label={`Question ${index + 1} text`} required value={question.text} onChange={event => edit(index, { text: event.target.value })}/>
      <Choice hidden label={`Question ${index + 1} type`} value={question.kind} options={[['written', 'Written response'], ['rating', 'Rating from 1 to 5']]} onChange={kind => edit(index, { kind: kind === 'rating' ? 'rating' : 'written' })}/>
      <div className="flex items-center justify-between gap-2"><label className="check-row"><input type="checkbox" checked={question.required} onChange={event => edit(index, { required: event.target.checked })}/> Required</label>
        {questions.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => { changed(); setQuestions(questions.filter((_, i) => i !== index)); }}>Remove question</Button>}</div>
    </Group>)}
    <div><Button type="button" variant="outline" disabled={questions.length >= 30} onClick={() => { changed(); setQuestions([...questions, writtenQuestion]); }}>Add question</Button></div>
    <ErrorMessage text={state.error}/>
    <PanelFooter busy={state.pending}><Button type="submit" form={id} disabled={state.pending}>Save template version</Button></PanelFooter>
  </form>;
}

export function CycleEditor({ data, save }: { data: ReturnType<typeof workspace>; save: Save }) {
  const state = useSave(), id = useId(), active = data.people.filter(person => person.active);
  const [people, setPeople] = useState<string[]>([]);
  return <form id={id} className="grid gap-5" method="post" onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void state.run(() => save({ ...Object.fromEntries(fields),...Object.fromEntries(['start','nominationDue','reviewDue','releaseDate'].map(key=>[key,new Date(String(fields.get(key))).toISOString()])), participantIds: fields.getAll('participantIds'), templateIds: fields.getAll('templateIds') }));
  }}>
    <Field label="Cycle name" name="name" required/>
    <div className="grid gap-5 sm:grid-cols-2">{(['start', 'nominationDue', 'reviewDue', 'releaseDate'] as const).map((name, index) =>
      <Field key={name} label={['Start date', 'Nomination deadline', 'Review deadline', 'Release date'][index]} name={name} type="datetime-local" required/>)}</div>
    <Group name="Participants">
      <label className="check-row font-medium"><input type="checkbox" checked={people.length === active.length} onChange={event => setPeople(event.target.checked ? active.map(person => person.id) : [])}/> Everyone</label>
      {active.map(person => <label className="check-row" key={person.id}>
        <input type="checkbox" name="participantIds" value={person.id} aria-label={person.name} checked={people.includes(person.id)}
          onChange={event => setPeople(event.target.checked ? [...people, person.id] : people.filter(item => item !== person.id))}/> {person.name}<small>{person.team}</small>
      </label>)}
    </Group>
    <Group name="Question templates">
      {data.templates.map(template => <label className="check-row" key={template.id}>
        <input type="checkbox" name="templateIds" value={template.id} aria-label={`${template.name} · ${template.type} · v${template.version}`}/> {template.name}<small>{typeNames[template.type]} · {roleNames[template.role]} · Version {template.version}</small>
      </label>)}
    </Group>
    <ErrorMessage text={state.error}/>
    <PanelFooter busy={state.pending}><Button type="submit" form={id} disabled={state.pending}>Create cycle</Button></PanelFooter>
  </form>;
}

export function CycleSettings({ cycle, save }: { cycle: Cycle; save: Save }) {
  const state = useSave(), id = useId();
  return <form id={id} className="grid gap-5" method="post" onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const policy = Object.fromEntries(reviewTypes.map(type => [type, {
      include: fields.has(type + '-include'),
      disclose: fields.has(type + '-disclose'),
    }]));
    void state.run(() => save({ policy, ...Object.fromEntries(['start','nominationDue','reviewDue','releaseDate'].map(key=>[key,new Date(String(fields.get(key))).toISOString()])),minGroup:Number(fields.get('minGroup')) }));
  }}>
    <div className="grid gap-5 sm:grid-cols-2">{(['start','nominationDue','reviewDue','releaseDate'] as const).map((key,index)=><Field key={key} label={['Start date','Nomination deadline','Review deadline','Release date'][index]} name={key} type="datetime-local" required
      defaultValue={new Date(Date.parse(cycle[key])-new Date(cycle[key]).getTimezoneOffset()*60000).toISOString().slice(0,16)}/>)}</div>
    <p className="text-sm text-muted-foreground">Dates use your local time zone. Results can be released on or after the release date.</p>
    <Field label="Minimum people for report aggregates (3–100)" name="minGroup" type="number" min={3} max={100} defaultValue={cycle.minGroup||3} required/>
    {reviewTypes.map(type => <Group key={type} name={typeNames[type]}>
      <label className="check-row"><input type="checkbox" name={type + '-include'} aria-label={`Include ${type} feedback in released results`} defaultChecked={cycle.policy[type].include}/> Include in released feedback</label>
      <label className="check-row"><input type="checkbox" name={type + '-disclose'} aria-label={`Show ${type} reviewer names`} defaultChecked={cycle.policy[type].disclose}/> Show reviewer name</label>
      {type==='peer'&&<p className="text-sm text-muted-foreground">To include feedback from nominated peers, enable reviewer names. With names hidden, HR confirms omission when releasing results.</p>}
    </Group>)}
    <ErrorMessage text={state.error}/>
    <PanelFooter busy={state.pending}><Button type="submit" form={id} disabled={state.pending}>Save cycle settings</Button></PanelFooter>
  </form>;
}

export function ActionEditor({data,action,goal,save}:{data:ReturnType<typeof workspace>;action?:DevelopmentAction;goal?:{id:string;subjectId:string};save:Save}) {
 const state=useSave();
 const [subject,setSubject]=useState(action?.subjectId||goal?.subjectId||data.actionChoices[0]?.subjectId||'');
 const people=data.actionChoices.find(x=>x.subjectId===subject), id=useId();
 return <form id={id} method="post" className="grid gap-5" onSubmit={event=>{event.preventDefault();const fields=Object.fromEntries(new FormData(event.currentTarget));void state.run(()=>save({...fields,...(action?{id:action.id,revision:action.revision}:goal?{goalId:goal.id}:{})}));}}>
  <Field label="Action" name="title" required defaultValue={action?.title}/>
  <Choice label="For" name="subjectId" value={subject} onChange={setSubject} options={data.actionChoices.filter(x=>!(action||goal)||x.subjectId===subject).map(x=>[x.subjectId,x.name] as const)}/>
  <Choice key={subject} label="Owner" name="ownerId" initial={action?.ownerId||subject} options={(people?.owners??[]).map(x=>[x.id,x.name] as const)}/>
  <Field label="Due date" name="due" type="date" required defaultValue={action?.due.slice(0,10)}/>
  <Choice label="Progress" name="progress" initial={action?.progress||'planned'} options={choices(progressNames)}/>
  <LongField label="Notes" name="notes" defaultValue={action?.notes}/>
  <ErrorMessage text={state.error}/><PanelFooter busy={state.pending}><Button disabled={state.pending} type="submit" form={id}>Save action</Button></PanelFooter></form>;
}

export function StatusReason({ intro, confirmLabel, ariaLabel, destructive, confirm }: {
  intro: string; confirmLabel: string; ariaLabel: string; destructive?: boolean; confirm: (reason: string) => Promise<void> | void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false), id = useId();
  const ready = reason.trim().length >= 3;
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!ready) return; setBusy(true); try { await confirm(reason.trim()); } finally { setBusy(false); } }
  return <form id={id} method="post" className="space-y-4" onSubmit={submit}>
    <p>{intro}</p>
    <Label htmlFor="status-reason">Reason (required, recorded in the audit log)</Label>
    <Textarea id="status-reason" required minLength={3} maxLength={1000} rows={3} value={reason} onChange={event => setReason(event.target.value)}/>
    <PanelFooter busy={busy}><Button type="submit" form={id} variant={destructive ? 'destructive' : 'default'} aria-label={ariaLabel} disabled={busy || !ready}>{confirmLabel}</Button></PanelFooter>
  </form>;
}
