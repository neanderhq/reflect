import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { choose, chooseAction, recordRow } from './verify-workspace-interactions';
import { type startAuthFixture, type startAwsFixture } from './service-fixtures';

const company = 'pine-workshop';
const companyName = 'Pine Workshop';
const manager = 'Morgan Pine';
const employee = 'Avery Pines';
const hrName = 'Hannah Pine';
const hrEmail = 'hannah@pine.test';
const managerEmail = 'morgan@pine.test';
const employeeEmail = 'avery@pine.test';
const cycle = 'First Pine Workshop review';
const summary = 'Avery helped the team agree on clearer project handoffs.';
const privateDraft = 'PINE_PRIVATE_DRAFT: Prepared examples for my first review.';
const adviceText = 'How can I make the next project handoff clearer?';
const question = 'Share a concrete example from this review period.';
const kinds = ['self','manager','upward','peer'];
const typeNames: Record<string,string> = { self:'Self reflection', manager:'Manager review', upward:'Upward feedback', peer:'Peer review' };

export async function verifyCompanyLaunch(
  browser: Browser, origin: string, password: string, auth: Awaited<ReturnType<typeof startAuthFixture>>,
  aws: Awaited<ReturnType<typeof startAwsFixture>>, restart: ()=>Promise<void>, capture?: string,
) {
  const rawVideo = process.env.REFLECT_WALKTHROUGH_RAW;
  if (capture) await mkdir(join(capture,'company-launch'),{recursive:true});
  if (rawVideo) await mkdir(rawVideo,{recursive:true});
  const viewport={width:375,height:812};
  const mobile={viewport, timezoneId:'UTC', reducedMotion:'reduce' as const, ...(rawVideo?{recordVideo:{dir:rawVideo,size:viewport}}:{})};
  const hr=await browser.newPage(mobile);
  const recipient=await browser.newPage(mobile);
  const colleague=await browser.newPage(mobile);
  const desktop=await browser.newPage({viewport:{width:1440,height:1000},timezoneId:'UTC',reducedMotion:'reduce'});
  for (const page of [hr,recipient,colleague,desktop]) page.setDefaultTimeout(15000);

  const shot=async(page:Page,name:string)=>{
    if(capture) await page.screenshot({path:join(capture,'company-launch',name+'.png')});
  };
  const phone=async(page:Page)=>{
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),375);
  };
  const press=async(locator:Locator)=>locator.press('Enter');
  const view=async(page:Page,menu:string|RegExp,heading:string)=>{
    const toggle = page.getByRole('button', { name: 'Open menu' });
    if (await toggle.isVisible()) await press(toggle);
    await press(page.getByRole('navigation',{name:/^(Main navigation|Manage)$/}).getByRole('link',{name:menu,exact:typeof menu==='string'}));
    await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
  };
  const login=async(page:Page,email:string)=>{
    await page.goto(origin);
    await page.getByLabel('Workspace ID',{exact:true}).fill(company);
    await page.getByLabel('Email address',{exact:true}).fill(email);
    await page.getByLabel('Password',{exact:true}).fill(password);
    await press(page.getByRole('button',{name:'Sign in',exact:true}));
    await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
  };
  const snapshot=async(page:Page)=>{
    const result=await page.request.get(origin+'/api/workspace');
    assert.equal(result.status(),200,await result.text());
    return result.json();
  };
  const authHeaders={origin,'X-Lattice-Request':'1'};
  const authResponse=(page:Page,action:'invite'|'redeem')=>
    page.waitForResponse(r=>r.url()===`${origin}/api/auth/${action}`&&r.request().method()==='POST');
  const resetSubject='Reset your Neander Performance Reviews password';
  const resetMailCount=()=>aws.inbox.filter(mail=>
    mail.Destination.ToAddresses.includes(employeeEmail)&&mail.Content.Simple.Subject.Data===resetSubject,
  ).length;
  const resetTokens=new Set<string>();
  const requestReset=async()=>{
    const before=resetMailCount();
    const recovery=await desktop.request.post(origin+'/api/auth/recover',{
      headers:authHeaders,data:{company,email:employeeEmail},
    });
    assert.equal(recovery.status(),200);
    await aws.tick(origin);
    assert.ok(resetMailCount()>before,'Recovery delivers a new reset email to the employee');
    const link=new URL(aws.link(employeeEmail,resetSubject));
    assert.equal(link.origin,origin);
    assert.equal(link.searchParams.get('kind'),'reset');
    const token=link.searchParams.get('token');
    assert.ok(token,'Fixture reset link contains a token');
    assert.ok(!resetTokens.has(token),'The new reset link contains a fresh token');
    resetTokens.add(token);
    return {link:link.href,token};
  };
  try {
    await desktop.goto(origin);
    await expect(desktop.getByRole('heading',{name:'Welcome back'})).toBeVisible();
    await expect(desktop.getByLabel('Workspace ID',{exact:true})).toBeVisible();
    await shot(desktop,'desktop-normal-entry');

    await hr.goto(origin);
    await press(hr.getByRole('button',{name:'Set up a new workspace'}));
    const heading=hr.getByRole('heading',{name:'Set up a workspace'});
    await expect(heading).toBeFocused();
    await hr.keyboard.press('Tab');
    await expect(hr.getByLabel('Email',{exact:true})).toBeFocused();
    await phone(hr);
    await shot(hr,'phone-setup');
    await hr.getByLabel('Email',{exact:true}).fill('other@pine.test');
    const send=hr.getByRole('button',{name:'Send sign-in link'});
    await press(send);
    await expect(hr.getByRole('status')).toContainText('receive a sign-in link');
    assert.equal(await auth.publisherCode('other@pine.test'),undefined);
    await hr.getByLabel('Email',{exact:true}).fill(hrEmail);
    await press(send);
    await expect(hr.getByRole('status')).toContainText('receive a sign-in link');
    const code=await auth.publisherCode(hrEmail);
    assert.ok(code);
    await hr.goto(origin+'/login?oobCode='+encodeURIComponent(code));
    for (const [field,value] of [['Workspace ID',company],['Email','other@pine.test'],['Company name',companyName],['Your name',hrName],['Password',password]]) {
      await hr.getByLabel(field,{exact:true}).fill(value);
    }
    const create=hr.getByRole('button',{name:'Create your workspace',exact:true});
    await press(create);
    await expect(hr.getByRole('main').getByRole('alert')).toContainText('Use the email address you published with');
    await hr.getByLabel('Email',{exact:true}).fill(hrEmail);
    await press(create);
    await expect(hr.getByRole('button',{name:'Set up a cycle'})).toBeVisible();
    await expect(hr.getByRole('heading',{name:'Overview',exact:true})).toBeFocused();
    const before=await snapshot(hr);
    assert.equal(before.me.role,'hr_admin');
    assert.equal(before.me.email,hrEmail);
    assert.equal(before.people.length,1);
    assert.equal(before.cycles.length+before.templates.length+before.assignments.length+before.packets.length,0);

    await press(hr.getByRole('button',{name:'Open people'}));
    const add=hr.getByRole('button',{name:'Add person',exact:true});
    async function addPerson(name:string,email:string,role:string,managerName?:string) {
      await press(add);
      const dialog=hr.getByRole('dialog',{name:'Add a person'});
      await expect(dialog.getByLabel('Full name')).toBeFocused();
      await hr.keyboard.press('Tab');
      await expect(dialog.getByLabel('Work email')).toBeFocused();
      await dialog.getByLabel('Full name').fill(name);
      await dialog.getByLabel('Work email').fill(email);
      await choose(dialog,'Role',role==='manager'?'Manager':'Employee');
      if (managerName) await choose(dialog,'Manager',managerName);
      if(role==='employee') await shot(hr,'phone-add-employee');
      await press(dialog.getByRole('button',{name:'Add person',exact:true}));
      await expect(dialog).toBeHidden();
      await expect(add).toBeFocused();
    }
    await addPerson(manager,managerEmail,'manager');
    await addPerson(employee,employeeEmail,'employee',manager);
    const existing=await snapshot(hr);
    const record=existing.people.find((p:{email:string})=>p.email===employeeEmail);
    const managerRecord=existing.people.find((p:{email:string})=>p.email===managerEmail);
    assert.equal(record.managerId,managerRecord.id);
    assert.ok(!JSON.stringify(existing).includes('managedUid'));
    const error=await hr.request.post(origin+'/api/workspace',{headers:{origin,'X-Lattice-Request':'1'},data:{
      command:'person.create',name:'Duplicate',email:employeeEmail,role:'employee',team:'',title:'',
    }});
    assert.equal(error.status(),409);
    const earlierReset=await requestReset();
    for (const name of [manager,employee]) {
      const [invitation]=await Promise.all([
        authResponse(hr,'invite'),
        chooseAction(hr,'Actions for '+name,'Send invitation'),
      ]);
      assert.equal(invitation.status(),200);
      await expect(hr.getByText(`Invitation to ${name} is on its way`)).toBeVisible();
    }
    await aws.tick(origin);
    const employeeInvite=aws.link(employeeEmail,'Your Neander Performance Reviews invitation');
    const managerInvite=aws.link(managerEmail,'Your Neander Performance Reviews invitation');
    assert.notEqual(employeeInvite,managerInvite);
    const accepted=aws.inbox.filter(mail=>mail.Content.Simple.Subject.Data==='Your Neander Performance Reviews invitation').length;
    await aws.tick(origin);
    assert.equal(aws.inbox.filter(mail=>mail.Content.Simple.Subject.Data==='Your Neander Performance Reviews invitation').length,accepted);

    await view(hr,'Question library','Question library');
    for(const type of kinds){
      await press(hr.getByRole('button',{name:'New template'}));
      const template=hr.getByRole('dialog',{name:'Create a template'});
      await template.getByLabel('Template name').fill('Pine '+type);
      await choose(template,'Review type',typeNames[type]);
      await template.getByLabel('Question 1 text').fill(question);
      await press(template.getByRole('button',{name:'Save template version'}));
      await expect(template).toBeHidden();
    }
    await view(hr,'Cycles','Review cycles');
    await press(hr.getByRole('button',{name:'Create cycle',exact:true}));
    const cycleForm=hr.getByRole('dialog',{name:'Create a review cycle'});
    await cycleForm.getByLabel('Cycle name').fill(cycle);
    const setDates=async(form:Locator,minutes:number[])=>{
      for (const [index,name] of ['Start date','Nomination deadline','Review deadline','Release date'].entries())
        await form.getByLabel(name,{exact:true}).fill(new Date(Date.now()+minutes[index]*60000).toISOString().slice(0,16));
    };
    await setDates(cycleForm,[-10,30,60,120]);
    for (const name of [manager,employee]) await cycleForm.getByRole('checkbox',{name,exact:true}).check();
    for (const type of kinds) await cycleForm.getByRole('checkbox',{name:`Pine ${type} · ${type} · v1`}).check();
    await press(cycleForm.getByRole('button',{name:'Create cycle',exact:true}));
    await expect(cycleForm).toBeHidden();
    await expect(recordRow(hr,cycle)).toBeVisible();
    await aws.tick(origin);

    async function accept(page:Page,link:string,email:string,role:string) {
      await page.goto(link);
      await expect(page.getByRole('heading',{name:'Set a password'})).toBeFocused();
      await phone(page);
      if(role==='employee') await shot(page,'phone-invitation-entry');
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Password')).toBeFocused();
      await page.getByLabel('Password').fill(password);
      await press(page.getByRole('button',{name:'Set a password',exact:true}));
      await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
      assert.equal((await snapshot(page)).me.role,role);
      assert.equal((await snapshot(page)).me.email,email);
    }
    await accept(colleague,managerInvite,managerEmail,'manager');
    await accept(recipient,employeeInvite,employeeEmail,'employee');
    const revoked=await desktop.request.post(origin+'/api/auth/redeem',{
      headers:authHeaders,data:{token:earlierReset.token,kind:'reset',password:password+'-reset'},
    });
    assert.equal(revoked.status(),400,'Invitation redemption revokes the earlier reset link');
    assert.equal((await revoked.json()).error,'TOKEN_INVALID_OR_EXPIRED');
    const signedIn=await fetch(origin+'/api/auth/login',{
      method:'POST',headers:{...authHeaders,'Content-Type':'application/json'},
      body:JSON.stringify({company,email:employeeEmail,password}),
    });
    assert.equal(signedIn.status,200,'The password installed by the invitation still works');
    const assignmentIds = new Set((await snapshot(recipient)).assignments.map((assignment:{id:string})=>assignment.id));
    for (const subject of ['You have a review to complete','Reminder: a review is due soon']) {
      const taskLink = new URL(aws.link(employeeEmail,subject));
      assert.equal(taskLink.origin,origin);
      assert.equal(taskLink.searchParams.get('view'),'reviews');
      assert.ok(assignmentIds.has(taskLink.searchParams.get('review')));
    }
    await desktop.goto(employeeInvite);
    await desktop.getByLabel('Password').fill(password);
    await press(desktop.getByRole('button',{name:'Set a password',exact:true}));
    await expect(desktop.getByRole('main').getByRole('alert')).toContainText('expired or was already used');

    await view(recipient,/My reviews/,'Reviews');
    const self=recordRow(recipient,/Your self reflection.*First Pine Workshop review/);
    await press(self);
    const selfForm=recipient.getByRole('dialog',{name:'Your self reflection'});
    await expect(selfForm.getByRole('textbox')).toBeFocused();
    await selfForm.getByRole('textbox').fill(privateDraft);
    await press(selfForm.getByRole('button',{name:'Save draft'}));
    await expect(selfForm).toBeHidden();
    assert.ok(!JSON.stringify(await snapshot(colleague)).includes(privateDraft));
    assert.ok(!JSON.stringify(await snapshot(hr)).includes(privateDraft));
    await recipient.reload();
    await press(self);
    await expect(selfForm.getByRole('textbox')).toHaveValue(privateDraft);
    await shot(recipient,'phone-persisted-first-draft');
    await selfForm.getByRole('textbox').fill('I clarified ownership at the project handoff.');
    await press(selfForm.getByRole('button',{name:'Submit review'}));
    await expect(selfForm).toBeHidden();

    await view(colleague,/My reviews/,'Reviews');
    await press(recordRow(colleague,/Avery Pines/).first());
    const managerForm=colleague.getByRole('dialog',{name:/Manager review/});
    await managerForm.getByRole('textbox').fill('Avery made the first handoff clear and easy to repeat.');
    await press(managerForm.getByRole('button',{name:'Submit review'}));
    await expect(managerForm).toBeHidden();
    await colleague.reload();
    await expect(colleague.getByRole('row',{name:/Avery Pines.*Submitted/})).toBeVisible();

    await view(colleague,'Cycles','Review cycles');
    await press(recordRow(colleague,cycle));
    await chooseAction(colleague,`Actions for ${employee} — ${cycle}`,'Write summary');
    const summaryEditor=colleague.getByRole('dialog',{name:`Summary · ${employee}`});
    await summaryEditor.getByLabel('Manager summary').fill(summary);
    await press(summaryEditor.getByRole('button',{name:'Save summary'}));
    await expect(summaryEditor).toBeHidden();
    assert.ok(!JSON.stringify(await snapshot(recipient)).includes(summary));

    // Advance the fictional release phase through the ordinary HR settings.
    await press(recordRow(hr,cycle));
    await chooseAction(hr,`More actions — ${cycle}`,'Cycle settings');
    const settings=hr.getByRole('dialog',{name:'Cycle settings'});
    await setDates(settings,[-90,-60,-40,-20]);
    await press(settings.getByRole('button',{name:'Save cycle settings'}));
    await expect(settings).toBeHidden();
    await chooseAction(hr,`Actions for ${employee} — ${cycle}`,'Release results');
    const release=hr.getByRole('dialog',{name:'Release results'});
    await press(release.getByRole('button',{name:'Release results'}));
    await expect(release).toBeHidden();
    await aws.tick(origin);
    const resultLink=aws.link(employeeEmail,'Your review results are available');
    await recipient.goto(resultLink);
    await expect(recipient.getByText(summary)).toBeVisible();
    const acknowledge=recipient.getByRole('button',{name:'Acknowledge results'});
    await press(acknowledge);
    await expect(acknowledge).toBeHidden();
    await phone(recipient);
    await shot(recipient,'phone-first-result');

    await recipient.keyboard.press('Escape');
    await view(recipient,'Advice','Private advice');
    await press(recipient.getByRole('button',{name:'New request'}));
    const advice=recipient.getByRole('dialog',{name:'Ask for private advice'});
    await advice.getByRole('textbox',{name:/workspace email/}).fill(managerEmail);
    await advice.getByRole('textbox',{name:/what would you like advice/i}).fill(adviceText);
    await press(advice.getByRole('button',{name:'Send request'}));
    await expect(advice).toBeHidden();
    assert.ok(!JSON.stringify(await snapshot(hr)).includes(adviceText));
    assert.ok((await snapshot(colleague)).advice.some((request:{question:string})=>request.question===adviceText));

    await hr.keyboard.press('Escape');
    await view(hr,'People','People');
    await chooseAction(hr,`Actions for ${employee}`,'Edit');
    const edit=hr.getByRole('dialog',{name:`Edit ${employee}`});
    await choose(edit,'Manager','No manager');
    await press(edit.getByRole('button',{name:'Save person'}));
    await expect(edit).toBeHidden();
    assert.ok(!(await snapshot(colleague)).packets.some((packet:{subjectId:string})=>packet.subjectId===record.id));
    await restart();
    await login(recipient,employeeEmail);
    await recipient.goto(resultLink);
    await expect(recipient.getByText(summary)).toBeVisible();
    await expect(recipient.getByRole('button',{name:'Acknowledge results'})).toBeHidden();
    await shot(recipient,'phone-result-after-restart');

    const updateDirectory=async(data:Record<string,unknown>)=>{
      const result=await hr.request.post(origin+'/api/workspace',{headers:authHeaders,data});
      assert.equal(result.status(),200);
      return result.json();
    };
    const currentEmployee=async()=>{
      const {people}=await snapshot(hr);
      const person=people.find((p:{id:string})=>p.id===record.id);
      assert.ok(person);
      return person;
    };
    const assertResetRejected=async(token:string,reason:string)=>{
      const result=await desktop.request.post(origin+'/api/auth/redeem',{
        headers:authHeaders,data:{token,kind:'reset',password:password+'-reset'},
      });
      assert.equal(result.status(),400,reason);
      assert.equal((await result.json()).error,'TOKEN_INVALID_OR_EXPIRED');
      assert.equal(result.headers()['set-cookie'],undefined);
    };
    const beforeDeactivation=await requestReset();
    await updateDirectory({...await currentEmployee(),command:'person.update',active:false});
    const inactiveEmployee=await currentEmployee();
    assert.equal(inactiveEmployee.active,false);
    await updateDirectory({...inactiveEmployee,command:'person.update',active:true});
    assert.equal((await currentEmployee()).active,true);
    await assertResetRejected(beforeDeactivation.token,'Reinstating access keeps the previous grant invalid');

    // Restore the manager removed by the review visibility check before issuing the grant.
    await updateDirectory({...await currentEmployee(),command:'person.update',managerId:managerRecord.id});
    const {name,team,title,role,managerId,active}=await currentEmployee();
    assert.equal(role,'employee');
    assert.equal(managerId,managerRecord.id);
    assert.equal(active,true);
    const beforeImport=await requestReset();
    const csv='email,full_name,team,title,manager_email,role,active\n'+[employeeEmail,name,team,title,managerEmail,'manager',String(active)].join(',');
    const preview=await updateDirectory({command:'people.preview',csv});
    assert.deepEqual(preview.errors,[]);
    await updateDirectory({command:'people.apply',csv,directoryVersion:preview.directoryVersion});
    const importedEmployee=await currentEmployee();
    assert.equal(importedEmployee.role,'manager');
    assert.equal(importedEmployee.managerId,managerId,'The CSV role change preserves the assigned manager');
    assert.equal(importedEmployee.active,active,'The CSV role change preserves active status');
    await assertResetRejected(beforeImport.token,'A CSV role change invalidates the previous grant');

    await login(recipient,employeeEmail);
    const {link:resetLink}=await requestReset();
    await desktop.goto(resetLink);
    await desktop.getByLabel('Password').fill(password+'-reset');
    const [redeemed]=await Promise.all([
      authResponse(desktop,'redeem'),
      press(desktop.getByRole('button',{name:'Set a password',exact:true})),
    ]);
    assert.equal(redeemed.status(),200);
    await expect(desktop.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
    assert.equal((await snapshot(desktop)).me.role,'manager');
    assert.equal((await recipient.request.get(origin+'/api/workspace')).status(),401);
    await recipient.goto(resetLink);
    await recipient.getByLabel('Password').fill(password);
    const [replayed]=await Promise.all([
      authResponse(recipient,'redeem'),
      press(recipient.getByRole('button',{name:'Set a password',exact:true})),
    ]);
    assert.equal(replayed.status(),400);
    assert.equal((await replayed.json()).error,'TOKEN_INVALID_OR_EXPIRED');
    await expect(recipient.getByRole('main').getByRole('alert')).toContainText('expired or was already used');
    await expect.poll(()=>aws.writes).toBe(1);
    console.log('PASS: directory reinstatement and a role-only CSV change invalidate earlier grants. A new grant reflects current access.');
    console.log('PASS: auth routes revoke the earlier reset link, keep the installed password valid and accept a fresh reset link once.');
    console.log('PASS: empty company setup, Firebase tenant, managed invite and release inbox, first reviews, protected advice and persisted result after restart.');
  } finally {
    await Promise.all([hr,recipient,colleague,desktop].map(page=>page.close()));
    if(rawVideo) {
      for (const [name,page] of [['hr',hr],['manager',colleague],['employee',recipient]] as const) {
        const video=page.video();
        if(video) await video.saveAs(join(rawVideo,name+'.webm'));
      }
    }
  }
}
