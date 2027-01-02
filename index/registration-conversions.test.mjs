import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";

const ebookSource=readFileSync(new URL("./ebook-request.js",import.meta.url),"utf8");
const mentorshipHtml=readFileSync(new URL("../mentorship/index.html",import.meta.url),"utf8");
const mentorshipSource=mentorshipHtml.match(/<script type=module>([\s\S]*?)<\/script>/)[1];

async function ebook({accepted=true, throws=false, rejected=false}={}) {
  const events=[], fields={interestName:{value:"Test"},interestEmail:{value:"test@example.invalid"},interestTopic:{value:"Fiber"},interestAge:{checked:true},interestConsent:{checked:false}};
  let submit, resetCount=0;
  const form={addEventListener:(name,fn)=>{assert.equal(name,"submit"); submit=fn},reportValidity:()=>true,reset:()=>{resetCount++}};
  const button={disabled:true,textContent:""},status={textContent:""};
  const source=ebookSource.replace(/function getCallable\(\) \{[\s\S]*?\n\}\n(?=form.addEventListener)/,"function getCallable(){return Promise.resolve(mockSend);}\n");
  assert.notEqual(source,ebookSource);
  const mockSend=async()=>{if(rejected)throw Error("mock failure");return {data:{accepted}}};
  runInNewContext(source,{mockSend,document:{getElementById:(id)=>({studentInterest:form,requestDirect:button,interestStatus:status,...fields})[id]},window:{gtag:(...args)=>{events.push(args);if(throws)throw Error("analytics unavailable")}}});
  await submit({preventDefault(){}});
  return {events,status:status.textContent,resetCount,button};
}
test("accepted e-book fires successful event only, without form values",async()=>{
  const r=await ebook();assert.deepEqual(JSON.parse(JSON.stringify(r.events)),[["event","ltn_free_ebook_request_received",{placement:"ebook_form",send_to:"G-6CYFMPH84F"}]]);
  assert.match(r.status,/Request received/);assert.equal(r.resetCount,1);assert.equal(r.button.disabled,false);
});
test("analytics failure does not create a false rejection after accepted fulfillment",async()=>{
  const r=await ebook({throws:true});assert.equal(r.events.length,1);assert.match(r.status,/Request received/);assert.equal(r.resetCount,1);
});
test("backend rejection does not emit a successful conversion",async()=>{
  for(const o of [{accepted:false},{rejected:true},{rejected:true,throws:true}]){
    const r=await ebook(o);assert.equal(r.events.length,1);assert.equal(r.events[0][1],"ltn_free_ebook_request_unconfirmed");assert.match(r.status,/could not confirm/i);assert.equal(r.resetCount,0);assert.equal(r.button.disabled,false);
  }
});
async function mentorship({saved=true,throws=false}={}) {
  const events=[],status={textContent:""};
  const form={send:{disabled:true},hidden:false,reset(){},querySelectorAll:()=>[]};
  const source=mentorshipSource.replace(/function getWriter\(\) \{[\s\S]*?\n\}\n(?=let previous)/,"function getWriter(){return Promise.resolve(mockWrite);}\n");
  assert.notEqual(source,mentorshipSource);
  runInNewContext(source,{document:{querySelector:s=>s==="form"?form:status},FormData:class{*[Symbol.iterator](){yield ["firstName","Test"]}},crypto:{randomUUID:()=>"11111111-2222-4333-8444-555555555555"},mockWrite:async()=>({data:{saved}}),setTimeout:()=>{},window:{gtag:(...a)=>{events.push(a);if(throws)throw Error("analytics unavailable")}}});
  await form.onsubmit({preventDefault(){}});
  return {events,status:status.textContent,form};
}
test("mentorship conversion follows confirmed database save even if analytics throws",async()=>{
  for(const throws of [false,true]){const r=await mentorship({throws});assert.equal(r.events.length,1);assert.equal(r.events[0][1],"ltn_mentorship_application_received");assert.match(r.status,/Application received/);assert.equal(r.form.hidden,true);}
});
test("mentorship unsuccessful save does not emit conversion",async()=>{
  const r=await mentorship({saved:false});assert.equal(r.events.length,0);assert.match(r.status,/could not confirm/i);assert.equal(r.form.send.disabled,false);
});
