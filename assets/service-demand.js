// Public service intake. User-provided request, not a booking or a promise of service.
(async function(){
 const form=document.querySelector('[data-demand-form]');if(!form)return;
 const status=form.querySelector('.form-status'),button=form.querySelector('button[type="submit"]');
 try{
 const {normalizeRequest,sourceFromSearch,SERVICE_LABELS}=await import('./growth-intelligence.mjs');
 const qs=new URLSearchParams(location.search),category=qs.get('service');
 if(Object.hasOwn(SERVICE_LABELS,category))form.elements.category.value=category;
 form.elements.source.value=sourceFromSearch(location.search);
 let key=null,fingerprint=null,busy=false,finished=false;
 form.addEventListener('input',()=>{if(finished){finished=false;button.disabled=false;button.textContent='Request service';status.textContent='';status.className='form-status';}});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy||finished)return;
  if(!form.reportValidity())return;
  const d=Object.fromEntries(new FormData(form));d.consent=form.elements.consent.checked;
  try{
   const signature=JSON.stringify(d);if(signature!==fingerprint||!key){key=crypto.randomUUID();fingerprint=signature;}
   const payload=normalizeRequest(d,key);
   busy=true;button.disabled=true;status.className='form-status pending';status.textContent='Submitting your request…';
   const result=await window.NRS.db.rpc('nrs_submit_service_demand',payload);
   if(result!==true)throw Error('Request not confirmed');
   finished=true;status.className='form-status good';status.textContent='Request received. This is not a booking or a charge. Our team will review coverage and contact you if we can help. No response time or availability is guaranteed.';
   const receipt=document.createElement('p');receipt.textContent='Keep this private request receipt code: '+key;
   const link=document.createElement('a');link.href='client/demand/';link.textContent='Open your demand & referral workspace';
   const hint=document.createElement('p');hint.textContent='Use the same confirmed email to link your request. If this was a repeated request, the original receipt may be required. Customer choice is separate; no personal details are shared with businesses here.';
   status.append(receipt,link,hint);
   button.textContent='Request received';key=null;fingerprint=null;form.reset();
  }catch(err){
   status.className='form-status error';status.textContent=err?.code==='54000'?'The request limit was reached. Please contact support.':err?.status===0?'Connection interrupted. Retry this same request.':'We could not confirm the request. Check the fields or try again.';
  }finally{busy=false;button.disabled=finished;}
 });
 }catch{status.className='form-status error';status.textContent='Service requests are temporarily unavailable. Please contact support.';button.disabled=true;}
})();
