'use client';
import AppMarkImage from 'next/image';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, Bell, CalendarDays, ChartNoAxesCombined, ChevronRight, ClipboardCheck, History, LayoutDashboard, Library, Mail, MessageSquare, Plus, Settings, Target, Users, X } from 'lucide-react';
import { Dialog as Radix } from 'radix-ui';
import { AppShell, PanelHeading } from '../app/house/app-shell';
import { InitialsAvatar } from '../app/house/initials-avatar';
import { PageEnter } from '../app/house/motion';
import { NoticesPanel } from '../app/house/notices-panel';
import { RecordDrawer } from '../app/house/record-drawer';
import { Segments } from '../app/house/segments';
import { SettingRow, SettingRows } from '../app/house/setting-row';
import { StatCards } from '../app/house/stat-cards';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CycleCloseout } from '@/components/cycle-closeout';
import { Choice, count, Facts, Field as TextField, Filter, ListSearch, LongField, MoreMenu, Pager, pageSize, Panel, PanelFooter, Records, usePanel, type Option } from '@/components/parts';
import { ActionEditor, CycleEditor, CycleSettings, ImportPeople, progressNames, ReviewEditor, roleNames, StatusReason, TemplateEditor, typeNames } from '@/components/review-forms';
import type { adviceFor } from '@/server/advice';
import type { workspace } from '@/server/policy';
import type { Assignment, Cycle, DevelopmentAction, Feedback, Packet, Summary, Template } from '@/server/model';
import type { ReportRow } from '@/server/reports';

type Advice = ReturnType<typeof adviceFor>[number];
type Data = ReturnType<typeof workspace>; type Goal = Data['goals'][number]; type Person = Data['people'][number]; type Values = Record<string, string>;
interface Field { name: string; label: string; type?: string; options?: { value: string; label: string }[]; value?: string; required?: boolean; maxLength?: number }
type Window = { key: number; title: string; description?: string; body: ReactNode; drawer?: boolean; wide?: boolean; keep?: boolean };

const pages = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard }, { id: 'reviews', label: 'My reviews', icon: ClipboardCheck },
  { id: 'cycles', label: 'Cycles', icon: CalendarDays }, { id: 'history', label: 'Results', icon: History },
  { id: 'actions', label: 'Development actions', icon: Target }, { id: 'advice', label: 'Advice', icon: MessageSquare },
  { id: 'people', label: 'People', icon: Users }, { id: 'reports', label: 'Reports', icon: ChartNoAxesCombined },
];
const managePages = [
  { id: 'templates', label: 'Question library', icon: Library }, { id: 'activity', label: 'Activity log', icon: Activity },
  { id: 'outbox', label: 'Email outbox', icon: Mail }, { id: 'settings', label: 'Settings', icon: Settings },
];
const titles: Record<string, string> = { ...Object.fromEntries([...pages, ...managePages].map(page => [page.id, page.label])), reviews: 'Reviews', cycles: 'Review cycles', advice: 'Private advice' };
/** The record each list opens, by its name in the address. */
const recordKeys: Record<string, string> = { cycles: 'cycle', history: 'packet', advice: 'request', actions: 'goal' };
const format = (v: string) => new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const options = (items: { id: string; name: string }[]) => items.map(p => ({ value: p.id, label: p.name }));
const ratings = [1, 2, 3, 4, 5].map(n => ({ value: String(n), label: `${n} / 5` }));
const messageNames: Record<string, string> = { assignment: 'Review assigned', reminder: 'Review reminder', release: 'Results available', invite: 'Invitation', reset: 'Password reset' };
const tones: Record<string, string> = { submitted: 'success', released: 'success', sent: 'success', complete: 'success', approved: 'success', answered: 'success', failed: 'danger', rejected: 'danger' };
const stateNames: Record<string, string> = { ...progressNames, claimed: 'Sending', stale: 'Not needed', disabled: 'Not sent' };
const sentence = (value: string) => value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ').replaceAll('.', ' ');
const status = (value: string) => <Badge variant="outline" className={`status-badge tone-${tones[value] || 'neutral'}`}>{stateNames[value] ?? sentence(value)}</Badge>;
const dash = <span className="text-muted-foreground">—</span>;
async function api(path:string,data?:unknown) {const r=await fetch(path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json','x-lattice-request':'1'}:undefined,body:data?JSON.stringify(data):undefined,cache:'no-store'});const result=await r.json();if(!r.ok){if(r.status===401){const here=location.pathname+location.search;window.location.assign(here&&here!=='/'?'/login?next='+encodeURIComponent(here):'/login');return new Promise<never>(()=>{});}throw new Error(result.error||'Request failed');}return result;}
function errorText(e:unknown) {const code=e instanceof Error?e.message:'Request failed';return ({DUPLICATE_EMAIL:'A person with this email already exists.',INVALID_MANAGER:'Choose an active manager in this workspace.',ALREADY_ACTIVATED:'This person already has access. They can use password recovery if needed.',PHASE_NOT_STARTED:'This phase has not started. Check the cycle dates.',REASON_REQUIRED:'Give a reason for this change (at least 3 characters); it is recorded in the audit log.',TEMPLATE_MISSING:'Select a template version for every review type (self, manager, upward and peer) that applies to each participant\'s role.',PHASE_DEADLINE_PASSED:'This phase has ended. HR can extend its deadline while the cycle is open.',RELEASE_NOT_DUE:'Results cannot be released before the release date.',DEADLINE_ORDER:'Use ordered dates: start, nomination deadline, review deadline, release date.',INVALID_MIN_GROUP:'Choose a minimum group size from 3 to 100.',CALIBRATED_SUMMARY_LOCKED:'This summary is calibrated and locked. HR can record a further calibration.',RETRY_NOT_SAFE:'This message cannot be retried safely. Check its delivery details.',INVALID_OWNER:'Choose an owner permitted for this employee.',INVALID_DATE:'Enter a valid date.',GOAL_FIELDS_REQUIRED:'Enter a goal title and a success measure.',ACTION_TITLE_REQUIRED:'Enter an action title.',ADVICE_RECIPIENT_UNAVAILABLE:'Enter the workspace email of an active colleague.',ADVICE_TEXT_REQUIRED:'Enter your question or reply.',ADVICE_CLOSED:'This request is already closed. Close this dialog to see its current status.',ADVICE_REQUEST_CONFLICT:'This request was already saved. Close this dialog and refresh Advice to check it.',GOAL_EXISTS:'A goal already exists for this packet version. Find it in Development Actions.',REVISION_CONFLICT:'Someone updated this record. Your unsaved input remains in this dialog. Copy it before closing, then refresh and compare the latest version.',PACKET_VERSION_CONFLICT:'A new result version was already released. Refresh before releasing again.',REVIEWS_INCOMPLETE:'Submit every assigned review for this person before releasing their results.',REQUIRED_ANSWER:'Please answer each required question.',LAST_HR_PROTECTED:'At least one active HR administrator is required.',CSV_VALIDATION_FAILED:'The import changed or contains errors. Preview it again before applying.',CYCLE_LOCKED:'This cycle is closed or archived. HR must reopen it before changes can be made.',PEOPLE_VALIDATION_FAILED:'Check the manager, reporting relationships and last HR administrator.'} as Record<string,string>)[code]||code.replaceAll('_',' ').toLowerCase();}
function Empty({ children }: { children: ReactNode }) { return <p className="p-8 text-center text-sm text-muted-foreground">{children}</p>; }
function Form({ fields, submit, onSubmit, destructive, children }: { fields: Field[]; submit: string; onSubmit: (v: Values) => Promise<void>; destructive?: boolean; children?: ReactNode }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), id = useId(), { saving } = usePanel();
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); saving(true); setError('');
    try { await onSubmit(Object.fromEntries(new FormData(e.currentTarget).entries()) as Values); } catch (e) { setError(errorText(e)); } finally { setBusy(false); saving(false); }
  }
  return <form id={id} method="post" onSubmit={save} className="grid gap-5 empty:hidden">
    {fields.map(f => f.options
      ? <Choice key={f.name} label={f.label} name={f.name} initial={f.value} required={f.required !== false} options={f.options.map(o => [o.value, o.label] as const)} />
      : f.type === 'textarea' ? <LongField key={f.name} label={f.label} name={f.name} defaultValue={f.value} required={f.required !== false} maxLength={f.maxLength ?? 10000} />
      : <TextField key={f.name} label={f.label} name={f.name} type={f.type || 'text'} defaultValue={f.value} required={f.required !== false} maxLength={f.maxLength ?? 500} />)}
    {children}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <PanelFooter busy={busy}><Button type="submit" form={id} variant={destructive ? 'destructive' : 'default'} disabled={busy}>{busy ? 'Saving…' : submit}</Button></PanelFooter>
  </form>;
}
const Person = ({ id, name, note }: { id: string; name: string; note?: ReactNode }) => <div className="person"><InitialsAvatar id={id} name={name} size="small" /><div><strong>{name}</strong>{note && <small>{note}</small>}</div></div>;
/** Answers as they were given, one card per reviewer. */
function Answers({ feedback }: { feedback: Feedback[] }) {
  return <>{feedback.map((f, i) => <section key={i} className="answers"><h3>{typeNames[f.type]} <span>· {f.authorName || 'Anonymous colleague'}</span></h3>
    {f.answers.map((a, j) => <div key={j}><strong>{a.question}</strong><p>{typeof a.value === 'number' ? `${a.value} / 5` : a.value}</p></div>)}</section>)}</>;
}

