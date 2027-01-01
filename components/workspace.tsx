'use client';
import AppMarkImage from "next/image";
import { StatCards } from '../app/house/stat-cards';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu';
import { ChevronDown } from 'lucide-react';
import { PageEnter } from "../app/house/motion";
import { AppShell } from "@/app/house/app-shell";

import { useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react';
import { LayoutDashboard, ClipboardCheck, CalendarDays, Users, ChartNoAxesCombined, Target, History, Bell, Search, Plus, ArrowUpRight, ChevronRight, LogOut, Check, LoaderCircle, MoreHorizontal, ShieldCheck, Download, CircleHelp, Layers3, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { ModalHead, DrawerBody } from "./modal-parts";
import { InitialsAvatar } from "../app/house/initials-avatar";
import { Dialog,DialogContent } from '@/components/ui/dialog';
import { Alert,AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Table,TableHeader,TableHead,TableBody,TableRow,TableCell } from '@/components/ui/table';
import { AdviceList, type Advice } from '@/components/advice-list';
import { CycleCloseout } from '@/components/cycle-closeout';
import type { workspace } from '@/server/policy';
import type { Assignment, Cycle, Person, Template, Summary, DevelopmentAction, Packet, ReviewType } from '@/server/model';
import type { ReportRow } from '@/server/reports';
import { ActionEditor, CycleEditor, CycleSettings, ImportPeople, ReviewEditor, TemplateEditor, StatusReason } from '@/components/review-forms';
type Data=ReturnType<typeof workspace>; type Goal=Data['goals'][number]; type Values=Record<string,string>;
interface Field {name:string;label:string;type?:string;options?:{value:string;label:string}[];value?:string;required?:boolean;hint?:string;maxLength?:number}
const names:Record<string,string>={dashboard:'Overview',reviews:'My reviews',cycles:'Cycles',people:'People',reports:'Reports',actions:'Development actions',advice:'Advice',history:'History',outbox:'Email outbox'};
const navigation=[{id:'dashboard',icon:LayoutDashboard},{id:'reviews',icon:ClipboardCheck},{id:'cycles',icon:CalendarDays},{id:'people',icon:Users},{id:'reports',icon:ChartNoAxesCombined},{id:'actions',icon:Target},{id:'advice',icon:MessageSquare},{id:'history',icon:History},{id:'outbox',icon:Bell}];
const format=(v:string)=>new Date(v).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const options=(items:{id:string;name:string}[])=>items.map(p=>({value:p.id,label:p.name}));
const typeOptions=['self','manager','upward','peer'].map(t=>({value:t,label:t==='manager'?'Manager → report':t==='upward'?'Upward → manager':t[0].toUpperCase()+t.slice(1)}));
const tones:Record<string,string>={submitted:'success',released:'success',sent:'success',complete:'success',done:'success',approved:'success',active:'success',open:'info',in_progress:'info',claimed:'info',pending:'warning',stale:'warning',failed:'danger',rejected:'danger',draft:'neutral',planned:'neutral',closed:'muted',archived:'muted',disabled:'muted',inactive:'muted'};
const status=(value:string)=><Badge variant="outline" className={`status-badge tone-${tones[value]||'neutral'}`}>{value[0].toUpperCase()+value.slice(1).replaceAll('_',' ')}</Badge>;
async function api(path:string,data?:unknown) {const r=await fetch(path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json','x-lattice-request':'1'}:undefined,body:data?JSON.stringify(data):undefined,cache:'no-store'});const result=await r.json();if(!r.ok){if(r.status===401){const here=location.pathname+location.search;window.location.assign(here&&here!=='/'?'/login?next='+encodeURIComponent(here):'/login');return new Promise<never>(()=>{});}throw new Error(result.error||'Request failed');}return result;}
function errorText(e:unknown) {const code=e instanceof Error?e.message:'Request failed';return ({DUPLICATE_EMAIL:'A person with this email already exists.',INVALID_MANAGER:'Choose an active manager in this workspace.',ALREADY_ACTIVATED:'This person already has access. They can use password recovery if needed.',PHASE_NOT_STARTED:'This phase has not started. Check the cycle dates.',REASON_REQUIRED:'Give a reason for this change (at least 3 characters); it is recorded in the audit log.',TEMPLATE_MISSING:'Select a template version for every review type (self, manager, upward and peer) that applies to each participant\'s role.',PHASE_DEADLINE_PASSED:'This phase has ended. HR can extend its deadline while the cycle is open.',RELEASE_NOT_DUE:'Results cannot be released before the release date.',DEADLINE_ORDER:'Use ordered dates: start, nomination deadline, review deadline, release date.',INVALID_MIN_GROUP:'Choose a minimum group size from 3 to 100.',CALIBRATED_SUMMARY_LOCKED:'This summary is calibrated and locked. HR can record a further calibration.',RETRY_NOT_SAFE:'This message cannot be retried safely. Check its delivery details.',INVALID_OWNER:'Choose an owner permitted for this employee.',INVALID_DATE:'Enter a valid date.',GOAL_FIELDS_REQUIRED:'Enter a goal title and a success measure.',ACTION_TITLE_REQUIRED:'Enter an action title.',ADVICE_RECIPIENT_UNAVAILABLE:'Enter the workspace email of an active colleague.',ADVICE_TEXT_REQUIRED:'Enter your question or reply.',ADVICE_CLOSED:'This request is already closed. Close this dialog to see its current status.',ADVICE_REQUEST_CONFLICT:'This request was already saved. Close this dialog and refresh Advice to check it.',GOAL_EXISTS:'A goal already exists for this packet version. Find it in Development Actions.',REVISION_CONFLICT:'Someone updated this record. Your unsaved input remains in this dialog. Copy it before closing, then refresh and compare the latest version.',PACKET_VERSION_CONFLICT:'A new result version was already released. Refresh before releasing again.',REVIEWS_INCOMPLETE:'Submit every assigned review for this person before releasing their results.',REQUIRED_ANSWER:'Please answer each required question.',LAST_HR_PROTECTED:'At least one active HR administrator is required.',CSV_VALIDATION_FAILED:'The import changed or contains errors. Preview it again before applying.',CYCLE_LOCKED:'This cycle is closed or archived. HR must reopen it before changes can be made.',PEOPLE_VALIDATION_FAILED:'Check the manager, reporting relationships and last HR administrator.'} as Record<string,string>)[code]||code.replaceAll('_',' ').toLowerCase();}
function Empty({children}: {children:ReactNode}) {return <div className="empty-state"><Layers3 size={26}/><p>{children}</p></div>;}
function Form({fields,submit,onSubmit,children}:{fields:Field[];submit:string;onSubmit:(v:Values)=>Promise<void>;children?:ReactNode}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function save(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError('');try{await onSubmit(Object.fromEntries(new FormData(e.currentTarget).entries()) as Values);}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 return <form method="post" onSubmit={save} className="form-stack">{fields.map(f=><div key={f.name} className="form-field"><Label htmlFor={f.name}>{f.label}</Label>{f.options?<select className="native-select" id={f.name} name={f.name} defaultValue={f.value} required={f.required!==false}>{f.options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:f.type==='textarea'?<Textarea id={f.name} name={f.name} defaultValue={f.value} required={f.required!==false} maxLength={f.maxLength??10000} rows={4}/>:<Input id={f.name} name={f.name} type={f.type||'text'} defaultValue={f.value} required={f.required!==false} maxLength={f.maxLength??(f.type==='password'?256:500)}/>} {f.hint&&<p className="text-muted-foreground text-xs">{f.hint}</p>}</div>)}{children}{error&&<Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}<Button type="submit" disabled={busy}>{busy?<LoaderCircle className="animate-spin"/>:<Check/>}{busy?'Saving…':submit}</Button></form>;
}
function Pager({length,page,setPage}:{length:number;page:number;setPage:(n:number)=>void}) {return <div className="pager"><span>{length===0?'0 results':`${page*10+1}–${Math.min((page+1)*10,length)} of ${length}`}</span><div><Button variant="outline" size="sm" disabled={page===0} onClick={()=>setPage(page-1)}>Previous</Button><Button variant="outline" size="sm" disabled={(page+1)*10>=length} onClick={()=>setPage(page+1)}>Next</Button></div></div>;}
export default function Workspace(){
 const deepLinked=useRef(false);
 const overviewHeading=useRef<HTMLHeadingElement>(null);
 const [closingDialog,setClosingDialog]=useState(false);
 const dialogOpener=useRef<HTMLElement | null>(null);
 const [data,setData]=useState<Data>(),[error,setError]=useState(''),[busy,setBusy]=useState(false),[view,setView]=useState('dashboard'),[search,setSearch]=useState(''),[page,setPage]=useState(0),[dialog,setDialog]=useState<{title:string;description?:string;body:ReactNode}|null>(null),[toast,setToast]=useState(''),[selectedCycle,setSelectedCycle]=useState(''),[reportResult,setReportResult]=useState<{query:string;rows:ReportRow[]} | null>(null),[reportTeam,setReportTeam]=useState(''),[reportType,setReportType]=useState(''),[linkedPacket,setLinkedPacket]=useState(''),[linkedAdvice,setLinkedAdvice]=useState('');
 async function refresh(){setBusy(true);setError('');try{setData(await api('/api/workspace'));}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 useEffect(()=>{const syncView=()=>{const query=new URLSearchParams(location.search);const target=query.get('view')||'dashboard';setView(names[target]?target:'dashboard');setLinkedPacket(query.get('packet')||'');setLinkedAdvice(query.get('request')||'');setSearch('');setPage(0);setSelectedCycle('');};syncView();window.addEventListener('popstate',syncView);void refresh();return()=>window.removeEventListener('popstate',syncView);},[]);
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
 function navigate(next:string){setView(next);setLinkedPacket('');setLinkedAdvice('');setSearch('');setPage(0);setSelectedCycle('');history.pushState({},'',`/?view=${next}`);}
 async function run(command:string,input:Record<string,unknown>={},close=true){await api('/api/workspace',{command,...input});await refresh();if(close)setDialog(null);setToast('Changes saved');}
 async function action(command:string,input:Record<string,unknown>={}){try{await run(command,input);}catch(e){setError(errorText(e));}}
 function modal(title:string,body:ReactNode,description?:string){
   const active=document.activeElement;
   if(active instanceof HTMLElement&&active!==document.body&&!active.closest('[role="dialog"]')){
     dialogOpener.current=active;
   }
   setClosingDialog(false);
   setDialog({title,body,description});
 }
 function restoreDialogFocus(event:Event){
   if(closingDialog){setDialog(null);setClosingDialog(false);}
   event.preventDefault();
   const opener=dialogOpener.current;
   dialogOpener.current=null;
   const target=opener?.isConnected&&!opener.matches(':disabled')
     ?opener:document.querySelector<HTMLElement>('.page-heading h1');
   target?.focus();
 }
 if(!data)return <main className="workspace-loading"><div className="brand"><AppMarkImage unoptimized data-brand-mark="" src="/product-mark.svg?v=1703ea174cae" width={28} height={28} alt="" /> Neander Performance Reviews</div>{error?<Alert><AlertDescription>{error}<Button variant="outline" onClick={refresh}>Retry connection</Button></AlertDescription></Alert>:<><Skeleton className="h-12 w-72"/><Skeleton className="h-64 w-full"/><p>Opening your workspace…</p></>}</main>;
 const d=data,hr=d.me.role==='hr_admin',manager=d.me.role==='manager',name=(id:string)=>d.people.find(p=>p.id===id)?.name||d.relatedPeople.find(p=>p.id===id)?.name||d.nominationChoices.flatMap(c=>c.people).find(p=>p.id===id)?.name||'Former colleague';
 const myReviews=d.assignments.filter(a=>'authorId'in a&&a.authorId===d.me.id) as Assignment[];
 const pending=myReviews.filter(a=>a.status==='draft'&&d.cycles.find(c=>c.id===a.cycleId)?.status==='open');
 const pendingAdvice=d.advice.filter(request=>request.incoming&&request.status==='pending').length;
 const visibleCycles=d.cycles.filter(c=>!selectedCycle||c.id===selectedCycle);
 const cycleName=(id:string)=>d.cycles.find(c=>c.id===id)?.name||'Review cycle';
 function filtered<T>(items:T[],label:(x:T)=>string) {return items.filter(x=>label(x).toLowerCase().includes(search.toLowerCase()));}
 const listSlice=<T,>(items:T[])=>items.slice(page*10,page*10+10);
 function reviewEditor(a:Assignment){const c=d.cycles.find(c=>c.id===a.cycleId)!;modal(`${a.type==='self'?'Your self reflection':`${a.type} review · ${name(a.subjectId)}`}`,<ReviewEditor assignment={a} locked={a.status==='submitted'||c.status!=='open'||Date.now()<Date.parse(c.start)||Date.now()>Date.parse(c.reviewDue)} save={async(answers,submit)=>{await run(submit?'review.submit':'review.save',{id:a.id,revision:a.revision,answers});}}/>,`${c.name} · Due ${format(c.reviewDue)} · ${a.status==='submitted'?'Submitted · read only.':'Your draft is visible only to you.'}`);}
 if(!deepLinked.current){const linked=new URLSearchParams(location.search).get('review');if(linked){deepLinked.current=true;const a=myReviews.find(x=>x.id===linked);if(a)setTimeout(()=>reviewEditor(a),0);}}
 function summaryEditor(c:Cycle,subjectId:string,x?:Summary){modal(`Summary · ${name(subjectId)}`,<><Form fields={[{name:'text',label:'Manager summary',type:'textarea',value:x?.text},{name:'rating',label:'Original final rating',options:[1,2,3,4,5].map(n=>({value:String(n),label:`${n} / 5`})),value:String(x?.originalRating||3)}]} submit="Save summary" onSubmit={v=>run('summary',{cycleId:c.id,subjectId,text:v.text,rating:Number(v.rating),revision:x?.revision||0})}/><div className="mt-6"><h3>Submitted feedback</h3>{d.feedback.find(f=>f.cycleId===c.id&&f.subjectId===subjectId)?.feedback.map((f,i)=><div key={i} className="feedback-block"><Badge variant="outline">{f.type} · {f.authorName||'Anonymous colleague'}</Badge>{f.answers.map((a,j)=><p key={j}><strong>{a.question}</strong><br/>{a.value}</p>)}</div>)}</div></>,'Summaries are visible to authorized managers and HR. Employees receive the released packet.');}
 function actionEditor(a?:DevelopmentAction,goal?:Goal) {
   modal(a?'Update development action':'New development action',<ActionEditor data={d} action={a} goal={goal} save={v=>run('action',v)}/>);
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
   }}/>,`${cycleName(packet.cycleId)} · Version ${packet.version}. Define one outcome and its first action.`);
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
     <Form fields={[]} submit={mode==='cancel'?'Confirm cancellation':'Confirm decline'}
       onSubmit={()=>updateAdvice(`advice.${mode}`,{id:request.id})}/>,
     'Both participants will see the request is closed.');
 }
 function actionCard(a:DevelopmentAction,canEdit=true) {
   return <Card key={a.id}><CardContent className="action-card">
     <span className="task-icon"><Target size={20}/></span>
     <div className="break-words"><h3>{a.title}</h3><p>{a.notes}</p><small>{name(a.subjectId)} · Owned by {name(a.ownerId)} · Due {format(a.due)}</small></div>
     {status(a.progress)}
     {canEdit&&<Button variant="outline" aria-label={`Update development action for ${name(a.subjectId)}: ${a.title}`} onClick={()=>actionEditor(a)}>Update</Button>}
   </CardContent></Card>;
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
   'Choose a role and reporting line. Send their invitation from People after saving.');
 }
 async function invitePerson(person:Data['people'][number]){
   try{
     await api('/api/auth/invite',{personId:person.id});
     modal('Invitation queued',<div className="space-y-4">
       <p>{d.mailEnabled&&d.schedulerConfigured?`Neander Performance Reviews queued an invitation to ${person.email}. Open the outbox for its delivery status.`:'Neander Performance Reviews saved the invitation. Check the email and scheduling bindings in the outbox before expecting delivery.'}</p>
       <Button variant="outline" onClick={()=>{setDialog(null);navigate('outbox');}}>Open email outbox</Button>
     </div>,'Only the addressed recipient should use the one-time link.');
   }catch(cause){setError(errorText(cause));}
 }
 function personEditor(p:Data['people'][number]) {modal(`Edit ${p.name}`,<Form fields={[{name:'name',label:'Full name',value:p.name},{name:'team',label:'Team',value:p.team,required:false},{name:'title',label:'Job title',value:p.title,required:false},{name:'managerId',label:'Manager',options:[{value:'',label:'No manager'},...options(d.people.filter(x=>x.id!==p.id&&x.active&&x.role!=='employee'))],value:p.managerId||'',required:false},{name:'role',label:'Role',options:[{value:'hr_admin',label:'HR administrator'},{value:'manager',label:'Manager'},{value:'employee',label:'Employee'}],value:p.role},{name:'active',label:'Access',options:[{value:'true',label:'Active'},{value:'false',label:'Inactive — revoke access'}],value:String(p.active)}]} submit="Save person" onSubmit={v=>run('person.update',{id:p.id,revision:p.revision||0,...v,active:v.active==='true'})}/>,'Changes to access revoke existing sessions. Reviews and history are preserved.');}
 function importPeople(){modal('Import people',<ImportPeople preview={csv=>api('/api/workspace',{command:'people.preview',csv})} apply={(csv,directoryVersion)=>run('people.apply',{csv,directoryVersion})}/>,'Preview and validate the complete file before applying. Existing people are matched by normalized email.');}
 function templateEditor(t?:Template){modal(t?'Create a new template version':'Create a template',<TemplateEditor template={t} save={v=>run('template',v)}/>,'Existing cycle snapshots keep their original questions.');}
 function newCycle(){modal('Create a review cycle',<CycleEditor data={d} save={v=>run('cycle',v)}/>,'Choose the roster, ordered deadlines and a template for each review type.');}
 function cycleCloseout(c:Cycle){
   modal(`Cycle closeout · ${c.name}`,<CycleCloseout
     load={()=>api('/api/workspace',{command:'cycle.closeout',cycleId:c.id})}
     release={(selection,confirmPeerOmission)=>run('release.batch',{cycleId:c.id,selection,confirmPeerOmission},false)}
   />,'Select participants who are ready for their first release. Individual releases and cycle closure are separate.');
 }
 function cycleSettings(c:Cycle){modal('Cycle settings',<CycleSettings cycle={c} save={v=>run('cycle.update',{id:c.id,revision:c.revision,...v})}/>,'These rules apply to future releases. Released packets stay unchanged.');}
 function confirmRelease(c:Cycle, subject:{id:string;name:string}, summary:Summary, expectedVersion:number) {
   const omit=d.peerReleaseOmissions.some(row=>row.cycleId===c.id&&row.subjectId===subject.id);
   modal('Release results',<div className="space-y-4">
     <p>Release version {expectedVersion+1} to {subject.name}. Existing versions remain in history.</p>
     <Form fields={[]} submit="Release packet" onSubmit={v=>run('release',{cycleId:c.id,cycleRevision:c.revision,subjectId:subject.id,
       revision:summary.revision,expectedVersion,confirmPeerOmission:v.confirmPeerOmission==='on'})}>
       {omit&&<div className="space-y-2 text-sm">
         <p>Reviewer names are hidden. To include feedback from nominated peers, enable reviewer names in Cycle settings.</p>
         <label className="flex items-center gap-2"><input type="checkbox" name="confirmPeerOmission" required/> Omit nominated peer feedback from this release</label>
       </div>}
     </Form>
   </div>);
 }
 const openCycles=d.cycles.filter(c=>c.status==='open').length,plural=(n:number,w:string)=>`${n} ${w}${n===1?'':'s'}`;
 const titles:Record<string,string>={dashboard:'Overview',reviews:'Reviews',cycles:'Review cycles',people:'People',reports:'Reports',actions:'Development actions',advice:'Private advice',history:'History',outbox:'Email outbox'};
 const context:Record<string,string>={dashboard:`${d.me.name} · ${plural(pending.length,'review')} to complete · ${plural(openCycles,'open cycle')}`,reviews:`${plural(pending.length,'review')} to complete · drafts are visible only to you`,cycles:`${plural(openCycles,'open cycle')} · ${plural(d.cycles.length,'cycle')} total`,people:`${d.people.filter(p=>p.active).length} active · ${d.people.filter(p=>!p.active).length} inactive`,reports:'Completion and rating averages by cycle, team and review type. Small groups are suppressed.',actions:`${plural(d.actions.filter(a=>a.progress!=='complete').length,'open action')}`,advice:'Ask a colleague for advice between reviews. Requests and replies are private to the two participants.',history:'Released results, acknowledgments and submitted reviews.',outbox:!d.mailEnabled?'Email provider not configured: messages are not delivered.':!d.schedulerConfigured?'Scheduled dispatch is unavailable. Queued mail is awaiting delivery.':'Delivery status for transactional email.'};
 const links = navigation.filter(n => (n.id !== 'reports'||hr||manager)&&(n.id !== 'outbox'||hr)).map(n=>({
   href:'/?view='+n.id, label:names[n.id], icon:n.icon,
   countLabel:n.id==='advice' && pendingAdvice ? plural(pendingAdvice,'request')+' awaiting your reply' : undefined,
   count:(n.id==='reviews'?pending.length:n.id==='advice'?pendingAdvice:0)||undefined
 }));
 return <><AppShell brand={{name:'Neander Performance Reviews',href:'/?view=dashboard',mark:<AppMarkImage unoptimized data-brand-mark="" src="/product-mark.svg?v=1703ea174cae" width={28} height={28} alt="" />}}
   workspace={{name:'Review workspace'}} groups={[{caption:'Workspace',items:links}]}
   current={'/?view='+view} crumbs={[{label:'Workspace',href:'/?view=dashboard'},{label:names[view]}]}
   onNavigate={(event,href)=>{event.preventDefault();navigate(href.split('=')[1]);}}
   account={{name:d.me.name,email:d.me.email,role:hr?'HR administrator':manager?'Manager':'Employee',
     signOut:async()=>{try{await api('/api/auth/logout',{});location.assign('/login');}catch{setError('Unable to sign out. Please retry.')}}}}
   headerEnd={<Button variant="ghost" size="icon" aria-label="Notifications" className="notification-button" onClick={()=>modal('Your notifications',<div className="space-y-3">{d.notices.length?d.notices.map(n=><button key={n.id} className="notification-row" onClick={async()=>{await run('notice.read',{id:n.id});location.assign(n.href);}}><span>{n.kind==='release'?'Review results are available':n.kind==='invite'?'Workspace invitation':n.kind==='reset'?'Password recovery':'A review task needs your attention'}</span><Badge variant="outline">{n.read?'Read':'New'}</Badge><ArrowUpRight size={16}/></button>):<Empty>You’re all caught up.</Empty>}</div>,'Notices never contain private review details.')}><Bell size={19}/>{d.notices.some(n=>!n.read)&&<i/>}</Button>}>
   <PageEnter page={view}><div className="review-body"><div data-page-heading="" className="page-heading"><div><h1 ref={overviewHeading} tabIndex={-1}>{titles[view]}</h1><p>{context[view]}</p></div><div data-heading-actions="" className="heading-actions">{view!=='dashboard'&&<div data-list-search="" className="search-field"><Search size={16}/><Input aria-label={`Search ${names[view]}`} placeholder={`Search ${names[view].toLowerCase()}…`} value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></div>}{hr&&view==='cycles'&&<Button onClick={newCycle}><Plus/>Create cycle</Button>}{hr&&view==='people'&&<><Button onClick={addPerson}><Plus/>Add person</Button><Button variant="outline" onClick={importPeople}>Import people</Button></>}{view==='actions'&&<Button onClick={()=>actionEditor()}><Plus/>New action</Button>}{view==='advice'&&<Button onClick={composeAdvice}><Plus/>New request</Button>}<Button variant="outline" disabled={busy} onClick={refresh} aria-label="Check for updates">{busy?<LoaderCircle className="animate-spin" size={16}/>:<History size={16}/>}Check for updates</Button></div></div>
 {error&&<Alert variant="destructive" className="mb-5"><AlertDescription>{error}<Button variant="outline" size="sm" onClick={refresh}>Retry</Button></AlertDescription></Alert>}{toast&&<div role="status" className="save-toast"><Check size={15}/>{toast}<button aria-label="Dismiss confirmation" onClick={()=>setToast('')}>×</button></div>}
 {view==='dashboard'&&<>{hr&&d.cycles.length===0&&<Card className="mb-5"><CardHeader><CardTitle>Start your first review cycle</CardTitle>
   <CardDescription>Add the manager and employees who will take part, then set up the review cycle.</CardDescription></CardHeader>
   <CardContent className="flex flex-wrap gap-2"><Button onClick={()=>navigate('people')}>Open people</Button><Button variant="outline" onClick={()=>navigate('cycles')}>Set up a cycle</Button></CardContent>
 </Card>}<div onClick={event=>{
   const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[data-stat]');
   if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
   event.preventDefault();
   navigate(new URL(link.href).searchParams.get('view')!);
 }}>
   <StatCards label="Review overview" items={[
     {label:'Your open reviews', value:pending.length, icon:ClipboardCheck, tone:'work', amount:'Assigned to you and not yet submitted', href:'/?view=reviews'},
     {label:'Active cycles', value:openCycles, icon:CalendarDays, tone:'time', amount:'Cycles currently accepting reviews', href:'/?view=cycles'},
     {label:'Development actions', value:d.actions.filter(a=>a.progress!=='complete').length, icon:Target, tone:'status', amount:'Planned or in progress', href:'/?view=actions'},
   ]}/>
 </div><div className="dashboard-columns"><div className="space-y-6"><Card><CardHeader className="section-heading"><div><CardTitle>Your next steps</CardTitle><CardDescription>Open reviews assigned to you, by due date.</CardDescription></div><Badge variant="outline">{pending.length} to do</Badge></CardHeader><CardContent className="next-steps">{pending.length?pending.slice(0,4).map(a=><button key={a.id} className="task-row" onClick={()=>reviewEditor(a)}><span className="task-icon"><ClipboardCheck size={19}/></span><span><strong>{a.type==='self'?'Write your self reflection':`Share feedback for ${name(a.subjectId)}`}</strong><small>{cycleName(a.cycleId)} · {a.type} review</small></span><Badge variant="secondary">Due {format(d.cycles.find(c=>c.id===a.cycleId)!.reviewDue)}</Badge><ChevronRight size={17}/></button>):<Empty>No reviews to complete.</Empty>}<div className="card-footer-link"><button onClick={()=>navigate('reviews')}>See all your reviews <ChevronRight size={15}/></button></div></CardContent></Card><Card><CardHeader className="section-heading"><div><CardTitle>Review cycle pulse</CardTitle><CardDescription>See how feedback is taking shape.</CardDescription></div><Button variant="ghost" size="sm" onClick={()=>navigate('cycles')}>View cycles <ArrowUpRight/></Button></CardHeader><CardContent>{d.cycles.filter(c=>c.status==='open').map(c=>{const all=d.assignments.filter(a=>a.cycleId===c.id),complete=all.filter(a=>a.status==='submitted').length;return <div key={c.id} className="cycle-pulse"><div><strong>{c.name}</strong>{status(c.status)}</div><p>Reviews due {format(c.reviewDue)}</p><div className="progress-track"><div style={{width:`${all.length?complete/all.length*100:0}%`}}/></div><div className="progress-caption"><span>{complete} of {all.length} permitted reviews submitted</span><strong>{all.length?Math.round(complete/all.length*100):0}%</strong></div></div>;})}{!d.cycles.some(c=>c.status==='open')&&<Empty>No active cycles yet.</Empty>}</CardContent></Card></div><div className="space-y-6"><Card className="growth-card"><CardContent><span className="growth-icon"><Target size={26}/></span><span className="eyebrow">Feedback guide</span><h2>Writing useful feedback</h2><p>Describe specific observations, their impact and a next step.</p><Button variant="outline" onClick={()=>modal('A guide to thoughtful feedback',<div className="space-y-4"><p><strong>Start with an observation.</strong> Describe a specific moment and the impact it had.</p><p><strong>Balance strengths and opportunities.</strong> Explain what to continue and what could change.</p><p><strong>Make the next step clear.</strong> Agree on one practical development action and a date to revisit it.</p></div>)}>A few helpful pointers <ArrowUpRight/></Button></CardContent></Card><Card><CardHeader><CardTitle>Coming up</CardTitle></CardHeader><CardContent className="space-y-5">{d.cycles.filter(c=>c.status==='open').slice(0,3).map(c=><div key={c.id} className="date-row"><span className="date-tile"><small>{new Date(c.reviewDue).toLocaleDateString('en-US',{month:'short'})}</small><strong>{new Date(c.reviewDue).getDate()}</strong></span><div><strong>Reviews close</strong><p>{c.name}</p></div></div>)}{!d.cycles.some(c=>c.status==='open')&&<p className="text-muted-foreground">No upcoming deadlines.</p>}</CardContent></Card></div></div></>}
 {['reviews','cycles','history','reports'].includes(view)&&<div className="filterbar"><select aria-label="Filter by cycle" className="native-select filter-select" value={selectedCycle} onChange={e=>{setSelectedCycle(e.target.value);setPage(0);}}><option value="">All cycles</option>{d.cycles.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>{view==='reports'&&<><select className="native-select filter-select" aria-label="Filter report team" value={reportTeam} onChange={e=>{setReportTeam(e.target.value);setPage(0);}}><option value="">All teams</option>{[...new Set(d.cycles.flatMap(c=>c.roster.map(r=>r.team)))].map(team=><option key={team}>{team}</option>)}</select><select className="native-select filter-select" aria-label="Filter report type" value={reportType} onChange={e=>{setReportType(e.target.value);setPage(0);}}><option value="">All review types</option>{typeOptions.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</select></>}</div>}
 {view==='reviews'&&<Card><CardContent className="p-0">{(()=>{const rows=filtered(myReviews.filter(a=>!selectedCycle||a.cycleId===selectedCycle),a=>`${name(a.subjectId)} ${a.type} ${cycleName(a.cycleId)}`).sort((a,b)=>a.id.localeCompare(b.id));return <>{listSlice(rows).map(a=><button key={a.id} className="task-row" onClick={()=>reviewEditor(a)}><span className="task-icon"><ClipboardCheck size={20}/></span><span><strong>{a.type==='self'?'Your self reflection':name(a.subjectId)}</strong><small>{cycleName(a.cycleId)} · {a.type}</small></span>{status(a.status)}<ChevronRight size={18}/></button>)}{!rows.length&&<Empty>No matching reviews. Try another cycle or search.</Empty>}<Pager length={rows.length} page={page} setPage={setPage}/></>;})()}</CardContent></Card>}
 {view==='people'&&<Card className="py-0">
  <CardContent className="p-0">
   {(()=>{const rows=filtered(d.people,p=>`${p.name} ${p.email} ${p.team} ${p.title}`).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));return <>
    <Table className="people-table" role="table"><TableHeader role="rowgroup"><TableRow role="row"><TableHead role="columnheader" scope="col">Person</TableHead><TableHead role="columnheader" scope="col">Team & title</TableHead><TableHead role="columnheader" scope="col">Manager</TableHead><TableHead role="columnheader" scope="col">Role</TableHead><TableHead role="columnheader" scope="col">Status</TableHead>{hr&&<TableHead role="columnheader" scope="col"><span className="sr-only">Actions</span></TableHead>}</TableRow></TableHeader>
     <TableBody role="rowgroup">{listSlice(rows).map(p=><TableRow role="row" key={p.id}><TableCell role="cell"><div className="person-cell"><InitialsAvatar id={p.id} name={p.name || p.email} size="small" /><div><strong>{p.name}</strong><small>{p.email}</small></div></div></TableCell>
       <TableCell role="cell"><span className="mobile-cell-label" aria-hidden="true">Team & title</span><span>{p.team}<small className="block text-xs text-muted-foreground">{p.title}</small></span></TableCell>
       <TableCell role="cell"><span className="mobile-cell-label" aria-hidden="true">Manager</span><span>{p.managerId?name(p.managerId):'—'}</span></TableCell>
       <TableCell role="cell"><span className="mobile-cell-label" aria-hidden="true">Role</span><span>{p.role?.replace('_',' ')||'—'}</span></TableCell>
       <TableCell role="cell"><span className="mobile-cell-label" aria-hidden="true">Status</span><span>{status(p.active?'active':'inactive')}</span></TableCell>
       {hr&&<TableCell role="cell"><div className="flex gap-2"><Button size="sm" variant="outline" aria-label={`Edit ${p.name}`} onClick={()=>personEditor(p)}>Edit</Button><Button size="sm" variant="ghost" aria-label={`Invite ${p.name}`} disabled={!p.canInvite} onClick={()=>invitePerson(p)}>Invite</Button></div></TableCell>}</TableRow>)}</TableBody>
    </Table>{!rows.length&&<Empty>No matching people.</Empty>}<Pager length={rows.length} page={page} setPage={setPage}/>
   </>;})()}
  </CardContent>
 </Card>}
 {view==='cycles'&&<div className="space-y-6">{filtered(visibleCycles,c=>c.name).map(c=><Card key={c.id}><CardHeader className="section-heading"><div><CardTitle>{c.name}</CardTitle><CardDescription>{format(c.start)} – {format(c.reviewDue)} · {c.roster.length} permitted participants</CardDescription></div><div className="flex gap-2">{status(c.status)}{hr&&c.status==='open'&&<Button variant="outline" size="sm" aria-label={`Settings — ${c.name}`} onClick={()=>cycleSettings(c)}>Settings</Button>}</div></CardHeader><CardContent><div className="cycle-dates"><span>Nominations <strong>{format(c.nominationDue)}</strong></span><span>Reviews <strong>{format(c.reviewDue)}</strong></span><span>Planned release <strong>{format(c.releaseDate)}</strong></span></div><div className="flex flex-wrap gap-2 my-5">{hr&&<Button variant="outline" size="sm" aria-label={`Cycle closeout — ${c.name}`} onClick={()=>cycleCloseout(c)}>Cycle closeout</Button>}{c.roster.some(r=>r.id===d.me.id)&&d.nominationChoices.some(x=>x.cycleId===c.id)&&c.status==='open'&&<Button variant="outline" size="sm" aria-label={`Nominate a peer — ${c.name}`} onClick={()=>modal('Nominate a peer',<Form fields={[{name:'authorId',label:'Who can share a useful perspective?',options:options(d.nominationChoices.find(choices=>choices.cycleId===c.id)?.people||[])}]} submit="Send nomination for approval" onSubmit={v=>run('nominate',{cycleId:c.id,...v})}/>)}>Nominate a peer</Button>}{hr&&c.status==='open'&&<><Button variant="outline" size="sm" aria-label={`Generate missing assignments — ${c.name}`} onClick={()=>action('generate',{id:c.id})}>Generate missing assignments</Button><Button variant="outline" size="sm" aria-label={`Queue reminders — ${c.name}`} onClick={()=>action('reminders')}>Queue reminders</Button><Button variant="outline" size="sm" aria-label={`Close cycle — ${c.name}`} onClick={()=>modal(`Close ${c.name}?`,<StatusReason intro="Closing locks every review, nomination, summary, release and acknowledgment in this cycle. HR can reopen it later; both steps are recorded in the audit log." confirmLabel="Close cycle" ariaLabel={`Confirm close — ${c.name}`} destructive cancel={()=>setDialog(null)} confirm={reason=>action('cycle.status',{id:c.id,revision:c.revision,status:'closed',reason})}/>,'Reviewers will not be able to save or submit until the cycle is reopened.')}>Close cycle</Button></>}{hr&&c.status==='closed'&&<><Button variant="outline" size="sm" aria-label={`Reopen cycle — ${c.name}`} onClick={()=>modal(`Reopen ${c.name}?`,<StatusReason intro="Reopening lets reviewers save and submit again within the cycle dates." confirmLabel="Reopen cycle" ariaLabel={`Confirm reopen — ${c.name}`} cancel={()=>setDialog(null)} confirm={reason=>action('cycle.status',{id:c.id,revision:c.revision,status:'open',reason})}/>)}>Reopen cycle</Button><Button variant="outline" size="sm" aria-label={`Archive cycle — ${c.name}`} onClick={()=>modal(`Archive ${c.name}?`,<StatusReason intro="Archiving hides the cycle from active work. It can be restored later." confirmLabel="Archive cycle" ariaLabel={`Confirm archive — ${c.name}`} cancel={()=>setDialog(null)} confirm={reason=>action('cycle.status',{id:c.id,revision:c.revision,status:'archived',reason})}/>)}>Archive cycle</Button></>}{hr&&c.status==='archived'&&<Button variant="outline" size="sm" aria-label={`Restore cycle — ${c.name}`} onClick={()=>modal(`Restore ${c.name}?`,<StatusReason intro="Restoring returns the cycle to its status before it was archived." confirmLabel="Restore cycle" ariaLabel={`Confirm restore — ${c.name}`} cancel={()=>setDialog(null)} confirm={reason=>action('cycle.status',{id:c.id,revision:c.revision,status:c.previousStatus||'closed',reason})}/>)}>Restore cycle</Button>}</div>{d.nominations.some(n=>n.cycleId===c.id)&&<section className="cycle-nominations"><h3>Peer nominations</h3>{d.nominations.filter(n=>n.cycleId===c.id).map(n=><div className="nomination-row" key={n.id}><span>{name(n.subjectId)} nominated {name(n.authorId)}</span>{status(n.status)}{n.status==='pending'&&c.status==='open'&&Date.now()<=Date.parse(c.nominationDue)&&(hr||(manager&&c.roster.some(r=>r.id===n.subjectId&&r.managerId===d.me.id)&&d.people.find(p=>p.id===n.subjectId)?.managerId===d.me.id))&&<><Button size="sm" variant="outline" aria-label={`Approve nomination for ${name(n.subjectId)} — ${c.name}`} onClick={()=>action('nomination.decide',{id:n.id,approve:true})}>Approve</Button><Button size="sm" variant="ghost" aria-label={`Reject nomination for ${name(n.subjectId)} — ${c.name}`} onClick={()=>action('nomination.decide',{id:n.id,approve:false})}>Reject</Button></>}</div>)}</section>}{(hr||manager)&&<div className="cycle-progress"><Table className="progress-table" aria-label={`${c.name} participant progress`} role="table"><TableHeader><TableRow><TableHead>Participant</TableHead><TableHead>Progress</TableHead><TableHead>Summary & results</TableHead></TableRow></TableHeader><TableBody>{c.roster.filter(r=>hr||(r.managerId===d.me.id&&d.people.find(p=>p.id===r.id)?.managerId===d.me.id)).map(r=>{const assignments=d.assignments.filter(a=>a.cycleId===c.id&&a.subjectId===r.id),x=d.summaries.find(x=>x.cycleId===c.id&&x.subjectId===r.id),packets=d.packets.filter(x=>x.cycleId===c.id&&x.subjectId===r.id);const submitted=assignments.filter(a=>a.status==='submitted');
 return <TableRow role="row" key={r.id}><TableCell role="cell">{r.name}</TableCell>
 <TableCell><div className="submission-count">{submitted.length}/{assignments.length} submitted
 {hr&&c.status==='open'&&submitted.length>0&&<DropdownMenu>
   <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" aria-label={`Reopen a review for ${r.name} — ${c.name}`}>Reopen <ChevronDown/></Button></DropdownMenuTrigger>
   <DropdownMenuContent align="start">{submitted.map((a,index)=>{
     const author=d.submittedFeedback.find(item=>item.id===a.id)?.authorName;
     const label=submitted.filter(item=>item.type===a.type).length>1 ? ' · '+(author || 'Review '+(index+1)) : '';
     return <DropdownMenuItem key={a.id} onSelect={()=>modal('Reopen submitted review',<Form fields={[{name:'reason',label:'Reason for reopening',type:'textarea'}]} submit="Reopen review" onSubmit={v=>run('review.reopen',{id:a.id,revision:a.revision,reason:v.reason})}/>)}>Reopen {a.type} review{label}</DropdownMenuItem>})}</DropdownMenuContent>
 </DropdownMenu>}</div></TableCell><TableCell><div className="flex flex-wrap gap-2">{c.status==='open'&&<Button size="sm" variant="outline" aria-label={`${x?'View / edit summary':'Write summary'} — ${r.name}, ${c.name}`} onClick={()=>summaryEditor(c,r.id,x)}>{x?'View / edit summary':'Write summary'}</Button>}{x&&<Badge variant="outline">{x.rating}/5{x.calibrationReason?' · calibrated':''}</Badge>}{hr&&x&&c.status==='open'&&<Button variant="ghost" size="sm" aria-label={`Calibrate — ${r.name}, ${c.name}`} onClick={()=>modal('Calibrate rating',<Form fields={[{name:'rating',label:'Calibrated rating',options:[1,2,3,4,5].map(n=>({value:String(n),label:`${n} / 5`})),value:String(x.rating)},{name:'reason',label:'Calibration reason',type:'textarea'}]} submit="Save calibration" onSubmit={v=>run('calibrate',{id:x.id,revision:x.revision,rating:Number(v.rating),reason:v.reason})}/>)}>Calibrate</Button>}{hr&&x&&c.status==='open'&&Date.now()>=Date.parse(c.releaseDate)&&<Button size="sm" aria-label={`Release v${packets.length+1} — ${r.name}, ${c.name}`} onClick={()=>confirmRelease(c,r,x,packets.length)}>Release v{packets.length+1}</Button>}</div></TableCell></TableRow>;})}</TableBody></Table></div>}</CardContent></Card>)}{!visibleCycles.length&&<Empty>No review cycles yet.{hr&&<Button className="mt-3" onClick={newCycle}>Create your first cycle</Button>}</Empty>}{hr&&<Card><CardHeader className="section-heading"><div><CardTitle>Question library</CardTitle><CardDescription>Reusable templates. Every edit creates a new version.</CardDescription></div><Button variant="outline" onClick={()=>templateEditor()}><Plus/>New template</Button></CardHeader><CardContent>{d.templates.map(t=><button className="template-row" key={t.id} onClick={()=>templateEditor(t)}><span><strong>{t.name}</strong><small>{t.type} · {t.role} · {t.questions.length} questions</small></span><Badge variant="outline">v{t.version}</Badge><ChevronRight size={16}/></button>)}</CardContent></Card>}</div>}
 {view==='reports'&&<Card>
  <CardHeader className="section-heading">
   <div><CardTitle>Completion & rating trends</CardTitle><CardDescription>Separate averages and counts by review type. Each cycle’s minimum group size protects small groups.</CardDescription></div>
   <div className="flex flex-wrap gap-2">
    {hr&&<Button asChild variant="outline" size="sm"><a href="/api/backup" aria-label="Download company backup (JSON)"><Download/>Backup</a></Button>}
    {['csv','pdf'].map(format=><Button asChild variant="outline" size="sm" key={format}><a href={'/api/export?'+reportQuery+'&format='+format}><Download/>{format.toUpperCase()}</a></Button>)}
   </div>
  </CardHeader>
  <CardContent className="p-0">
   {reportRows===null?<p role="status" className="px-6 py-3 text-muted-foreground">{error?'Report could not be loaded.':'Loading report…'}</p>:<>
    <Table scrollLabel="Completion and rating trends">
     <TableHeader><TableRow>{['Cycle / team','Type','Assigned','Submitted','Overdue','Average','Rating count'].map((h,i)=><TableHead key={h} className={i >= 2 ? "text-right" : undefined}>{h}</TableHead>)}</TableRow></TableHeader>
     <TableBody>{listSlice(reportRows).map(r=><TableRow key={JSON.stringify([r.cycleId,r.team,r.type])}>
      <TableCell>{r.cycle}<small className="block text-xs text-muted-foreground">{r.team}</small></TableCell><TableCell>{r.type}</TableCell>
      {[r.assigned,r.submitted,r.overdue,r.average,r.ratingCount].map((n,i)=><TableCell key={i} className="text-right tabular-nums">{n??<span className="text-muted-foreground">Suppressed</span>}</TableCell>)}
     </TableRow>)}</TableBody>
    </Table>
    {!reportRows.length&&<Empty>No report data is available for this selection.</Empty>}
    <Pager length={reportRows.length} page={page} setPage={setPage}/>
   </>}
  </CardContent>
 </Card>}
 {view==='actions'&&<div className="space-y-6">
   {filtered(d.goals,g=>`${g.title} ${g.successMeasure} ${name(g.subjectId)} ${d.actions.filter(a=>a.goalId===g.id).map(a=>a.title).join(' ')}`).map(goal=>
     <Card key={goal.id} aria-label={goal.title}>
       <CardHeader className="section-heading">
         <div className="min-w-0 break-words"><h2 className="font-semibold">{goal.title}</h2><CardDescription>{name(goal.subjectId)} · Development goal</CardDescription></div>
         {goal.canEdit&&<Button variant="outline" onClick={()=>goalEditor({goal})}>Edit goal</Button>}
       </CardHeader>
       <CardContent className="space-y-4">
         <div className="break-words"><strong>Success measure</strong><p className="whitespace-pre-wrap text-muted-foreground">{goal.successMeasure}</p></div>
         {goal.source
           ?<Button asChild variant="outline"><a href={`/?view=history&packet=${encodeURIComponent(goal.source.id)}`}>View source packet · v{goal.source.version}</a></Button>
           :<p className="text-sm text-muted-foreground">The source packet is unavailable to your role.</p>}
         <div className="space-y-3">
           <h3 className="font-medium">Goal actions</h3>
           {d.actions.filter(a=>a.goalId===goal.id).map(a=>actionCard(a,goal.canEdit))}
           {goal.canEdit&&<Button variant="outline" onClick={()=>actionEditor(undefined,goal)}>Add goal action</Button>}
         </div>
       </CardContent>
     </Card>)}
   {(()=>{const rows=filtered(d.actions.filter(a=>!a.goalId),a=>`${a.title} ${a.notes} ${name(a.subjectId)}`).sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
     return <div className="space-y-4">
       {d.goals.length>0&&<h2 className="font-semibold">Standalone actions</h2>}
       {listSlice(rows).map(a=>actionCard(a))}
       {!rows.length&&<Empty>No standalone development actions yet.<Button className="mt-4" onClick={()=>actionEditor()}>Add a development action</Button></Empty>}
       <Pager length={rows.length} page={page} setPage={setPage}/>
     </div>;
   })()}
 </div>}
 {view==='advice'&&<div className="space-y-4">
   {linkedAdvice&&<Button variant="outline" onClick={()=>navigate('advice')}>Show all requests</Button>}
   {(()=>{
     const rows=filtered(d.advice.filter(request=>!linkedAdvice||request.id===linkedAdvice),
       request=>`${request.colleague} ${request.question} ${request.status}`);
     if(!rows.length)return <Empty>{linkedAdvice?'This request is unavailable.':search?'No matching advice requests.':'Your requests and replies will appear here.'}</Empty>;
     return <>
       <AdviceList requests={listSlice(rows)} linked={!!linkedAdvice} dateLabel={format} onReply={replyToAdvice} onResolve={resolveAdviceRequest}/>
       <Pager length={rows.length} page={page} setPage={setPage}/>
     </>;
   })()}
 </div>}
 {view==='history'&&<div className="space-y-5">{(()=>{const rows=filtered(d.packets.filter(p=>(!selectedCycle||p.cycleId===selectedCycle)&&(!linkedPacket||p.id===linkedPacket)),p=>`${name(p.subjectId)} ${cycleName(p.cycleId)} ${p.summary}`).sort((a,b)=>b.releasedAt.localeCompare(a.releasedAt)||a.id.localeCompare(b.id));return <>{listSlice(rows).map(p=><Card key={p.id}><CardHeader className="section-heading"><div><CardTitle>{name(p.subjectId)} · {cycleName(p.cycleId)}</CardTitle><CardDescription>Released {format(p.releasedAt)} · Immutable version {p.version}</CardDescription></div><Badge variant="outline">{p.rating} / 5</Badge></CardHeader><CardContent><p className="whitespace-pre-wrap">{p.summary}</p>{p.calibrationReason&&<p className="calibration-note">Original rating {p.originalRating}/5 · Calibrated to {p.rating}/5: {p.calibrationReason}</p>}{p.peerFeedbackOmitted&&<p className="text-sm text-muted-foreground">Nominated peer feedback was omitted to protect reviewer identities.</p>}<div className="feedback-grid">{p.feedback.map((f,i)=><div key={i} className="feedback-block"><Badge variant="secondary">{f.type} · {f.authorName||'Anonymous colleague'}</Badge>{f.answers.map((a,j)=><p key={j}><strong>{a.question}</strong><br/>{a.value}</p>)}</div>)}</div>{!hr&&d.actionChoices.some(choice=>choice.subjectId===p.subjectId)&&<div className="mb-3">{d.goals.some(g=>g.source?.id===p.id)?<Button variant="outline" onClick={()=>navigate('actions')}>View development goals</Button>:<Button variant="outline" onClick={()=>goalEditor({packet:p})}>Create development goal</Button>}</div>}{p.subjectId===d.me.id&&(d.acknowledgments.some(a=>a.packetId===p.id)?<Badge variant="secondary"><Check size={13}/>Acknowledged</Badge>:d.cycles.find(c=>c.id===p.cycleId)?.status==='open'?<Button variant="outline" onClick={()=>action('acknowledge',{id:p.id})}><Check/>Acknowledge this version</Button>:<Badge variant="outline">Cycle closed</Badge>)}<p className="text-muted-foreground mt-3">{d.acknowledgments.find(a=>a.packetId===p.id)?`Acknowledged ${format(d.acknowledgments.find(a=>a.packetId===p.id)!.at)}`:'Not acknowledged yet'}</p></CardContent></Card>)}{!rows.length&&<Empty>{linkedPacket?'This packet is unavailable. Open History to see your released results.':'Released results will appear here when HR shares them.'}</Empty>}<Pager length={rows.length} page={page} setPage={setPage}/></>;})()}{hr&&<Card><CardHeader><CardTitle>Submitted reviews (HR only)</CardTitle><CardDescription>Reviewer identities are restricted to authorized HR. Private drafts are excluded.</CardDescription></CardHeader><CardContent>{listSlice(filtered(d.submittedFeedback,a=>`${name(a.subjectId)} ${a.authorName} ${cycleName(a.cycleId)} ${a.type}`).filter(a=>!selectedCycle||a.cycleId===selectedCycle)).map(a=><details key={a.id} className="feedback-block"><summary>{name(a.subjectId)} · {a.type} · {a.authorName} · {cycleName(a.cycleId)}</summary>{a.questions.filter(q=>a.answers[q.id]!==undefined).map(q=><p key={q.id}><strong>{q.text}</strong><br/>{a.answers[q.id]}</p>)}</details>)}<Pager length={filtered(d.submittedFeedback,a=>`${name(a.subjectId)} ${a.authorName} ${cycleName(a.cycleId)} ${a.type}`).filter(a=>!selectedCycle||a.cycleId===selectedCycle).length} page={page} setPage={setPage}/></CardContent></Card>}{hr&&<Card><CardHeader><CardTitle>Audit history</CardTitle><CardDescription>Access changes and workflow events. Private drafts and secrets are never recorded.</CardDescription></CardHeader><CardContent><div className="audit-list">{d.audits.slice().reverse().slice(0,100).map(a=><div key={a.id}><strong>{a.action.replaceAll('.',' ')}</strong><span>{name(a.actorId)} · {format(a.at)}</span>{a.reason&&<p>{a.reason}</p>}{a.before!==undefined&&<p>Before: {JSON.stringify(a.before)} · After: {JSON.stringify(a.after)}</p>}</div>)}</div></CardContent></Card>}</div>}
 {view==='outbox'&&hr&&<Card><CardHeader><CardTitle>Transactional email</CardTitle><CardDescription>{d.mailEnabled?'Sent means accepted by the email provider; mailbox receipt is separate.':'not delivered / provider not configured'}. Uncertain delivery requires provider reconciliation and cannot be retried automatically.</CardDescription></CardHeader><CardContent>{(()=>{const rows=filtered(d.outbox,n=>`${name(n.recipientId)} ${n.kind} ${n.status} ${n.diagnostic||''}`).slice().reverse();return <><Table scrollLabel="Email outbox messages"><TableHeader><TableRow>{['Recipient','Message','Status','Attempts','Detail','Retry'].map(x=><TableHead key={x}>{x}</TableHead>)}</TableRow></TableHeader><TableBody>{listSlice(rows).map(n=><TableRow key={n.id}><TableCell>{name(n.recipientId)}</TableCell><TableCell>{n.kind}</TableCell><TableCell>{status(n.status==='stale'&&n.diagnostic==='accepted by provider'?'sent':n.status)}</TableCell><TableCell>{n.attempts}</TableCell><TableCell>{n.status==='stale'&&n.diagnostic==='accepted by provider'?'accepted by provider · no longer needed':n.status==='stale'?'not sent · no longer needed':(n.diagnostic||'Queued')}</TableCell><TableCell>{(n.status==='disabled'||(n.status==='failed'&&n.diagnostic==='DELIVERY_REJECTED'&&n.attempts<5))&&<Button variant="outline" size="sm" aria-label={`Retry ${n.kind} message for ${name(n.recipientId)}`} onClick={()=>action('outbox.retry',{id:n.id})}>Retry safely</Button>}</TableCell></TableRow>)}</TableBody></Table>{!rows.length&&<Empty>No messages queued.</Empty>}<Pager length={rows.length} page={page} setPage={setPage}/></>;})()}</CardContent></Card>}
 <footer className="workspace-footer"><span><ShieldCheck size={14}/>Drafts stay private to their author. Reviewer names follow each cycle’s visibility policy.</span><span>Neander Performance Reviews</span></footer></div></PageEnter></AppShell><Dialog open={!!dialog&&!closingDialog} onOpenChange={open=>{if(!open)setClosingDialog(true);}}><DialogContent className="workspace-dialog flex flex-col gap-0 overflow-hidden p-0" onCloseAutoFocus={restoreDialogFocus}><ModalHead title={dialog?.title} description={dialog?.description} /><DrawerBody>{dialog?.body}</DrawerBody></DialogContent></Dialog></>;
}
