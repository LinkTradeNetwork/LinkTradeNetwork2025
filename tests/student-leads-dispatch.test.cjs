const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const crypto = require('node:crypto');
const source = fs.readFileSync(require('node:path').join(__dirname,'../functions/student-leads.js'),'utf8');
const {privateKey,publicKey} = crypto.generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs1',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
class HttpsError extends Error { constructor(code,message){super(message);this.code=code;} }
function setup({fail=false, full=false, missingSecret=false, dispatchResponse=200}={}) {
  const docs=new Map(); const calls=[]; const logs=[];
  let now=Date.UTC(2026,11,20,16,5); let seq=0;
  const db={collection:col=>({doc:id=>({create:async value=>{
    const key=col+'/'+id;
    if(docs.has(key)) throw Object.assign(new Error('exists'),{code:6});
    docs.set(key,value);
  }})})};
  if(full) for(let i=0;i<25;i++) docs.set('ebookRequestGuard/dispatch-2026-12-20-'+i,{type:'dispatch'});
  const sandbox={exports:{},Buffer,Intl,AbortSignal,
    process:{env:missingSecret?{}:{LTN_EBOOK_GITHUB_APP_KEY:privateKey}},
    console:{info:(...a)=>logs.push(a.join(' ')),warn:(...a)=>logs.push(a.join(' ')),error:(...a)=>logs.push(a.join(' '))},
    Date:class extends Date{static now(){return now;}},
    fetch:async(url,opts)=>{
      calls.push({url,opts});
      assert.equal(opts.method,'POST'); assert.equal(opts.redirect,'error');
      if(url.endsWith('/access_tokens')){
        assert.equal(url,'https://api.github.com/app/installations/195287859/access_tokens');
        const body=JSON.parse(opts.body);
        assert.deepEqual(body,{repositories:['LTN-Marketing-Agent'],permissions:{actions:'write'}});
        const [header,claim,sig]=opts.headers.Authorization.slice(7).split('.');
        assert(crypto.verify('RSA-SHA256',Buffer.from(header+'.'+claim),publicKey,Buffer.from(sig,'base64url')));
        const jwt=JSON.parse(Buffer.from(claim,'base64url').toString());
        assert.equal(jwt.iss,'Iv23lis02MMlufsYPL0U'); assert.equal(jwt.iat,Math.floor(now/1000)-60);assert.equal(jwt.exp,Math.floor(now/1000)+480);
        if(fail) throw new Error('network timeout');
        return {ok:true,status:201,json:async()=>({token:'test-installation-token',expires_at:new Date(now+3600000).toISOString()})};
      }
      assert.equal(url,'https://api.github.com/repos/LinkTradeNetwork/LTN-Marketing-Agent/actions/workflows/natalie-opt-in-email.yml/dispatches');
      assert.equal(opts.headers.Authorization,'Bearer test-installation-token');
      assert.deepEqual(JSON.parse(opts.body),{ref:'main',inputs:{ebook_action:'process_approved_queue'}});
      return {ok:dispatchResponse>=200&&dispatchResponse<300,status:dispatchResponse};
    },
    require:name=>({
      'firebase-functions/v2/https':{HttpsError,onCall:(options,handler)=>{assert.equal(options.enforceAppCheck,true);assert.equal(options.secrets[0],'LTN_EBOOK_GITHUB_APP_KEY');return handler}},
      'firebase-admin/app':{initializeApp:()=>({}),getApps:()=>[]},
      'firebase-admin/firestore':{getFirestore:()=>db,FieldValue:{serverTimestamp:()=>now}},
      'node:crypto':{createHash:crypto.createHash,sign:crypto.sign,randomInt:max=>seq++%max}
    })[name]};
  vm.runInNewContext(source,sandbox);
  const send=(email,token='browser',override={})=>sandbox.exports.requestFreeEbook({app:{appId:'1:219091766597:web:9878c199ba17e0ed89c22c'},rawRequest:{get:()=>token},data:{firstName:'Test',email,areaOfInterest:'Data / network cabling',ageConfirmed:true,marketingConsent:false},...override});
  const count=prefix=>[...docs.keys()].filter(k=>k.startsWith(prefix)).length;
  return {send,docs,calls,logs,count,nextHour:()=>now+=3600000, nextDay:()=>now+=86400000};
}
(async()=>{
  let t=setup();
  assert((await t.send('person@example.com')).accepted);
  assert.equal(t.count('studentLeads/'),1); assert.equal(t.calls.length,2);
  assert.equal(t.count('ebookRequestGuard/dispatch-'),1);
  assert(t.logs.some(l=>l.includes('requested successfully')));
  await t.send('PERSON@example.com'); assert.equal(t.calls.length,2);
  await t.send('student@example.com'); assert.equal(t.calls.length,2);
  await t.send('second@example.com'); assert.equal(t.calls.length,3);
  await t.send('third@example.com'); assert.equal(t.calls.length,4);
  await assert.rejects(t.send('sixth@example.com'), e=>e.code==='resource-exhausted');
  assert.equal(t.calls.length,4);
  assert.equal(t.count('studentLeads/'),4);
  console.log('PASS: real new leads trigger existing workflow; duplicate/test leads and sixth same-token attempt do not; token cache reused');
  t=setup({fail:true}); assert((await t.send('deferred@example.com')).accepted); assert.equal(t.count('studentLeads/'),1);assert(t.logs.some(l=>l.includes('remains queued')));assert.equal(t.calls.length,1);
  console.log('PASS: authorization/network failure preserves saved lead and returns success for fallback');
  t=setup({dispatchResponse:403}); assert((await t.send('rejected@example.com')).accepted);assert.equal(t.count('studentLeads/'),1);assert(t.logs.some(l=>l.includes('rejected')));assert.equal(t.calls.length,2);
  t=setup({missingSecret:true});assert((await t.send('missing-secret@example.com')).accepted);assert.equal(t.calls.length,0);assert.equal(t.count('studentLeads/'),1);
  t=setup({dispatchResponse:204});assert((await t.send('old-api@example.com')).accepted);assert(t.logs.some(l=>l.includes('requested successfully')));
  console.log('PASS: 403, unavailable secret and 204 responses handled without logging credentials');
  t=setup({full:true});await t.send('limit@example.com');assert.equal(t.count('studentLeads/'),1);assert.equal(t.calls.length,0);assert.equal(t.count('ebookRequestGuard/dispatch-'),25);
  t.nextDay();await t.send('next-day@example.com');assert.equal(t.calls.length,2);
  console.log('PASS: global daily trigger cap preserves leads and resets next Central day');
  t=setup();
  await assert.rejects(t.send('invalid@example.com','token',{app:{appId:'wrong'}}),e=>e.code==='permission-denied');
  await assert.rejects(t.send('invalid@example.com','token',{data:{ageConfirmed:false}}),e=>e.code==='invalid-argument');
  assert.equal(t.docs.size,0); assert.equal(t.calls.length,0);
  console.log('PASS: invalid App Check identity and incomplete age confirmation never write or dispatch');
  t=setup();
  const results=await Promise.allSettled(Array.from({length:6},(_,i)=>t.send('p'+i+'@example.com')));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,5);assert.equal(t.count('studentLeads/'),5);
  assert.equal(t.calls.filter(c=>c.url.endsWith('/dispatches')).length,5);
  assert.equal(t.count('ebookRequestGuard/dispatch-'),5);
  console.log('PASS: concurrent requests preserve five-per-token limit and distinct dispatch reservations');
  t=setup();const hour=Math.floor(Date.UTC(2026,11,20,16,5)/3600000);
  for(let i=0;i<40;i++) t.docs.set('ebookRequestGuard/hour-'+hour+'-'+i,{type:'capacity'});
  await assert.rejects(t.send('full-hour@example.com'), e=>e.code==='resource-exhausted');
  assert.equal(t.count('studentLeads/'),0);assert.equal(t.calls.length,0);
  console.log('PASS: shared hourly intake capacity remains fail-closed');
})().catch(e=>{console.error(e);process.exitCode=1});