export default function Workspace() {
 const deepLinked=useRef(false), overviewHeading=useRef<HTMLHeadingElement>(null), opener=useRef<HTMLElement|null>(null), recordOpener=useRef<HTMLElement|null>(null), windows=useRef(0);
 const [data,setData]=useState<Data>(),[error,setError]=useState(''),[view,setView]=useState('dashboard'),[search,setSearch]=useState(''),[page,setPage]=useState(0),[dialog,setDialog]=useState<Window|null>(null),[toast,setToast]=useState('');
 const [record,setRecord]=useState(''),[part,setPart]=useState('results'),[noticesOpen,setNoticesOpen]=useState(false);
 const [selectedCycle,setSelectedCycle]=useState(''),[reportResult,setReportResult]=useState<{query:string;rows:ReportRow[]}|null>(null),[reportTeam,setReportTeam]=useState(''),[reportType,setReportType]=useState('');
 async function refresh(){setError('');try{setData(await api('/api/workspace'));}catch(e){setError(errorText(e));}}
 useEffect(()=>{const syncView=()=>{const query=new URLSearchParams(location.search);const target=query.get('view')||'dashboard',known=titles[target]?target:'dashboard';setView(known);setRecord(query.get(recordKeys[known]??'')||'');setSearch('');setPage(0);setSelectedCycle('');};syncView();window.addEventListener('popstate',syncView);void refresh();return()=>window.removeEventListener('popstate',syncView);},[]);
 // Someone coming back to the tab sees what changed meanwhile.
 useEffect(()=>{const back=()=>{if(document.visibilityState==='visible')api('/api/workspace').then(setData).catch(()=>{});};document.addEventListener('visibilitychange',back);return()=>document.removeEventListener('visibilitychange',back);},[]);
 useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),4000);return()=>clearTimeout(timer);},[toast]);
 useEffect(()=>{
   if(!data)return;
   const url=new URL(location.href);
   if(url.searchParams.get('setup')!=='complete')return;
   url.searchParams.delete('setup');
   history.replaceState(null,'',url);
   overviewHeading.current?.focus();
 },[data]);
 const reportQuery=new URLSearchParams({
   search,
   ...(selectedCycle?{cycle:selectedCycle}:{}),
   ...(reportTeam?{team:reportTeam}:{}),
   ...(reportType?{type:reportType}:{}),
 }).toString();
 const reportRows=reportResult?.query===reportQuery?reportResult.rows:null;
 useEffect(()=>{
   if(view!=='reports')return;
   let current=true;
   api('/api/export?'+reportQuery).then((rows:ReportRow[])=>{
     if(current)setReportResult({query:reportQuery,rows});
   }).catch(cause=>{
     if(current)setError(errorText(cause));
   });
   return ()=>{current=false;};
 },[view,reportQuery,data]);
 function navigate(next:string){setView(next);setRecord('');setSearch('');setPage(0);setSelectedCycle('');setNoticesOpen(false);history.pushState({},'',`/?view=${next}`);}
 async function run(command:string,input:Record<string,unknown>={},close=true){await api('/api/workspace',{command,...input});await refresh();if(close)closeWindow();setToast('Changes saved');}
 async function action(command:string,input:Record<string,unknown>={}){try{await run(command,input);}catch(e){setError(errorText(e));}}
 const focused=()=>document.activeElement instanceof HTMLElement&&document.activeElement!==document.body?document.activeElement:null;
 /** Back to what opened it, or to the page title when that is gone. */
 function focusBack(from:HTMLElement|null){setTimeout(()=>{const target=from?.isConnected&&!from.matches(':disabled')?from:document.querySelector<HTMLElement>('[data-drawer-body]')??document.querySelector<HTMLElement>('[data-page-heading] h1');
   // A window opened meanwhile keeps the focus, and what is being typed there.
   const top=[...document.querySelectorAll('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]')].at(-1);
   if(!top||top.contains(target))target?.focus();
 },50);}
 function modal(title:string,body:ReactNode,description?:string,look:Partial<Window>={}){opener.current=focused();setDialog({key:++windows.current,title,body,description,...look});}
 function closeWindow(){setDialog(null);focusBack(opener.current);opener.current=null;}
 function openRecord(id:string){
   recordOpener.current=focused();setRecord(id);
   const url=new URL(location.href);url.searchParams.set('view',view);url.searchParams.set(recordKeys[view],id);history.replaceState(null,'',url);
 }
 function closeRecord(){
   setRecord('');const url=new URL(location.href);url.searchParams.delete(recordKeys[view]);history.replaceState(null,'',url);
   focusBack(recordOpener.current);recordOpener.current=null;
 }
 if(!data)return <main className="workspace-loading"><div className="brand"><AppMarkImage unoptimized data-brand-mark="" src="/product-mark.svg?v=1703ea174cae" width={28} height={28} alt="" /> Neander Performance Reviews</div>{error?<Alert><AlertDescription>{error}<Button variant="outline" onClick={refresh}>Try again</Button></AlertDescription></Alert>:<><Skeleton className="h-12 w-72"/><Skeleton className="h-64 w-full"/><p>Opening your workspace…</p></>}</main>;
 const d=data,hr=d.me.role==='hr_admin',manager=d.me.role==='manager',name=(id:string)=>d.people.find(p=>p.id===id)?.name||d.relatedPeople.find(p=>p.id===id)?.name||d.nominationChoices.flatMap(c=>c.people).find(p=>p.id===id)?.name||'Former colleague';
 const myReviews=d.assignments.filter(a=>'authorId'in a&&a.authorId===d.me.id) as Assignment[];
 const pending=myReviews.filter(a=>a.status==='draft'&&d.cycles.find(c=>c.id===a.cycleId)?.status==='open').sort((a,b)=>due(a).localeCompare(due(b)));
 const pendingAdvice=d.advice.filter(request=>request.incoming&&request.status==='pending').length;
 const unread=d.notices.filter(n=>!n.read).length;
 const cycleName=(id:string)=>d.cycles.find(c=>c.id===id)?.name||'Review cycle';
 function due(a:{cycleId:string}){return d.cycles.find(c=>c.id===a.cycleId)?.reviewDue??'';}
 function filtered<T>(items:T[],label:(x:T)=>string) {return items.filter(x=>label(x).toLowerCase().includes(search.trim().toLowerCase()));}
 const listSlice=<T,>(items:T[])=>items.slice(page*pageSize,(page+1)*pageSize);
 const inCycle=(a:{cycleId:string})=>!selectedCycle||a.cycleId===selectedCycle;
 const nothing=(text:string)=>search||selectedCycle?'Nothing matches. Try another search or filter.':text;
 const reviewTitle=(a:{type:string;subjectId:string})=>a.type==='self'?'Your self reflection':`${typeNames[a.type]} · ${name(a.subjectId)}`;
 function reviewEditor(a:Assignment){
   const c=d.cycles.find(c=>c.id===a.cycleId)!,locked=a.status==='submitted'||c.status!=='open'||Date.now()<Date.parse(c.start)||Date.now()>Date.parse(c.reviewDue);
   modal(reviewTitle(a),<ReviewEditor assignment={a} locked={locked} save={(answers,submit)=>run(submit?'review.submit':'review.save',{id:a.id,revision:a.revision,answers})}/>,
     `${c.name} · Due ${format(c.reviewDue)}. ${a.status==='submitted'?'Submitted, so it can no longer be changed.':locked?'This cycle is not accepting reviews now.':'Only you can see your draft. Describe a specific moment, its impact and a next step.'}`,{drawer:true});
 }
 if(!deepLinked.current){deepLinked.current=true;const linked=new URLSearchParams(location.search).get('review'),a=linked&&myReviews.find(x=>x.id===linked);if(a)setTimeout(()=>reviewEditor(a),0);}
 function summaryEditor(c:Cycle,subjectId:string,x?:Summary){
   const feedback=d.feedback.find(f=>f.cycleId===c.id&&f.subjectId===subjectId)?.feedback??[];
   modal(`Summary · ${name(subjectId)}`,<><Form fields={[{name:'text',label:'Manager summary',type:'textarea',value:x?.text},{name:'rating',label:'Original final rating',options:ratings,value:String(x?.originalRating||3)}]} submit="Save summary" onSubmit={v=>run('summary',{cycleId:c.id,subjectId,text:v.text,rating:Number(v.rating),revision:x?.revision||0})}/>
     <section className="stack"><h2>Submitted feedback</h2>{feedback.length?<Answers feedback={feedback}/>:<p className="text-sm text-muted-foreground">No feedback has been submitted yet.</p>}</section></>,
     'Managers and HR can see this summary. The employee sees it once results are released.',{drawer:true,wide:true});
 }
 function actionEditor(a?:DevelopmentAction,goal?:Goal) {
   modal(a?'Update development action':'New development action',<ActionEditor data={d} action={a} goal={goal} save={v=>run('action',v)}/>,undefined,{drawer:true});
 }
 function goalEditor(target:{goal:Goal}|{packet:Packet}) {
   const goal='goal' in target?target.goal:undefined;
   const fields:Field[]=[
     {name:'title',label:'Goal title',value:goal?.title},
     {name:'successMeasure',label:'What will success look like?',type:'textarea',value:goal?.successMeasure},
   ];
   if(goal){
     modal('Edit development goal',<Form fields={fields} submit="Save goal" onSubmit={value=>run('goal.save',{...value,id:goal.id,revision:goal.revision})}/>);
     return;
   }
   if(!('packet' in target))return;
   const packet=target.packet;
   const owners=d.actionChoices.find(choice=>choice.subjectId===packet.subjectId)?.owners??[];
   fields.push(
     {name:'actionTitle',label:'First action'},
     {name:'ownerId',label:'Action owner',options:options(owners),value:packet.subjectId},
     {name:'due',label:'Action due date',type:'date'},
   );
   modal('Create development goal',<Form fields={fields} submit="Save goal" onSubmit={async value=>{
     await run('goal.save',{...value,packetId:packet.id});
     navigate('actions');
   }}/>,`${cycleName(packet.cycleId)} · Version ${packet.version}. Define one outcome and its first action.`,{drawer:true});
 }
 function composeAdvice(){
   const requestId=crypto.randomUUID();
   modal('Ask for private advice',<Form fields={[
     {name:'recipientEmail',label:'Colleague’s workspace email',type:'email',maxLength:254},
     {name:'question',label:'What would you like advice on?',type:'textarea',maxLength:2000},
   ]} submit="Send request" onSubmit={async value=>{
     await run('advice.send',{...value,requestId});
     navigate('advice');
   }}/>, 'Only you and this colleague can see the request and reply in Neander Performance Reviews.');
 }
 async function updateAdvice(command:string,input:Record<string,unknown>){
   try{await run(command,input);}
   catch(cause){
     if(cause instanceof Error&&cause.message==='ADVICE_CLOSED')await refresh();
     throw cause;
   }
 }
 function replyToAdvice(request:Advice){
   modal(`Reply to ${request.colleague}`,<Form fields={[{name:'reply',label:'Your advice',type:'textarea',maxLength:2000}]}
     submit="Send reply" onSubmit={value=>updateAdvice('advice.reply',{...value,id:request.id})}/>,request.question);
 }
 function resolveAdviceRequest(request:Advice,mode:'cancel'|'decline'){
   modal(mode==='cancel'?'Cancel this advice request?':'Decline this advice request?',
     <Form fields={[]} destructive submit={mode==='cancel'?'Confirm cancellation':'Confirm decline'}
       onSubmit={()=>updateAdvice(`advice.${mode}`,{id:request.id})}/>,
     'You will both see that the request is closed.');
 }
 function addPerson(){
   modal('Add a person',<Form fields={[
     {name:'name',label:'Full name',maxLength:120},
     {name:'email',label:'Work email',type:'email',maxLength:254},
     {name:'role',label:'Role',value:'employee',options:[{value:'employee',label:'Employee'},{value:'manager',label:'Manager'},{value:'hr_admin',label:'HR administrator'}]},
     {name:'managerId',label:'Manager',options:[{value:'',label:'No manager'},...options(d.people.filter(p=>p.active&&p.role!=='employee'))],required:false},
     {name:'team',label:'Team',required:false,maxLength:100},
     {name:'title',label:'Job title',required:false,maxLength:120},
   ]} submit="Add person" onSubmit={values=>run('person.create',values)}/>,
   'You can invite them from People after saving.',{drawer:true});
 }
 async function invitePerson(person:Data['people'][number]){
   try{
     await api('/api/auth/invite',{personId:person.id});
     await refresh();setToast(d.mailEnabled&&d.schedulerConfigured?`Invitation to ${person.name} is on its way`:`Invitation saved. It is sent once email is set up`);
   }catch(cause){setError(errorText(cause));}
 }
 function personEditor(p:Data['people'][number]) {modal(`Edit ${p.name}`,<Form fields={[{name:'name',label:'Full name',value:p.name},{name:'team',label:'Team',value:p.team,required:false},{name:'title',label:'Job title',value:p.title,required:false},{name:'managerId',label:'Manager',options:[{value:'',label:'No manager'},...options(d.people.filter(x=>x.id!==p.id&&x.active&&x.role!=='employee'))],value:p.managerId||'',required:false},{name:'role',label:'Role',options:[{value:'hr_admin',label:'HR administrator'},{value:'manager',label:'Manager'},{value:'employee',label:'Employee'}],value:p.role},{name:'active',label:'Access',options:[{value:'true',label:'Active'},{value:'false',label:'Inactive'}],value:String(p.active)}]} submit="Save person" onSubmit={v=>run('person.update',{id:p.id,revision:p.revision||0,...v,active:v.active==='true'})}/>,'Changing access signs this person out. Their reviews and history stay.',{drawer:true});}
 function importPeople(){modal('Import people',<ImportPeople preview={csv=>api('/api/workspace',{command:'people.preview',csv})} apply={(csv,directoryVersion)=>run('people.apply',{csv,directoryVersion})}/>,'The whole file is checked before anything changes. Existing people are matched by email.',{drawer:true});}
 function templateEditor(t?:Template){modal(t?t.name:'Create a template',<TemplateEditor template={t} save={v=>run('template',v)}/>,t?`Version ${t.version}. Saving makes a new version; cycles already started keep their questions.`:'Cycles use these questions for their reviews.',{drawer:true});}
 function newCycle(){modal('Create a review cycle',<CycleEditor data={d} save={v=>run('cycle',v)}/>,'Choose who takes part, the deadlines and a template for each review type.',{drawer:true,wide:true});}
 function cycleCloseout(c:Cycle){
   modal(`Cycle closeout · ${c.name}`,<CycleCloseout
     load={()=>api('/api/workspace',{command:'cycle.closeout',cycleId:c.id})}
     release={(selection,confirmPeerOmission)=>run('release.batch',{cycleId:c.id,selection,confirmPeerOmission},false)}
   />,'Select the people whose results are ready to be released for the first time.',{drawer:true,wide:true,keep:true});
 }
 function cycleSettings(c:Cycle){modal('Cycle settings',<CycleSettings cycle={c} save={v=>run('cycle.update',{id:c.id,revision:c.revision,...v})}/>,'These rules apply to future releases. Results already released stay as they are.',{drawer:true});}
 function confirmRelease(c:Cycle, subject:{id:string;name:string}, summary:Summary, expectedVersion:number) {
   const omit=d.peerReleaseOmissions.some(row=>row.cycleId===c.id&&row.subjectId===subject.id);
   modal('Release results',<Form fields={[]} submit="Release results" onSubmit={v=>run('release',{cycleId:c.id,cycleRevision:c.revision,subjectId:subject.id,
       revision:summary.revision,expectedVersion,confirmPeerOmission:v.confirmPeerOmission==='on'})}>
       {omit&&<div className="space-y-2 text-sm">
         <p>Reviewer names are hidden. To include feedback from nominated peers, enable reviewer names in Cycle settings.</p>
         <label className="flex items-center gap-2"><input type="checkbox" name="confirmPeerOmission" required/> Omit nominated peer feedback from this release</label>
       </div>}
     </Form>,`${subject.name} will see version ${expectedVersion+1}.${expectedVersion?' Earlier versions stay in Results.':''}`);
 }
 const statusReason=(c:Cycle,verb:'Close'|'Reopen'|'Archive'|'Restore',next:string,intro:string,description?:string)=>modal(`${verb} ${c.name}?`,
   <StatusReason intro={intro} confirmLabel={`${verb} cycle`} ariaLabel={`Confirm ${verb.toLowerCase()} — ${c.name}`} destructive={verb==='Close'} confirm={reason=>run('cycle.status',{id:c.id,revision:c.revision,status:next,reason})}/>,description);
 /** What HR can do with a whole cycle, apart from its closeout. */
 const cycleMenu=(c:Cycle)=>[
   ...(c.status==='open'?[
     {label:'Cycle settings',run:()=>cycleSettings(c)},
     {label:'Generate missing assignments',run:()=>void action('generate',{id:c.id})},
     {label:'Queue reminders',run:()=>void action('reminders')},
     {label:'Close cycle',run:()=>statusReason(c,'Close','closed','Closing locks every review, nomination, summary, release and acknowledgment in this cycle. HR can reopen it later.','Reviewers cannot save or submit until it is reopened.')},
   ]:[]),
   ...(c.status==='closed'?[
     {label:'Reopen cycle',run:()=>statusReason(c,'Reopen','open','Reopening lets reviewers save and submit again within the cycle dates.')},
     {label:'Archive cycle',run:()=>statusReason(c,'Archive','archived','Archiving hides the cycle from active work. It can be restored later.')},
   ]:[]),
   ...(c.status==='archived'?[{label:'Restore cycle',run:()=>statusReason(c,'Restore',c.previousStatus||'closed','Restoring returns the cycle to its status before it was archived.')}]:[]),
 ];
 const nominate=(c:Cycle)=>modal('Nominate a peer',<Form fields={[{name:'authorId',label:'Who can share a useful perspective?',options:options(d.nominationChoices.find(choices=>choices.cycleId===c.id)?.people||[])}]} submit="Send nomination" onSubmit={v=>run('nominate',{cycleId:c.id,...v})}/>,'Your manager or HR approves it first.');
 const canDecide=(c:Cycle,subjectId:string)=>c.status==='open'&&Date.now()<=Date.parse(c.nominationDue)&&(hr||(manager&&c.roster.some(r=>r.id===subjectId&&r.managerId===d.me.id)&&d.people.find(p=>p.id===subjectId)?.managerId===d.me.id));
 function cycleBody(c:Cycle){
   const nominations=d.nominations.filter(n=>n.cycleId===c.id);
   const team=hr||manager?c.roster.filter(r=>hr||(r.managerId===d.me.id&&d.people.find(p=>p.id===r.id)?.managerId===d.me.id)):[];
   return <>
     <Facts rows={[['Status',status(c.status)],['Starts',format(c.start)],['Nominations due',format(c.nominationDue)],['Reviews due',format(c.reviewDue)],['Planned release',format(c.releaseDate)]]}/>
     {nominations.length>0&&<section className="stack"><h2>Peer nominations</h2><ul className="lines">{nominations.map(n=><li key={n.id}><span>{name(n.subjectId)} nominated {name(n.authorId)}</span>
       {n.status==='pending'&&canDecide(c,n.subjectId)?<div className="flex gap-2"><Button variant="outline" aria-label={`Reject nomination for ${name(n.subjectId)} — ${c.name}`} onClick={()=>action('nomination.decide',{id:n.id,approve:false})}>Reject</Button><Button variant="outline" aria-label={`Approve nomination for ${name(n.subjectId)} — ${c.name}`} onClick={()=>action('nomination.decide',{id:n.id,approve:true})}>Approve</Button></div>:status(n.status)}</li>)}</ul></section>}
     {team.length>0&&<section className="stack"><h2>Participants</h2><Records label={`${c.name} participant progress`} rows={team} empty="No participants yet." columns={[
       {head:count(team.length,'participant'),cell:r=><Person id={r.id} name={r.name} note={r.team}/>},
       {head:'Reviews',cell:r=>{const all=d.assignments.filter(a=>a.cycleId===c.id&&a.subjectId===r.id);return <span className="whitespace-nowrap tabular-nums">{all.filter(a=>a.status==='submitted').length} of {all.length}</span>;}},
       {head:'Rating',from:'sm',cell:r=>{const x=d.summaries.find(x=>x.cycleId===c.id&&x.subjectId===r.id);return x?<span className="whitespace-nowrap">{x.rating} / 5{x.calibrationReason&&<small className="block text-xs text-muted-foreground">Calibrated</small>}</span>:dash;}},
       {head:<span className="sr-only">Actions</span>,cell:r=>{
         const x=d.summaries.find(x=>x.cycleId===c.id&&x.subjectId===r.id),version=d.packets.filter(x=>x.cycleId===c.id&&x.subjectId===r.id).length;
         const submitted=hr?d.assignments.filter(a=>a.cycleId===c.id&&a.subjectId===r.id&&a.status==='submitted'):[];
         if(c.status!=='open')return null;
         return <div className="row-actions"><MoreMenu label={`Actions for ${r.name} — ${c.name}`} items={[
           {label:x?'Edit summary':'Write summary',run:()=>summaryEditor(c,r.id,x)},
           ...(hr&&x?[{label:'Calibrate rating',run:()=>modal('Calibrate rating',<Form fields={[{name:'rating',label:'Calibrated rating',options:ratings,value:String(x.rating)},{name:'reason',label:'Calibration reason',type:'textarea'}]} submit="Save calibration" onSubmit={v=>run('calibrate',{id:x.id,revision:x.revision,rating:Number(v.rating),reason:v.reason})}/>,r.name)}]:[]),
           ...(hr&&x&&Date.now()>=Date.parse(c.releaseDate)?[{label:version?`Release version ${version+1}`:'Release results',run:()=>confirmRelease(c,r,x,version)}]:[]),
           ...submitted.map((a,index)=>({label:`Reopen ${typeNames[a.type].toLowerCase()}${submitted.filter(item=>item.type===a.type).length>1?' · '+(d.submittedFeedback.find(item=>item.id===a.id)?.authorName||'Review '+(index+1)):''}`,
             run:()=>modal('Reopen submitted review',<Form fields={[{name:'reason',label:'Reason for reopening',type:'textarea'}]} submit="Reopen review" onSubmit={v=>run('review.reopen',{id:a.id,revision:a.revision,reason:v.reason})}/>,`${typeNames[a.type]} of ${r.name}`)})),
         ]}/></div>;}},
     ]}/></section>}
   </>;
 }
 function cycleFooter(c:Cycle){
   const canNominate=c.status==='open'&&c.roster.some(r=>r.id===d.me.id)&&d.nominationChoices.some(x=>x.cycleId===c.id);
   if(!hr&&!canNominate)return undefined;
   return <>{hr&&<MoreMenu label={`More actions — ${c.name}`} items={cycleMenu(c)}/>}{canNominate&&<Button variant={hr?'outline':'default'} onClick={()=>nominate(c)}>Nominate a peer</Button>}{hr&&<Button aria-label={`Cycle closeout — ${c.name}`} onClick={()=>cycleCloseout(c)}>Cycle closeout</Button>}</>;
 }
 const acknowledged=(p:Packet)=>d.acknowledgments.find(a=>a.packetId===p.id);
 const packetBody=(p:Packet)=><>
   <Facts rows={[['Rating',`${p.rating} / 5`],['Version',p.version],['Released',format(p.releasedAt)],['Acknowledged',acknowledged(p)?format(acknowledged(p)!.at):d.cycles.find(c=>c.id===p.cycleId)?.status==='open'?'Not yet':'Not before the cycle closed']]}/>
   <section className="stack"><h2>Summary</h2><p className="whitespace-pre-wrap">{p.summary}</p>
     {p.calibrationReason&&<p className="text-muted-foreground">Calibrated from {p.originalRating} / 5 to {p.rating} / 5: {p.calibrationReason}</p>}</section>
   {(p.feedback.length>0||p.peerFeedbackOmitted)&&<section className="stack"><h2>Feedback</h2><Answers feedback={p.feedback}/>
     {p.peerFeedbackOmitted&&<p className="text-muted-foreground">Nominated peer feedback was left out to protect reviewer identities.</p>}</section>}
 </>;
 function packetFooter(p:Packet){
   const canPlan=!hr&&d.actionChoices.some(choice=>choice.subjectId===p.subjectId),planned=d.goals.some(g=>g.source?.id===p.id);
   const canAcknowledge=p.subjectId===d.me.id&&!acknowledged(p)&&d.cycles.find(c=>c.id===p.cycleId)?.status==='open';
   if(!canPlan&&!canAcknowledge)return undefined;
   return <>{canPlan&&(planned?<Button variant="outline" onClick={()=>navigate('actions')}>View development goals</Button>:<Button variant={canAcknowledge?'outline':'default'} onClick={()=>goalEditor({packet:p})}>Create development goal</Button>)}
     {canAcknowledge&&<Button onClick={()=>action('acknowledge',{id:p.id})}>Acknowledge results</Button>}</>;
 }
 const actionFacts=(a:DevelopmentAction)=>modal(a.title,<Facts rows={[['For',name(a.subjectId)],['Owner',name(a.ownerId)],['Due',format(a.due)],['Progress',status(a.progress)],['Notes',a.notes||dash]]}/>);
 const canEditAction=(a:DevelopmentAction)=>!a.goalId||!!d.goals.find(g=>g.id===a.goalId)?.canEdit;
 const openAction=(a:DevelopmentAction)=>canEditAction(a)?actionEditor(a):actionFacts(a);
 const actionTable=(rows:DevelopmentAction[],heading:string,empty:ReactNode,inGoal=false)=><Records label={heading} rows={rows} open={openAction} empty={empty} columns={[
   {head:count(rows.length,'action'),cell:a=><><span>{a.title}</span>{!inGoal&&a.goalId&&<small>{d.goals.find(g=>g.id===a.goalId)?.title}</small>}</>},
   ...(inGoal?[]:[{head:'For',from:'sm' as const,cell:(a:DevelopmentAction)=><Person id={a.subjectId} name={name(a.subjectId)}/>}]),
   {head:'Owner',from:inGoal?'sm' as const:'lg' as const,cell:a=>name(a.ownerId)},
   {head:'Due',cell:a=><span className="whitespace-nowrap">{format(a.due)}</span>},{head:'Progress',cell:a=>status(a.progress)},
 ]}/>;
 const goalActions=(g:Goal)=>d.actions.filter(a=>a.goalId===g.id).sort((a,b)=>a.due.localeCompare(b.due));
 const goalBody=(g:Goal)=><>
   <Facts rows={[['For',name(g.subjectId)],['Based on',g.source?<a className="underline underline-offset-4" href={`/?view=history&packet=${encodeURIComponent(g.source.id)}`}>{cycleName(g.source.cycleId)}, version {g.source.version}</a>:'Results you cannot open']]}/>
   <section className="stack"><h2>Success measure</h2><p className="whitespace-pre-wrap">{g.successMeasure}</p></section>
   <section className="stack"><h2>Actions</h2>{actionTable(goalActions(g),'Goal actions','No actions yet.',true)}</section>
 </>;
 const goalFooter=(g:Goal)=>g.canEdit?<><Button variant="outline" onClick={()=>goalEditor({goal:g})}>Edit goal</Button><Button onClick={()=>actionEditor(undefined,g)}>Add action</Button></>:undefined;
 const adviceBody=(r:Advice)=><>
   <Facts rows={[[r.incoming?'From':'To',r.colleague],['Asked',format(r.createdAt)],['Status',status(r.status)],...(r.status==='pending'?[]:[[sentence(r.status),format(r.resolvedAt)] as const])]}/>
   <section className="stack"><h2>Question</h2><p className="whitespace-pre-wrap">{r.question}</p></section>
   {r.status==='answered'&&<section className="stack"><h2>Reply</h2><p className="whitespace-pre-wrap">{r.reply}</p></section>}
 </>;
 const adviceFooter=(r:Advice)=>r.status!=='pending'?undefined:r.incoming
   ?<><Button variant="outline" onClick={()=>resolveAdviceRequest(r,'decline')}>Decline</Button><Button onClick={()=>replyToAdvice(r)}>Reply</Button></>
   :<Button variant="outline" onClick={()=>resolveAdviceRequest(r,'cancel')}>Cancel request</Button>;

 // The record the address names, always drawn from the latest data.
 const shown=(()=>{
   if(!record)return null;
   if(view==='cycles'){const c=d.cycles.find(c=>c.id===record);return c&&{title:c.name,body:cycleBody(c),footer:cycleFooter(c)};}
   if(view==='history'){const p=d.packets.find(p=>p.id===record);if(p)return {title:`${name(p.subjectId)} · ${cycleName(p.cycleId)}`,body:packetBody(p),footer:packetFooter(p)};
     const a=d.submittedFeedback.find(a=>a.id===record);return a&&{title:reviewTitle(a).replace('Your self reflection',`Self reflection · ${name(a.subjectId)}`),footer:undefined,
       body:<><Facts rows={[['Written by',a.authorName||'Former colleague'],['Cycle',cycleName(a.cycleId)],['Submitted',a.submittedAt?format(a.submittedAt):dash]]}/><Answers feedback={[{type:a.type,authorName:a.authorName,answers:a.questions.filter(q=>a.answers[q.id]!==undefined).map(q=>({question:q.text,value:a.answers[q.id]}))}]}/></>};}
   if(view==='actions'){const g=d.goals.find(g=>g.id===record);return g&&{title:g.title,body:goalBody(g),footer:goalFooter(g)};}
   if(view==='advice'){const r=d.advice.find(r=>r.id===record);return r&&{title:r.incoming?`Request from ${r.colleague}`:`Request to ${r.colleague}`,body:adviceBody(r),footer:adviceFooter(r)};}
   return null;
 })();
 const missing:Record<string,string>={cycles:'This cycle is unavailable.',history:'These results are unavailable.',advice:'This request is unavailable.',actions:'This goal is unavailable.'};

 const searchBox=<ListSearch label={`Search ${titles[view].toLowerCase()}`} value={search} onChange={value=>{setSearch(value);setPage(0);}}/>;
 const pick=(set:(value:string)=>void)=>(value:string)=>{set(value);setPage(0);};
 const cycleFilter=<Filter label="Filter by cycle" value={selectedCycle} onChange={pick(setSelectedCycle)} options={[['','All cycles'],...d.cycles.map(c=>[c.id,c.name] as const)]}/>;
 const teams=[...new Set(d.cycles.flatMap(c=>c.roster.map(r=>r.team)))].filter(Boolean);
 const list=<T extends {id:string}>(rows:T[],draw:(rows:T[])=>ReactNode)=><>{draw(listSlice(rows))}<Pager length={rows.length} page={page} setPage={setPage}/></>;

 const reviewRows=()=>filtered(myReviews.filter(inCycle),a=>`${reviewTitle(a)} ${cycleName(a.cycleId)}`).sort((a,b)=>a.status.localeCompare(b.status)||due(a).localeCompare(due(b))||a.id.localeCompare(b.id));
 const packetRows=()=>filtered(d.packets.filter(inCycle),p=>`${name(p.subjectId)} ${cycleName(p.cycleId)} ${p.summary}`).sort((a,b)=>b.releasedAt.localeCompare(a.releasedAt)||a.id.localeCompare(b.id));
 const submittedRows=()=>filtered(d.submittedFeedback.filter(inCycle),a=>`${name(a.subjectId)} ${a.authorName} ${cycleName(a.cycleId)} ${typeNames[a.type]}`);
 const openCycles=d.cycles.filter(c=>c.status==='open');
 const progress=(c:Cycle)=>{const all=d.assignments.filter(a=>a.cycleId===c.id);return {total:all.length,done:all.filter(a=>a.status==='submitted').length};};
 const bar=(c:Cycle)=>{const {total,done}=progress(c);return <div className="progress"><span className="tabular-nums">{done} of {total}</span><i style={{'--part':`${total?done/total*100:0}%`} as React.CSSProperties}/></div>;};

 const heading:Record<string,ReactNode>={
   reviews:null,
   cycles:<>{searchBox}{hr&&<Button onClick={newCycle}><Plus/>Create cycle</Button>}</>,
   people:<>{searchBox}{hr&&<><Button variant="outline" onClick={importPeople}>Import people</Button><Button onClick={addPerson}><Plus/>Add person</Button></>}</>,
   reports:<MoreMenu text="Export" items={['csv','pdf'].map(kind=>({label:`Download ${kind.toUpperCase()}`,href:`/api/export?${reportQuery}&format=${kind}`}))}/>,
   actions:<>{searchBox}<Button onClick={()=>actionEditor()}><Plus/>New action</Button></>,
   advice:<>{searchBox}<Button onClick={composeAdvice}><Plus/>New request</Button></>,
   templates:<>{searchBox}<Button onClick={()=>templateEditor()}><Plus/>New template</Button></>,
   activity:searchBox,outbox:searchBox,
 };
 const toItem=(n:{id:string;label:string;icon:typeof Bell})=>({href:'/?view='+n.id,label:n.label,icon:n.icon,
   countLabel:n.id==='advice'&&pendingAdvice?count(pendingAdvice,'request')+' awaiting your reply':undefined,
   count:(n.id==='reviews'?pending.length:n.id==='advice'?pendingAdvice:0)||undefined});
 const shownPages=pages.map(toItem);
 const links=[...shownPages.slice(0,1),{href:'/?view=notifications',label:'Notifications',icon:Bell,count:unread||undefined,countLabel:unread?`${unread} unread`:undefined,open:()=>setNoticesOpen(open=>!open),expanded:noticesOpen},...shownPages.slice(1)];
 const manage=managePages.filter(n=>hr||n.id==='settings').map(toItem);
 const allowed=hr||!['templates','activity','outbox'].includes(view);

 return <><AppShell brand={{name:'Neander Performance Reviews',href:'/?view=dashboard',mark:<AppMarkImage unoptimized data-brand-mark="" src="/product-mark.svg?v=1703ea174cae" width={28} height={28} alt="" />}}
   workspace={{name:'Review workspace'}} groups={[{caption:'Workspace',items:links}]} manage={manage}
   current={'/?view='+view} crumbs={[{label:managePages.some(n=>n.id===view)?'Manage':'Workspace',href:'/?view=dashboard'},{label:titles[view]}]}
   onNavigate={(event,href)=>{event.preventDefault();navigate(href.split('=')[1]);}}
   account={{page:{href:'/?view=settings',label:'Settings'},id:d.me.id,name:d.me.name,email:d.me.email,role:roleNames[d.me.role],
     signOut:async()=>{try{await api('/api/auth/logout',{});location.assign('/login');}catch{setError('Unable to sign out. Please try again.');}}}}>
 <PageEnter page={view}><div className="review-body">
 <div data-page-heading=""><div><h1 ref={overviewHeading} tabIndex={-1}>{titles[view]}</h1></div>{heading[view]&&allowed&&<div data-heading-actions="">{heading[view]}</div>}</div>
 {error&&<Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center justify-between gap-3">{error}<Button variant="outline" size="sm" onClick={refresh}>Try again</Button></AlertDescription></Alert>}
 {record&&!shown&&<Alert><AlertDescription>{missing[view]}</AlertDescription></Alert>}

 {view==='dashboard'&&<div className="grid gap-6" onClick={event=>{
   const link=event.target instanceof Element&&event.target.closest<HTMLAnchorElement>('a[data-stat], a[data-panel-link]');
   if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   event.preventDefault();navigate(new URL(link.href).searchParams.get('view')!);
 }}>
   <StatCards label="Review overview" items={[
     {label:'Your open reviews',value:pending.length,icon:ClipboardCheck,tone:'work',href:'/?view=reviews'},
     {label:'Active cycles',value:openCycles.length,icon:CalendarDays,tone:'time',href:'/?view=cycles'},
     {label:'Open development actions',value:d.actions.filter(a=>a.progress!=='complete').length,icon:Target,tone:'status',href:'/?view=actions'},
   ]}/>
   <div className="columns">
     <section data-panel="" aria-labelledby="next-steps"><PanelHeading id="next-steps" title="Your next steps">{pending.length>4&&<Button asChild variant="outline"><a data-panel-link="" href="/?view=reviews">View all</a></Button>}</PanelHeading>
       {pending.length?<ul data-panel-list="">{pending.slice(0,4).map(a=><li key={a.id} className="opens"><div className="min-w-0 flex-1"><button type="button" onClick={()=>reviewEditor(a)}>{a.type==='self'?'Write your self reflection':`Share feedback for ${name(a.subjectId)}`}</button><small>{cycleName(a.cycleId)}</small></div><span className="whitespace-nowrap text-muted-foreground">Due {format(due(a))}</span><ChevronRight aria-hidden="true" size={16}/></li>)}</ul>:<Empty>No reviews to complete.</Empty>}</section>
     <section data-panel="" aria-labelledby="active-cycles"><PanelHeading id="active-cycles" title="Active cycles"/>
       {openCycles.length?<ul data-panel-list="">{openCycles.slice(0,4).map(c=><li key={c.id}><div className="min-w-0 flex-1"><strong>{c.name}</strong><small>Reviews due {format(c.reviewDue)}</small></div>{bar(c)}</li>)}</ul>
         :<div className="grid justify-items-center gap-4 p-8 text-center text-sm text-muted-foreground"><p>{hr&&!d.cycles.length?'Add the people who take part, then set up your first review cycle.':'No cycle is open right now.'}</p>
           {hr&&!d.cycles.length&&<div className="flex flex-wrap justify-center gap-2"><Button variant="outline" onClick={()=>navigate('cycles')}>Set up a cycle</Button><Button onClick={()=>navigate('people')}>Open people</Button></div>}</div>}</section>
   </div>
 </div>}

 {view==='reviews'&&<><div data-list-tools="">{cycleFilter}{searchBox}</div>
   {(()=>{const all=reviewRows();return list(all,rows=><Records label="Your reviews" rows={rows} open={reviewEditor} empty={nothing('Reviews assigned to you will appear here.')} columns={[
     {head:count(all.length,'review'),cell:a=><><span>{a.type==='self'?'Your self reflection':name(a.subjectId)}</span><small>{cycleName(a.cycleId)}</small></>},
     {head:'Type',from:'sm',cell:a=>typeNames[a.type]},{head:'Due',from:'sm',cell:a=><span className="whitespace-nowrap">{due(a)?format(due(a)):dash}</span>},{head:'Status',cell:a=>status(a.status)},
   ]}/>);})()}</>}

 {view==='cycles'&&(()=>{const all=filtered(d.cycles,c=>c.name);return list(all,rows=><Records label="Review cycles" rows={rows} open={c=>openRecord(c.id)} empty={nothing(hr?'Create a cycle to start collecting reviews.':'Cycles you take part in will appear here.')} columns={[
   {head:count(all.length,'cycle'),cell:c=><><span>{c.name}</span><small>{hr?count(c.roster.length,'participant'):`Starts ${format(c.start)}`}</small></>},
   {head:'Reviews due',from:'sm',cell:c=><span className="whitespace-nowrap">{format(c.reviewDue)}</span>},{head:'Planned release',from:'lg',cell:c=><span className="whitespace-nowrap">{format(c.releaseDate)}</span>},
   {head:'Submitted',from:'sm',cell:bar},{head:'Status',cell:c=>status(c.status)},
 ]}/>);})()}

 {view==='people'&&(()=>{const all=filtered(d.people,p=>`${p.name} ${p.email} ${p.team} ${p.title}`).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));return list(all,rows=><Records label="People" rows={rows} open={hr?personEditor:undefined} empty={nothing('No people yet.')} columns={[
   {head:count(all.length,'person','people'),cell:p=><Person id={p.id} name={p.name} note={p.email}/>},
   {head:'Team',from:'sm',cell:p=>p.team||p.title?<span>{p.team||p.title}{p.team&&p.title&&<small className="block text-xs text-muted-foreground">{p.title}</small>}</span>:dash},
   {head:'Manager',from:'lg',cell:p=>p.managerId?name(p.managerId):dash},
   ...(hr?[{head:'Role',from:'lg' as const,cell:(p:Person)=>p.role?roleNames[p.role]:dash}]:[]),
   {head:'Status',cell:p=>status(p.active?'active':'inactive')},
   ...(hr?[{head:<span className="sr-only">Actions</span>,cell:(p:Person)=><div className="row-actions"><MoreMenu label={`Actions for ${p.name}`} items={[{label:'Edit',run:()=>personEditor(p)},...(p.canInvite?[{label:'Send invitation',run:()=>void invitePerson(p)}]:[])]}/></div>}]:[]),
 ]}/>);})()}

 {view==='reports'&&<><div data-list-tools="">{cycleFilter}
     <Filter label="Filter report team" value={reportTeam} onChange={pick(setReportTeam)} options={[['','All teams'],...teams.map(team=>[team,team] as const)]}/>
     <Filter label="Filter report type" value={reportType} onChange={pick(setReportType)} options={[['','All review types'],...Object.entries(typeNames)] as Option[]}/>{searchBox}</div>
   {reportRows===null?<p role="status" className="text-sm text-muted-foreground">{error?'The report could not be loaded.':'Loading report…'}</p>:<>
   <div data-table-frame="" role="region" aria-label="Completion and ratings" className="min-w-0 overflow-auto">{reportRows.length?<Table aria-label="Completion and ratings">
     <TableHeader><TableRow>{['Cycle','Type','Assigned','Submitted','Overdue','Average','Ratings'].map((h,i)=><TableHead key={h} className={i>=2?'text-right':undefined}>{h}</TableHead>)}</TableRow></TableHeader>
     <TableBody>{listSlice(reportRows).map(r=><TableRow key={JSON.stringify([r.cycleId,r.team,r.type])}><TableCell><span className="font-medium">{r.cycle}</span><small className="block text-xs text-muted-foreground">{r.team}</small></TableCell><TableCell className="whitespace-nowrap">{typeNames[r.type]}</TableCell>
       {[r.assigned,r.submitted,r.overdue,r.average,r.ratingCount].map((n,i)=><TableCell key={i} className="text-right tabular-nums">{n??(r.suppressed?<span className="text-muted-foreground">Hidden</span>:dash)}</TableCell>)}</TableRow>)}</TableBody></Table>:<Empty>{nothing('Results will appear here once reviews are assigned.')}</Empty>}</div>
   {reportRows.some(r=>r.suppressed)&&<p className="text-sm text-muted-foreground">Numbers are hidden where a group is too small to stay anonymous.</p>}
   <Pager length={reportRows.length} page={page} setPage={setPage}/></>}</>}

 {view==='actions'&&(()=>{
   const goals=filtered(d.goals,g=>`${g.title} ${g.successMeasure} ${name(g.subjectId)} ${goalActions(g).map(a=>a.title).join(' ')}`);
   const actions=filtered(d.actions,a=>`${a.title} ${a.notes} ${name(a.subjectId)} ${d.goals.find(g=>g.id===a.goalId)?.title??''}`).sort((a,b)=>Number(a.progress==='complete')-Number(b.progress==='complete')||a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
   return <>{goals.length>0&&<Records label="Development goals" rows={goals} open={g=>openRecord(g.id)} empty="" columns={[
       {head:count(goals.length,'goal'),cell:g=><span>{g.title}</span>},{head:'For',from:'sm',cell:g=><Person id={g.subjectId} name={name(g.subjectId)}/>},
       {head:'Actions complete',cell:g=><span className="whitespace-nowrap tabular-nums">{goalActions(g).filter(a=>a.progress==='complete').length} of {goalActions(g).length}</span>}]}/>}
     {list(actions,rows=>actionTable(rows,'Development actions',nothing('Actions agreed after a review will appear here.')))}</>;
 })()}

 {view==='advice'&&(()=>{const all=filtered(d.advice,r=>`${r.colleague} ${r.question} ${r.status}`);return list(all,rows=><Records label="Advice requests" rows={rows} open={r=>openRecord(r.id)} empty={nothing('Your requests and replies will appear here.')} columns={[
   {head:count(all.length,'request'),cell:r=><><span>{r.question}</span><small>{r.incoming?'From':'To'} {r.colleague}</small></>},
   {head:'Asked',from:'sm',cell:r=><span className="whitespace-nowrap">{format(r.createdAt)}</span>},{head:'Status',cell:r=>status(r.status)},
 ]}/>);})()}

 {view==='history'&&<><div data-list-tools="">{hr&&<div data-tab-scroll=""><Segments label="Results" value={part} onSelect={value=>{setPart(value);setPage(0);}} options={[{value:'results',label:'Released results'},{value:'reviews',label:'Submitted reviews'}]}/></div>}{cycleFilter}{searchBox}</div>
   {hr&&part==='reviews'?(()=>{const all=submittedRows();return list(all,rows=><Records label="Submitted reviews" rows={rows} open={a=>openRecord(a.id)} empty={nothing('Submitted reviews will appear here. Only HR can see them.')} columns={[
     {head:count(all.length,'review'),cell:a=><><span>{name(a.subjectId)}</span><small>{cycleName(a.cycleId)}</small></>},{head:'Type',cell:a=>typeNames[a.type]},{head:'Written by',from:'sm',cell:a=>a.authorName||'Former colleague'},
   ]}/>);})():(()=>{const all=packetRows();return list(all,rows=><Records label="Released results" rows={rows} open={p=>openRecord(p.id)} empty={nothing('Results will appear here when HR releases them.')} columns={[
     {head:count(all.length,'result'),cell:p=><><span>{name(p.subjectId)}</span><small>{cycleName(p.cycleId)}{p.version>1&&`, version ${p.version}`}</small></>},
     {head:'Rating',cell:p=><span className="whitespace-nowrap">{p.rating} / 5</span>},{head:'Released',from:'sm',cell:p=><span className="whitespace-nowrap">{format(p.releasedAt)}</span>},
     {head:'Acknowledged',from:'sm',cell:p=>acknowledged(p)?format(acknowledged(p)!.at):dash},
   ]}/>);})()}</>}

 {view==='templates'&&hr&&(()=>{const all=filtered(d.templates,t=>`${t.name} ${typeNames[t.type]}`);return list(all,rows=><Records label="Question library" rows={rows} open={templateEditor} empty={nothing('Create a template with the questions a cycle should ask.')} columns={[
   {head:count(all.length,'template'),cell:t=><><span>{t.name[0].toUpperCase()+t.name.slice(1)}</span><small>{count(t.questions.length,'question')}</small></>},{head:'Type',cell:t=>typeNames[t.type]},{head:'For',from:'sm',cell:t=>roleNames[t.role]},{head:'Version',from:'sm',cell:t=>t.version},
 ]}/>);})()}

 {view==='activity'&&hr&&(()=>{const all=filtered(d.audits.slice().reverse(),a=>`${a.action} ${name(a.actorId)} ${a.reason??''}`);return list(all,rows=><Records label="Activity log" rows={rows} empty={nothing('Changes to people, cycles and results will appear here.')} columns={[
   {head:count(all.length,'event'),cell:a=><><span>{sentence(a.action)}</span>{a.reason&&<small>{a.reason}</small>}</>},
   {head:'Change',from:'lg',cell:a=>a.before===undefined&&a.after===undefined?dash:<Change before={a.before} after={a.after}/>},
   {head:'By',cell:a=><Person id={a.actorId} name={name(a.actorId)}/>},{head:'Date',from:'sm',cell:a=><span className="whitespace-nowrap">{format(a.at)}</span>},
 ]}/>);})()}

 {view==='outbox'&&hr&&<>{!d.mailEnabled&&d.outbox.length>0&&<Alert><AlertDescription>Email is not set up yet, so these messages have not been sent.</AlertDescription></Alert>}
   {(()=>{const all=filtered(d.outbox,n=>`${name(n.recipientId)} ${messageNames[n.kind]} ${n.status}`).slice().reverse();return list(all,rows=><Records label="Email outbox" rows={rows} empty={nothing('Emails to your team will appear here.')} columns={[
     {head:count(all.length,'message'),cell:n=><Person id={n.recipientId} name={name(n.recipientId)}/>},{head:'Message',cell:n=>messageNames[n.kind]??sentence(n.kind)},
     {head:'Detail',from:'lg',cell:n=>mailDetail(n,d.mailEnabled)||dash},{head:'Attempts',from:'lg',cell:n=>n.attempts},
     {head:'Status',cell:n=>status(n.status==='stale'&&n.diagnostic==='accepted by provider'?'sent':n.status)},
     {head:<span className="sr-only">Actions</span>,cell:n=>n.status==='disabled'||(n.status==='failed'&&n.diagnostic==='DELIVERY_REJECTED'&&n.attempts<5)?<div className="row-actions"><MoreMenu label={`Actions for the ${(messageNames[n.kind]??n.kind).toLowerCase()} message to ${name(n.recipientId)}`} items={[{label:'Send again',run:()=>void action('outbox.retry',{id:n.id})}]}/></div>:null},
   ]}/>);})()}</>}

 {view==='settings'&&<><section className="stack"><h2>You</h2><SettingRows>
     <SettingRow id="name" label="Name">{d.me.name}</SettingRow><SettingRow id="email" label="Email" help="You sign in with this address.">{d.me.email}</SettingRow>
     <SettingRow id="role" label="Role">{roleNames[d.me.role]}</SettingRow>{d.me.team?<SettingRow id="team" label="Team">{d.me.team}</SettingRow>:null}</SettingRows></section>
   {hr&&<section className="stack"><h2>Workspace</h2><SettingRows>
     <SettingRow id="mail" label="Email delivery" help="Invitations, reminders and results are sent by email.">{d.mailEnabled&&d.schedulerConfigured?'On':'Available once email is set up'}</SettingRow>
     <SettingRow id="backup" label="Company backup" help="People, cycles, reviews and results in one file."><Button asChild variant="outline"><a href="/api/backup" aria-label="Download company backup (JSON)">Download</a></Button></SettingRow></SettingRows></section>}</>}
 {!allowed&&<p className="text-sm text-muted-foreground">Only HR can open this page.</p>}
 </div></PageEnter></AppShell>
 <div role="status" className={toast?'save-toast':'sr-only'}>{toast}</div>
 <NoticesPanel open={noticesOpen} close={()=>setNoticesOpen(false)}>
   <div data-notices-head=""><Radix.Title data-slot="dialog-title">Notifications{unread>0&&<><span data-count-badge="" aria-hidden="true">{unread}</span><span className="sr-only">, {unread} unread</span></>}</Radix.Title><Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={()=>setNoticesOpen(false)}><X aria-hidden="true"/></Button></div>
   <div data-notices-body="">{d.notices.length?<ul data-notices-list="" aria-label="Notifications">{d.notices.map(n=><li key={n.id} data-notice="" data-unread={!n.read||undefined}><Bell size={16} aria-hidden="true" className="mt-0.5 text-muted-foreground"/><div><a href={n.href} data-notice-link="" onClick={async event=>{event.preventDefault();try{if(!n.read)await api('/api/workspace',{command:'notice.read',id:n.id});}finally{location.assign(n.href);}}}>{n.kind==='release'?'Your review results are available':n.kind==='invite'?'You were invited to the workspace':n.kind==='reset'?'A password reset was requested':'A review needs your attention'}{!n.read&&<span className="sr-only">, unread</span>}</a></div></li>)}</ul>:<Empty>You’re all caught up.</Empty>}</div>
 </NoticesPanel>
 {shown&&<RecordDrawer key={view+record} open close={closeRecord} title={shown.title} wide footer={shown.footer}><div className="record">{shown.body}</div></RecordDrawer>}
 {dialog&&<Panel key={dialog.key} open close={closeWindow} title={dialog.title} description={dialog.description} drawer={dialog.drawer} wide={dialog.wide} keep={dialog.keep}>{dialog.body}</Panel>}
 </>;
}
/** What an audited change touched, in words: "Role: Employee → Manager". */
function Change({ before, after }: { before?: unknown; after?: unknown }) {
  const plain = (value: unknown): string => value === null || value === undefined || value === '' ? 'none' : typeof value === 'boolean' ? (value ? 'yes' : 'no') : typeof value === 'object' ? 'changed' : roleNames[String(value)] ?? String(value);
  const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
  if (!isRecord(before) && !isRecord(after)) return <span className="change">{plain(before)} → {plain(after)}</span>;
  const from = isRecord(before) ? before : {}, to = isRecord(after) ? after : {};
  const keys = [...new Set([...Object.keys(from), ...Object.keys(to)])].filter(key => JSON.stringify(from[key]) !== JSON.stringify(to[key]));
  return <span className="change">{keys.slice(0, 3).map(key => <span key={key}>{sentence(key.replace(/Id$/, '').replace(/([A-Z])/g, ' $1').toLowerCase())}: {key.endsWith('Id') ? 'changed' : `${plain(from[key])} → ${plain(to[key])}`}</span>)}{keys.length > 3 && <span>and {keys.length - 3} more</span>}</span>;
}
/** Why a message has the status it has. */
function mailDetail(n: { status: string; diagnostic?: string }, mailEnabled: boolean) {
  if (n.status === 'stale') return 'No longer needed';
  if (!mailEnabled && (n.status === 'pending' || n.status === 'disabled')) return 'Email is not set up yet';
  if (n.status === 'sent') return 'Accepted by the email service';
  if (n.diagnostic === 'DELIVERY_REJECTED') return 'Refused by the email service';
  return n.diagnostic ? sentence(n.diagnostic.toLowerCase()) : 'Waiting to be sent';
}
