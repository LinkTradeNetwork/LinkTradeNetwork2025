const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const fields=[
 [
  "firstName",
  "First name"
 ],
 [
  "lastName",
  "Last name"
 ],
 [
  "email",
  "Email address",
  "email"
 ],
 [
  "phone",
  "Phone number (optional)",
  "tel"
 ],
 [
  "city",
  "City"
 ],
 [
  "state",
  "State"
 ],
 [
  "background",
  "Which best describes you?",
  "Exploring a trade|Trade school student|Apprentice|Working in low voltage|Changing careers|Other"
 ],
 [
  "school",
  "School or training organization (optional)"
 ],
 [
  "experience",
  "Low-voltage experience",
  "None|Less than 1 year|1–2 years|3–5 years|Over 5 years"
 ],
 [
  "interest",
  "What interests you most?",
  "Fiber optics|Network cabling / Cat6A|Security cameras and access control|Wireless networks|All areas|Still exploring"
 ],
 [
  "motivation",
  "Why would you like to be selected?",
  600
 ],
 [
  "goal",
  "Where would you like to be in your career one year from now?",
  400
 ],
 [
  "availability",
  "Can you participate in February 2027?",
  "Yes|Depends on the schedule"
 ],
 [
  "source",
  "How did you hear about us?",
  "Facebook|Instagram|TikTok|Google|LinkedIn|Reddit|School or workforce organization|Friend or family|Other"
 ],
 [
  "adult",
  "I am 18 or older.",
  "check"
 ],
 [
  "contact",
  "LinkTradeNetwork may contact me about my application. I understand that applying does not guarantee selection.",
  "check"
 ],
 [
  "updates",
  "Email me about future training and mentorship opportunities (optional).",
  "check"
 ]
];
exports.applyMentorship2027=onCall({enforceAppCheck:true,maxInstances:3},async ({data})=>{
 const invalid=()=>{throw new HttpsError('invalid-argument','Check application fields')};
 if(typeof data?.requestId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(data.requestId))invalid();
 const record={};
 for(const [key,label,type] of fields){
  let v=data[key];
  if(type==='check'){
   if(typeof v!=='boolean'||(key!=='updates'&&!v))invalid();
  }else{
   if(typeof v!=='string'||v.length>(typeof type==='number'?type:200))invalid();
   v=v.trim();
   if(!v&&!['phone','school'].includes(key))invalid();
   if(typeof type==='string'&&type.includes('|')&&!type.split('|').includes(v))invalid();
   if(key==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))invalid();
  }
  record[key]=v;
 }
 // Only deploy after verifying locked rules on the dedicated database.
 const db=getFirestore('ltn-mentorship');
 const ref=db.collection('mentorshipFeb2027').doc(data.requestId);
 await db.runTransaction(async tx=>{
  const existing=await tx.get(ref);
  if(existing.exists){
   if(Object.keys(record).some(k=>existing.get(k)!==record[k]))throw new HttpsError('already-exists','Retry with a new reference');
   return;
  }
  tx.create(ref,{...record,submittedAt:FieldValue.serverTimestamp(),status:'pending',consentVersion:'feb2027-v1'});
 });
 return {saved:true};
});