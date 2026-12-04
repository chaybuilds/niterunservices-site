// Deterministic, bounded production templates. Inputs are user-supplied, never independently verified.
export function produceDeliverable(template,input){
  const need=(ok,msg)=>{if(!ok)throw Error(msg)};
  const text=(v,max=200)=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
  const money=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000000000;
  need(input&&typeof input==="object"&&!Array.isArray(input),"invalid input");
  need(text(input.source,300),"describe the supplied data source");
  need(Array.isArray(input.rows)&&input.rows.length>0&&input.rows.length<=500,"provide 1-500 rows");
  const base={template,classification:"customer_supplied_unverified",source:input.source,qa:{inputRows:input.rows.length,warnings:[]}};
  if(template==="catalog-cleanup"){
    const seen=new Set(),rows=[],exceptions=[];
    for(let i=0;i<input.rows.length;i++){
      const r=input.rows[i]||{},sku=typeof r.sku==="string"?r.sku.trim().toUpperCase():"";
      if(!text(sku,80)||!text(r.name)||!money(r.priceCents)||!["USD","CAD","GBP","EUR"].includes(r.currency)){exceptions.push({row:i+1,reason:"invalid SKU, name, integer price or currency"});continue;}
      if(seen.has(sku)){exceptions.push({row:i+1,reason:"duplicate normalized SKU",sku});continue;}
      seen.add(sku);rows.push({sku,name:r.name.trim().replace(/\s+/g," "),priceCents:r.priceCents,currency:r.currency});
    }
    base.qa.warnings=exceptions;return {...base,qa:{...base.qa,outputRows:rows.length,passed:rows.length>0&&exceptions.length===0},result:{rows,exceptions}};
  }
  if(template==="business-report"){
    const rows=[],seen=new Set();
    for(const r of input.rows){
      need(r&&text(r.period,60)&&money(r.revenueCents)&&money(r.costCents),"invalid period or amount");
      need(!seen.has(r.period),"duplicate period");seen.add(r.period);
      rows.push({period:r.period,revenueCents:r.revenueCents,costCents:r.costCents,contributionCents:r.revenueCents-r.costCents});
    }
    const revenueCents=rows.reduce((a,r)=>a+r.revenueCents,0),costCents=rows.reduce((a,r)=>a+r.costCents,0);
    return {...base,qa:{...base.qa,outputRows:rows.length,passed:true},result:{rows,revenueCents,costCents,contributionCents:revenueCents-costCents,contributionMargin:revenueCents?(revenueCents-costCents)/revenueCents:null}};
  }
  throw Error("unsupported production template");
}
