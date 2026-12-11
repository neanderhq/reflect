import { after, NextRequest } from 'next/server';
import { login,setup,setupLink,recover,redeem,logout,invite } from '@/server/auth';
import { body,csrf,failure,requestActor,response,sessionResponse } from '@/server/http';
import { ensureOutboxSchedule } from '@/server/scheduler';
import { AppError } from '@/server/model';
export const runtime='nodejs';
export async function POST(r:NextRequest,{params}:{params:Promise<{action:string}>}){try{csrf(r);const data=await body(r);const {action}=await params;switch(action){case 'login':return sessionResponse(await login(data,r.headers));case 'setup':return sessionResponse(await setup(data));case 'setup-link':return response(await setupLink(data));case 'redeem':return sessionResponse(await redeem(data,r.headers));case 'recover':{const result=await recover(data,r.headers);after(async()=>{await ensureOutboxSchedule();});return response(result);}case 'invite':{const result=await invite(await requestActor(r),data);after(async()=>{await ensureOutboxSchedule();});return response(result);}case 'logout':await logout(await requestActor(r));const out=response({ok:true});out.cookies.delete('lattice_session');return out;default:throw new AppError('NOT_FOUND',404);}}catch(e){return failure(e);}}
