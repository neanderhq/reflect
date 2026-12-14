import { eq } from 'drizzle-orm';
import * as schema from './schema';
import { type State } from './model';
import type { Database } from './db';
import { feedbackResponse } from './policy';
export const exportFormat='lattice-company-export';
export type CompanyExport={format:typeof exportFormat;version:1;exportedAt:string;company:{id:string;name:string};counts:Record<string,number>;data:Record<string,unknown[]>};
// Keep the HR backup format explicit: participant-only advice is outside it.
const recoveryCollections = [
 'people','templates','cycles','assignments','nominations','summaries','packets',
 'acknowledgments','goals','actions','audits','notices',
] as const satisfies readonly (keyof State)[];
// Keep authentication material and packet contributor IDs inside the database.
export function buildExport(state:State,company:{id:string;name:string}):CompanyExport{
 const data:Record<string,unknown[]>={};
 for(const key of recoveryCollections){
  if(key==='people') data[key]=structuredClone(state.people).map(({passwordHash:_hash,managedUid:_uid,...person})=>person);
  else if(key==='assignments') data[key]=structuredClone(state.assignments.map(assignment=>
   assignment.status==='submitted'?assignment:{...assignment,answers:{}}));
  else if(key==='packets') data[key]=structuredClone(state.packets.map(packet=>
   ({...packet,feedback:packet.feedback.map(item=>feedbackResponse(item))})));
  else data[key]=structuredClone(state[key]);
 }
 return {format:exportFormat,version:1,exportedAt:new Date().toISOString(),company,counts:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,v.length])),data};
}
// Restores into a database that does not contain the company yet. Restored people have no password and must use "Forgot password".
export async function restoreExport(db:Database,dump:CompanyExport){
 if(dump?.format!==exportFormat||dump.version!==1)throw new Error('NOT_A_LATTICE_EXPORT');
 return db.transaction(async raw=>{
  const tx=raw as unknown as Database;
  const existing=await tx.select().from(schema.companies).where(eq(schema.companies.id,dump.company.id));
  if(existing.length)throw new Error('COMPANY_EXISTS');
  await tx.insert(schema.companies).values({id:dump.company.id,name:dump.company.name||dump.company.id});
  const counts:Record<string,number>={};
  for(const key of recoveryCollections){
   const rows=(dump.data[key]||[]) as {id:string;authVersion?:number}[];
   for(const row of rows){const {managedUid:_uid,...rest}=row as typeof row & {managedUid?:string};const data=key==='people'?{...rest,passwordHash:'',authVersion:(row.authVersion||0)+1}:row;await tx.insert(schema.tables[key]).values({companyId:dump.company.id,id:row.id,data} as never);}
   counts[key]=rows.length;
  }
  return counts;
 });
}
