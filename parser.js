// Samjha Hisaab: deterministic, explainable prototype parser.
// Important: this is a constrained phrase parser, not a general multilingual speech model.
const NUMBER_WORDS = {
  one:1, ek:1, two:2, do:2, don:2, three:3, teen:3, char:4, chaar:4,
  paanch:5, panch:5, six:6, chhe:6, seven:7, saat:7, eight:8, aath:8,
  nine:9, nau:9, ten:10, daha:10, bees:20, vis:20, pachas:50, sau:100,
  shambhar:100, hundred:100, hazaar:1000, hazar:1000, thousand:1000,
  dedh:1.5, dhai:2.5, pandhra:15, pachas:50
};
function parseIndianAmount(text) {
  const lower = String(text || '').toLowerCase();
  const numeric = [...lower.matchAll(/(?:₹|rs\.?\s*)?(\d{1,3}(?:,\d{2,3})+|\d+)/g)]
    .map(m => Number(m[1].replace(/,/g,'')))
    .find(n => Number.isFinite(n) && n > 0);
  if (numeric) return numeric;
  if (/\bdedh\s*(?:hazaar|hazar|thousand)\b/.test(lower)) return 1500;
  if (/\bdhai\s*(?:hazaar|hazar|thousand)\b/.test(lower)) return 2500;
  const tokens = lower.replace(/[^a-z0-9\s]/g,' ').split(/\s+/).filter(Boolean);
  let total = 0, current = 0;
  for (const token of tokens) {
    const value = NUMBER_WORDS[token];
    if (value === undefined) continue;
    if (value === 100 || value === 1000) {
      current = (current || 1) * value;
      total += current; current = 0;
    } else current += value;
  }
  total += current;
  return total >= 50 ? total : 0;
}
function parseRelativeDate(text, baseDate = new Date()) {
  const lower = String(text || '').toLowerCase();
  const date = new Date(baseDate);
  let relativeLabel = 'Today';
  if (/\b(parso|parva|day before yesterday|munnaal|monna|monne|mininjaannu)\b/.test(lower) || lower.includes('परसों') || lower.includes('परवा')) {
    date.setDate(date.getDate()-2); relativeLabel='Day before yesterday';
  } else if (/\b(kal|yesterday|netru|ninna|ninne|innale)\b/.test(lower) || lower.includes('कल') || lower.includes('काल')) {
    date.setDate(date.getDate()-1); relativeLabel='Yesterday';
  }
  const isoDate = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  return { isoDate, relativeLabel };
}
function detectWorkerName(text, workers=[]) {
  const normalized = String(text || '').toLocaleLowerCase();
  return workers.find(worker => {
    const aliases=[worker.name,...(worker.aliases||[])].filter(Boolean).map(value=>String(value).trim().toLocaleLowerCase());
    return aliases.some(alias => {
      const escaped=alias.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      return new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${escaped}($|[^\\p{L}\\p{M}\\p{N}])`,'u').test(normalized);
    });
  }) || null;
}
function buildReadBacks(worker, actions, relativeLabel) {
  const day = {
    en: relativeLabel.toLowerCase(),
    hi: relativeLabel==='Yesterday'?'कल':relativeLabel==='Day before yesterday'?'परसों':'आज',
    mr: relativeLabel==='Yesterday'?'काल':relativeLabel==='Day before yesterday'?'परवा':'आज',
    ta: relativeLabel==='Yesterday'?'நேற்று':relativeLabel==='Day before yesterday'?'முன்தினம்':'இன்று',
    te: relativeLabel==='Yesterday'?'నిన్న':relativeLabel==='Day before yesterday'?'మొన్న':'ఈరోజు',
    kn: relativeLabel==='Yesterday'?'ನಿನ್ನೆ':relativeLabel==='Day before yesterday'?'ಮೊನ್ನೆ':'ಇಂದು',
    ml: relativeLabel==='Yesterday'?'ഇന്നലെ':relativeLabel==='Day before yesterday'?'മിനിഞ്ഞാന്ന്':'ഇന്ന്'
  };
  const summaries = {
    en: actions.map(a=>a.amount?`₹${a.amount} ${a.type.toLowerCase()}`:`${a.days} day ${a.shiftDetail.toLowerCase()} (${day.en})`).join(' and '),
    hi: actions.map(a=>a.amount?`₹${a.amount} ${a.type==='ADVANCE'?'एडवांस':'बोनस'}`:`${day.hi} की ${a.days} दिन की छुट्टी`).join(' और '),
    mr: actions.map(a=>a.amount?`₹${a.amount} ${a.type==='ADVANCE'?'उचल':'बक्षीस'}`:`${day.mr}ची ${a.days} दिवसांची सुट्टी`).join(' आणि '),
    ta: actions.map(a=>a.amount?`₹${a.amount} ${a.type==='ADVANCE'?'முன்பணம்':'போனஸ்'}`:`${day.ta} ${a.days} நாள் விடுப்பு`).join(' மற்றும் '),
    te: actions.map(a=>a.amount?`₹${a.amount} ${a.type==='ADVANCE'?'అడ్వాన్స్':'బోనస్'}`:`${day.te} ${a.days} రోజు సెలవు`).join(' మరియు '),
    kn: actions.map(a=>a.amount?`₹${a.amount} ${a.type==='ADVANCE'?'ಮುಂಗಡ':'ಬೋನಸ್'}`:`${day.kn} ${a.days} ದಿನ ರಜೆ`).join(' ಮತ್ತು '),
    ml: actions.map(a=>a.amount?`₹${a.amount} ${a.type==='ADVANCE'?'അഡ്വാൻസ്':'ബോണസ്'}`:`${day.ml} ${a.days} ദിവസത്തെ അവധി`).join(' കൂടാതെ ')
  };
  return {
    'en-IN': `${worker.name}: recorded ${summaries.en}. Is this correct? Say yes or no.`,
    'hi-IN': `${worker.name} जी, दर्ज किया गया: ${summaries.hi}। क्या यह सही है? हाँ या ना बोलें।`,
    'mr-IN': `${worker.name} ताई, नोंदवले आहे: ${summaries.mr}. हे बरोबर आहे का? हो किंवा नाही बोला.`,
    'ta-IN': `${worker.name}, பதிவு செய்யப்பட்டது: ${summaries.ta}. சரியா? ஆம் அல்லது இல்லை என்று சொல்லவும்.`,
    'te-IN': `${worker.name} గారు, నమోదు చేయబడింది: ${summaries.te}. ఇది సరైనదేనా? అవును లేదా కాదు చెప్పండి.`,
    'kn-IN': `${worker.name} ಅವರೇ, ದಾಖಲಿಸಲಾಗಿದೆ: ${summaries.kn}. ಸರಿಯೇ? ಹೌದು ಅಥವಾ ಇಲ್ಲ ಎಂದು ಹೇಳಿ.`,
    'ml-IN': `${worker.name}, രേഖപ്പെടുത്തി: ${summaries.ml}. ശരിയാണോ? അതെ അല്ലെങ്കിൽ അല്ല എന്ന് പറയുക.`
  };
}
function parseUtterance(rawText, workers=[], baseDate=new Date()) {
  const text=String(rawText||'').trim();
  if (!text) return {ok:false,error:'Please speak or type an entry first.'};
  const worker=detectWorkerName(text,workers);
  if (!worker) return {ok:false,error:`I could not identify the worker. Please say one registered name: ${workers.map(w=>w.name).join(', ')}.`};
  const lower=text.toLowerCase();
  if (/(^|\s)kal($|\s)/i.test(text) || text.includes('कल')) return {ok:false,error:'“Kal” can mean yesterday or tomorrow. Please say “yesterday” or provide an exact date.'};
  const {isoDate,relativeLabel}=parseRelativeDate(text,baseDate);
  const amount=parseIndianAmount(text);
  const hasMorning=/\b(subah|sakali|morning|kaalai|kalai|udayam|belagge|raavile)\b/.test(lower);
  const hasEvening=/\b(shaam|sandhyakali|evening|maalai|sayantram|sanje|vaikunneram)\b/.test(lower);
  const absentWords=/\b(chhutti|chutti|sutti|nahi aayi|nahi aaya|absent|leave|off|missed|vidumurai|selavu|seluvu|raja|avakaasha|avakasham|varala|raledu|barlilla|vannilla)\b/.test(lower)||['छुट्टी','छुट्टि','गैरहाजिर','नहीं आया','नहीं आई','अनुपस्थित','सुट्टी','रजा','आली नाही','आला नाही'].some(term=>lower.includes(term));
  const workedWords=/\b(aayi|aaya|aali|came|worked|vandha|vachindi|bandru|vannu)\b/.test(lower);
  const split=(hasMorning&&hasEvening)||((hasMorning||hasEvening)&&workedWords&&/\b(nahi|not|illa|ledu)\b/.test(lower));
  const half=/\b(half\s*day|aadha din|ardha divas|arai naal|ardha roju|ardha dina|ara divasam)\b/.test(lower)||split;
  const bonus=/\b(bonus|bakshish|extra|diwali|tip|inam)\b/.test(lower)||['बोनस','बक्षीस'].some(term=>lower.includes(term));
  const advance=/\b(advance|udhaar|udhar|peshgi)\b/.test(lower)||['उचल','एडवांस','अग्रिम','अॅडव्हान्स'].some(term=>lower.includes(term));
  const actions=[];
  if (half) actions.push({type:'HALF_LEAVE',days:0.5,shiftDetail:split?(hasMorning?'Evening shift missed':'Morning shift missed'):'Half-day leave',amount:0});
  else if (absentWords) actions.push({type:'FULL_LEAVE',days:1,shiftDetail:'Full-day leave',amount:0});
  if (amount>0 && bonus) actions.push({type:'BONUS',days:0,shiftDetail:'Bonus',amount});
  else if (amount>0 && advance) actions.push({type:'ADVANCE',days:0,shiftDetail:'Salary advance',amount});
  if (!actions.length) return {ok:false,error:'I understood the worker, but not the event. Try: “Sunita took leave yesterday” or “Sunita received 1500 advance”.'};
  if (amount>0 && !bonus && !advance) return {ok:false,error:'I found an amount but could not tell whether it is an advance or bonus. Please say “advance” or “bonus”.'};
  return {ok:true,workerId:worker.id,workerName:worker.name,preferredLang:worker.preferredLang,isoDate,relativeLabel,rawText:text,actions,readBacks:buildReadBacks(worker,actions,relativeLabel)};
}
function parseConfirmationReply(replyText) {
  const lower=String(replyText||'').toLocaleLowerCase().trim();
  const tokens=new Set(lower.match(/[\p{L}\p{M}\p{N}]+/gu)||[]);
  const yes=['yes','yeah','ok','okay','confirm','haan','ha','ho','hoy','barobar','theek','sahi','aam','aama','avunu','howdu','haudu','athe','sheri','हो','हाँ','हां','होय','बरोबर','ஆம்','అవును','ಹೌದು','അതെ'];
  const no=['no','nope','dispute','nahi','nai','na','chook','galat','illai','illa','ledu','kaadu','alla','नहीं','नही','नाही','चूक','गलत','இல்லை','కాదు','ಇಲ್ಲ','അല്ല'];
  if(no.some(word=>tokens.has(word)))return 'DISPUTED';
  if(yes.some(word=>tokens.has(word)))return 'CONFIRMED';
  return 'UNKNOWN';
}
function calculatePayroll(worker, entries=[], period=new Date().toISOString().slice(0,7)) {
  const periodEntries=entries.filter(e=>e.workerId===worker.id && e.isoDate.slice(0,7)===period && e.status==='CONFIRMED');
  let leaveDays=0,advances=0,bonuses=0;
  for(const entry of periodEntries) for(const action of entry.actions) {
    if(action.type==='FULL_LEAVE'||action.type==='HALF_LEAVE') leaveDays+=action.days;
    else if(action.type==='ADVANCE') advances+=action.amount;
    else if(action.type==='BONUS') bonuses+=action.amount;
  }
  const paidLeavesAllowed=Number.isFinite(worker.paidLeavesPerMonth)?worker.paidLeavesPerMonth:2;
  const dailyRate=worker.monthlySalary/30;
  const chargeableLeaveDays=Math.max(0,leaveDays-paidLeavesAllowed);
  const leaveDeduction=Math.round(chargeableLeaveDays*dailyRate);
  const netPayable=worker.monthlySalary-leaveDeduction-advances+bonuses;
  return {workerId:worker.id,workerName:worker.name,role:worker.role,period,monthlySalary:worker.monthlySalary,paidLeavesAllowed,totalLeaveDays:leaveDays,chargeableLeaveDays,leaveDeduction,advances,bonuses,netPayable,confirmedCount:periodEntries.length,pendingCount:entries.filter(e=>e.workerId===worker.id&&e.isoDate.slice(0,7)===period&&e.status==='PENDING').length};
}
module.exports={parseIndianAmount,parseRelativeDate,parseUtterance,parseConfirmationReply,calculatePayroll,detectWorkerName};
