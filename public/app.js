'use strict';
// A Brothers Catering Service: front end. All prices, logins and payments are decided by the server; this file only shows them.
const SV=[['<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 20h20"/><path d="M4 17h16"/><path d="M5.5 17a6.5 6.5 0 0 1 13 0"/><path d="M12 10.5V8"/><path d="M10.5 8h3"/></svg>','Waiter Service','Professional serving staff for your event.'],['<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12a7 5 0 0 1 14 0"/><path d="M4 12h16v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/><path d="M12 7V5"/></svg>','Buffet Service','Skilled staff for buffet arrangements.'],['<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="15" r="4.5"/><circle cx="15" cy="15" r="4.5"/><path d="M9 6.5 7.5 4h3z"/></svg>','Wedding Service','Serving staff for wedding functions.'],['<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l4-12 8 8z"/><path d="M14 4v2M19 9h2M17 6l1.5-1.5M10 4l1 2"/></svg>','Party Service','Staff for birthdays, family & social events.'],['<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3"/><circle cx="5.5" cy="10" r="2"/><circle cx="18.5" cy="10" r="2"/><path d="M7 20a5 5 0 0 1 10 0z"/><path d="M1.5 18a4 4 0 0 1 4-4M22.5 18a4 4 0 0 0-4-4"/></svg>','Event Assistance','Complete hospitality support.']];
const EV=['Wedding','Reception','Birthday','Family function','Other'];
const S={csrf:'',user:null,guest:false,cfg:{wa:'917904427452',rate:400,advPct:10},sign:false,pay:'online',booking:null,waUrl:'',resetToken:'',next:'',draft:{name:'',phone:'',type:'',date:'',venue:'',guests:'',mo:0,af:0,ni:0,msg:''}};
const $=s=>document.querySelector(s),$$=s=>document.querySelectorAll(s);
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const go=h=>{if(location.hash==='#'+h)route();else location.hash=h};
const mail=v=>/^\S+@\S+\.\S+$/.test(v);
const wa=t=>window.open('https://wa.me/'+S.cfg.wa+'?text='+encodeURIComponent(t),'_blank','noopener');
const loggedIn=()=>!!(S.user||S.guest);
const METHOD={razorpay:'Online (Razorpay)',upi:'UPI QR',cash:'Cash payment',whatsapp:'WhatsApp'};
const PAYSTAT={created:'Not paid yet',awaiting_verification:'Awaiting verification',paid:'Paid',cash_due:'Cash due',whatsapp_pending:'Arranging on WhatsApp',rejected:'Rejected'};
const payText=b=>b.payment?`${METHOD[b.payment.method]||''}: ${PAYSTAT[b.payment.status]||''}`:'Advance not paid yet';
const SVC5=()=>SV.map(s=>`<article class="svi"><div class="ic">${s[0]}</div><h3>${s[1]}</h3><p>${s[2]}</p></article>`).join('');
const NOTICE='<div class="notice"><strong>Our service scope:</strong> We provide serving staff only. We do not provide cooking or food preparation.</div>';
const PETROL_NOTICE='<div class="notice" role="note"><strong>Petrol charge notice:</strong> Petrol amount is extra based on the distance from our base (Vallioor) to your function location.</div>';

async function api(method,path,body,retried){
 const r=await fetch('/api'+path,{method,credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':S.csrf},body:body?JSON.stringify(body):undefined});
 let j={};try{j=await r.json()}catch{}
 if(!r.ok){
  if(r.status===403&&method!=='GET'&&!retried&&/session|security check/i.test(j.error||'')){await init();return api(method,path,body,true)}
  const e=new Error(j.error||'Something went wrong. Please try again.');e.status=r.status;throw e}
 return j}
async function init(){
 const j=await api('GET','/session');
 S.csrf=j.csrf;S.user=j.user;S.guest=j.guest;S.cfg=j.config}

const SUM=b=>`<div class="sum"><dl><dt>${esc(b.type)} · ${esc(b.date)}</dt><dd></dd><dt>Staff: morning ${b.mo}, afternoon ${b.af}, night ${b.ni}</dt><dd></dd><dt>${b.mo+b.af+b.ni} staff × ${inr(S.cfg.rate)}</dt><dd>${inr(b.total)}</dd><dt>Total</dt><dd>${inr(b.total)}</dd><dt class="tot">Advance now (${S.cfg.advPct}%)</dt><dd class="tot">${inr(b.advance)}</dd></dl></div><small>Estimate only. Petrol amount is extra based on distance to your function location; our team confirms availability and the final amount.</small>`;

const R={
login(){const u=S.sign;return `<div class="lg"><div class="lg-art"><img src="${LBG}" alt="A Brothers Catering Service. Traditional Hospitality, Quality Service. Good Food… Good Mood…"><div class="spk" aria-hidden="true">${Array.from({length:18},(_,i)=>`<i style="left:${(i*37+5)%100}%;animation-delay:${(i*.9)%7}s;animation-duration:${6+i%5}s;width:${3+i%4*2}px;height:${3+i%4*2}px"></i>`).join('')}</div></div>
<div class="lg-side"><section class="lc"><div class="orn" aria-hidden="true">❖</div><h2>${u?'Join Us':'Welcome Back!'}</h2><p class="sub">${u?'Create your account':'Login to your account'}</p>
<div class="tabs" role="tablist"><button class="tab" role="tab" aria-selected="${!u}" id="t1">Login</button><button class="tab" role="tab" aria-selected="${u}" id="t2">Sign Up</button></div>
<form id="lf" novalidate>${u?'<label for="nm">Full name</label><input id="nm" autocomplete="name" maxlength="80"><label for="ph">Mobile number (optional)</label><input id="ph" type="tel" inputmode="tel" autocomplete="tel" maxlength="15">':''}
<label for="em">Email address</label><input id="em" type="email" inputmode="email" autocomplete="email" placeholder="Email Address" maxlength="254">
<label for="pw">Password</label><div class="pw"><input id="pw" type="password" autocomplete="${u?'new-password':'current-password'}" placeholder="Password" maxlength="128"><button type="button" id="eye" aria-label="Show password">Show</button></div>
${u?'<small>At least 10 characters, with letters and a number or symbol.</small>':''}
<div class="rb"><label><input type="checkbox" id="rem"> Keep me signed in (30 days, private devices only)</label><a href="#forgot">Forgot Password?</a></div>
<p class="err" id="e" role="alert"></p><button class="btn full" type="submit" id="sb">${u?'Create account':'Login'}</button></form>
<div class="or">OR CONTINUE WITHOUT AN ACCOUNT</div><div class="alts"><button type="button" data-g="upi"><b>▦</b>Scan &amp; Pay<br>(UPI)</button><button type="button" data-g="wa"><b>☏</b>Continue with<br>WhatsApp</button><button type="button" data-g="cash"><b>₹</b>Cash<br>Payment</button></div>
<p class="sub" style="margin:14px 0 0">${u?'Already registered?':'Don’t have an account?'} <a href="#login" id="sw">${u?'Log in':'Create Account'} →</a></p></section>
<p class="lgf">© 2025 A BROTHERS CATERING SERVICE &nbsp;|&nbsp; Serving with Love ♥</p></div></div>`},

forgot(){return `<section class="banner"><p class="eyebrow">ACCOUNT HELP</p><h1>Forgot password</h1><p>We will e-mail you a reset link.</p></section>
<section class="sec mid"><form class="fc" id="ff" novalidate style="max-width:480px;margin:auto"><label for="em">Your e-mail address</label><input id="em" type="email" autocomplete="email" maxlength="254"><p class="err" id="e" role="alert"></p><button class="btn dark full" type="submit">Send reset link</button><p class="sub"><a href="#login">← Back to login</a></p></form></section>`},

reset(){return `<section class="banner"><p class="eyebrow">ACCOUNT HELP</p><h1>Choose a new password</h1></section>
<section class="sec mid"><form class="fc" id="rf2" novalidate style="max-width:480px;margin:auto"><label for="pw">New password</label><input id="pw" type="password" autocomplete="new-password" maxlength="128"><small>At least 10 characters, with letters and a number or symbol.</small><label for="pw2">Repeat new password</label><input id="pw2" type="password" autocomplete="new-password" maxlength="128"><p class="err" id="e" role="alert"></p><button class="btn dark full" type="submit">Save new password</button></form></section>`},
home(){return `<section class="hero"><div class="hl"><div class="hb"><img src="${CREST}" alt=""><div class="hn">A BROTHERS<small>CATERING SERVICE</small></div></div><p class="script" style="margin-top:6px">Traditional Hospitality, Professional Service</p>
<div class="pillo">Serving Staff Only</div><p style="font-weight:700;margin:8px 0">📍 Vallioor, Tamil Nadu</p><a class="btn" href="#booking">Book our serving staff</a></div>
<div class="hr"><img src="${HERO}" alt="Our serving staff attending guests at a wedding feast"></div></section>
<section class="sec cream" style="padding-bottom:22px"><div class="head"><div class="ttl"><span></span><h2>Our Services</h2><span></span></div></div><div class="svl">${SVC5()}</div><p style="text-align:center;margin:14px 0 0"><a class="gl" href="#services">View all services →</a></p></section>
<section class="sec mid"><div class="ha"><div><p class="eyebrow">WELCOME TO A BROTHERS</p><h2 style="font-size:36px;color:var(--gold2)">Service with a traditional touch.</h2><p style="max-width:640px">We provide serving staff for weddings, receptions, parties and family functions in and around Vallioor.</p><a class="btn line" href="#about">Meet the Owner →</a></div><img src="${OWNER}" alt="Owner of A Brothers Catering Service"></div></section>
<section class="sec" style="background:#07391f"><div class="head"><p class="eyebrow">YOUR EXPERIENCE MATTERS</p><h2>Share Your Feedback</h2><p>Have you booked our serving staff? Tell us about your experience.</p></div>
<form class="fc" id="rf" style="max-width:620px;margin:auto"><label for="rn">Your name</label><input id="rn" name="n" required placeholder="Enter your name"><label for="rr">Your rating</label><select id="rr" name="r" required><option value="">Choose a rating</option><option value="5 stars">★★★★★ Excellent</option><option value="4 stars">★★★★ Very good</option><option value="3 stars">★★★ Good</option><option value="2 stars">★★ Fair</option><option value="1 star">★ Needs improvement</option></select>
<label for="rm">Your feedback</label><textarea id="rm" name="m" rows="4" required placeholder="Write about your experience"></textarea><button class="btn dark" type="submit">Send feedback on WhatsApp ↗</button><small>Sent privately to our WhatsApp. Never published automatically.</small></form></section>
<section class="sec cream"><div class="head"><p class="eyebrow">HELPFUL INFORMATION</p><h2>Frequently Asked Questions</h2></div><div class="faq">
<details><summary>Which events do you support?</summary><p>Weddings, receptions, birthdays, family functions and other events.</p></details>
<details><summary>Is my booking confirmed after I submit the form?</summary><p>No. Your request is not confirmed until our team checks availability and confirms with you.</p></details>
<details><summary>Where do you provide your service?</summary><p>We are based in Vallioor, Tamil Nadu. Share your venue with us to check availability.</p></details></div></section>
<section class="sec cream" style="text-align:center;padding-top:10px"><h2 style="color:#0b4224">Planning an event?</h2><p>Tell us what you need and we will help.</p><a class="btn" href="#booking">Book our staff</a></section>`},

about(){return `<section class="banner"><p class="eyebrow">GET TO KNOW US</p><h1>About A Brothers Catering Service</h1><p>Traditional hospitality. Professional serving staff.</p></section>
<section class="sec mid"><div class="ow"><div style="padding:10px;border:2px solid #d9b22a;background:#0a2e1a"><img src="${OWNER}" alt="Owner of A Brothers Catering Service"></div>
<div><p class="eyebrow">THE PERSON BEHIND THE SERVICE</p><h2>Meet the Owner</h2><p class="role">Owner · A Brothers Catering Service</p><p>Welcome to A Brothers Catering Service. We are based in Vallioor, Tamil Nadu, and provide serving staff to support weddings, receptions, parties and family functions.</p><p>Our focus is on courteous guest service and helping your event run smoothly. We look forward to hearing about your occasion.</p>${NOTICE}<a class="btn" href="#booking">Contact our team</a></div></div></section>`},

services(){return `<section class="banner"><p class="eyebrow">WHAT WE DO</p><h1>Our Services</h1><p>Serving staff support for your special occasions.</p></section>
<section class="sec cream"><div class="cards">${SV.map(s=>`<article><div class="ic">${s[0]}</div><h3>${s[1]}</h3><p>${s[2]}</p></article>`).join('')}</div>
<div class="notice" style="max-width:850px;margin:30px auto 0"><strong>Please note:</strong> We provide serving staff only. Cooking and food preparation are not offered. Staff availability and numbers are confirmed based on your event requirements.</div></section>`},

booking(){const d=S.draft;return `<section class="banner"><p class="eyebrow">WE ARE HERE TO HELP</p><h1>Contact &amp; Booking</h1><p>Tell us about your event and serving-staff requirement.</p></section>
<section class="sec mid"><div class="two"><div><h2 style="font-size:34px;color:var(--gold2)">Let’s plan your event</h2><p>Share your event details and we will check availability for Vallioor and nearby areas.</p>
<div class="cd"><b>Location</b><span>Vallioor, Tamil Nadu</span></div><div class="cd"><b>WhatsApp / Phone</b><a href="https://wa.me/${esc(S.cfg.wa)}">+91 79044 27452</a></div><div class="cd"><b>Service</b><span>Professional serving staff only</span></div>
${PETROL_NOTICE}
<a class="btn line" href="https://www.google.com/maps/search/?api=1&query=Vallioor%2C+Tamil+Nadu" target="_blank" rel="noopener">Open map ↗</a></div>
<form class="fc" id="bf" novalidate><h2>Book Our Serving Staff</h2>
<div class="g2"><div><label for="nm">Your name</label><input id="nm" autocomplete="name" maxlength="80" value="${esc(d.name||(S.user&&S.user.name)||'')}"></div><div><label for="ph">Phone number</label><input id="ph" type="tel" inputmode="tel" autocomplete="tel" maxlength="15" value="${esc(d.phone||(S.user&&S.user.phone)||'')}"></div></div>
<label for="ty">Event type</label><select id="ty"><option value="">Choose event</option>${EV.map(t=>`<option ${t===d.type?'selected':''}>${t}</option>`).join('')}</select>
<label for="dt">Event date</label><input id="dt" type="date" value="${esc(d.date)}">
<label for="vn">Event location / venue</label><input id="vn" maxlength="200" value="${esc(d.venue)}" placeholder="Venue and area">
<label for="gs">Approximate guests</label><input id="gs" type="number" min="1" placeholder="e.g. 300" value="${esc(d.guests)}">
<fieldset><legend>Number of serving staff required</legend><div class="g3"><div><label for="mo">Morning</label><input id="mo" type="number" min="0" max="500" value="${d.mo}"></div><div><label for="af">Afternoon</label><input id="af" type="number" min="0" max="500" value="${d.af}"></div><div><label for="ni">Night</label><input id="ni" type="number" min="0" max="500" value="${d.ni}"></div></div><small>Staff needed for each time period.</small></fieldset>
<label for="ms">Additional details</label><textarea id="ms" rows="3" maxlength="500">${esc(d.msg)}</textarea>
<p class="err" id="e" role="alert"></p><button class="btn dark full" type="submit" id="sb">Continue to payment</button><small>This is an enquiry, not a confirmed booking.</small></form></div></section>`},

payment(){
 const b=S.booking,c=S.cfg;
 const opts=[];if(c.razorpay)opts.push(['online','Card / UPI / NetBanking']);if(c.upi)opts.push(['upi','Scan & Pay (UPI QR)']);opts.push(['cash','Cash Payment'],['wa','WhatsApp']);
 let m=S.pay;if(!opts.some(([k])=>k===m))m=S.pay=opts[0][0];
 let body='';
 if(m==='online')body=`<p style="margin:12px 0">Pay <b>${inr(b.advance)}</b> securely with a card, UPI app, net banking or wallet. The payment window is provided by Razorpay: your card or bank details are never seen or stored by our website.</p>`;
 if(m==='upi')body=`<div id="qrbox" class="qrbox"><p>Preparing your payment QR…</p></div>`;
 if(m==='cash')body=`<p style="margin:12px 0">Pay the <b>${inr(b.advance)}</b> advance in cash at our office once our team confirms your booking. Your date is not held until the advance is received.</p>`;
 if(m==='wa')body=`<p style="margin:12px 0">We will open WhatsApp with your booking details (reference <b>${esc(b.ref)}</b>). Our team will agree the advance payment with you in the chat.</p>`;
 const label={online:'Pay '+inr(b.advance)+' securely',cash:'Confirm cash payment',wa:'Continue on WhatsApp'}[m];
 return `<section class="banner"><p class="eyebrow">STEP 2 OF 2</p><h1>Advance Payment</h1><p>Pay a ${c.advPct}% advance to hold your date.</p></section>
<section class="sec mid"><div class="two"><div><h2 style="font-size:30px;color:var(--gold2)">Your request</h2><div class="cream" style="padding:16px">${SUM(b)}<p style="margin:10px 0 0"><b>Reference: ${esc(b.ref)}</b></p></div></div>
<form class="fc" id="pf" novalidate><h2>Choose payment</h2><div class="chips" role="group" aria-label="Payment method">${opts.map(([k,l])=>`<button type="button" class="chip" data-m="${k}" aria-pressed="${k===m}">${l}</button>`).join('')}</div>
${body}${m==='upi'?'':`<p class="err" id="e" role="alert"></p><button class="btn dark full" type="submit" id="sb">${label}</button>`}</form></div></section>`},

done(){const b=S.booking,p=b.payment,st=p&&p.status;
 const head={paid:['Payment received','Your advance of '+inr(b.advance)+' is paid. Thank you!'],awaiting_verification:['Payment submitted','We will check reference '+esc(p&&p.utr)+' against our bank and confirm shortly.'],cash_due:['Request received','Pay the '+inr(b.advance)+' advance in cash at our office to hold your date.'],whatsapp_pending:['Request received','Please send the pre-filled WhatsApp message so our team can agree the advance with you.']}[st]||['Request saved','Choose a payment method to hold your date.'];
 return `<section class="sec mid"><div class="ok"><div class="mark" aria-hidden="true">✓</div><h1>${head[0]}</h1>
<p>${esc(b.name)}, your ${esc(b.type.toLowerCase())} request for ${esc(b.date)} is saved. ${head[1]}</p>
<p><b>Reference: ${esc(b.ref)}</b></p><p><button class="btn" id="sw">${st==='whatsapp_pending'?'Open WhatsApp ↗':'Send details on WhatsApp ↗'}</button> <a class="btn line" href="#account">${S.user?'My bookings':'Back'}</a></p>
<p style="font-size:14px;color:#e5ece5">Sending a request does not confirm a booking. Our team will confirm availability with you.${S.user?'':' You are using a guest session: note your reference, or create an account to find this booking later.'}</p></div></section>`},

account(){return `<section class="banner"><p class="eyebrow">YOUR ACCOUNT</p><h1>My bookings</h1></section><section class="sec mid"><div id="bl" class="bl"><p>Loading…</p></div>${S.user?`<form class="fc" id="cpf" novalidate style="max-width:480px;margin:30px auto 0"><h2>Change password</h2><label for="cp">Current password</label><input id="cp" type="password" autocomplete="current-password" maxlength="128"><label for="np">New password</label><input id="np" type="password" autocomplete="new-password" maxlength="128"><small>At least 10 characters, with letters and a number or symbol. Other devices are signed out.</small><p class="err" id="e" role="alert"></p><button class="btn dark full" type="submit">Change password</button></form>`:''}</section>`},

admin(){return `<section class="banner"><p class="eyebrow">OWNER ONLY</p><h1>Bookings &amp; payments</h1></section><section class="sec mid"><div id="al" class="bl"><p>Loading…</p></div></section>`}
};

function showErr(sel,msg){$$('input,select').forEach(i=>i.removeAttribute('aria-invalid'));const el=sel&&$(sel);if(el){el.setAttribute('aria-invalid','true');el.focus()}$('#e').textContent='! '+msg}
const busy=(on)=>{const b=$('#sb');if(b)b.disabled=on};
const bookingCard=(b,admin)=>{const p=b.payment,pend=p&&['awaiting_verification','cash_due','whatsapp_pending','created'].includes(p.status);
 return `<article class="bk"><div><b>${esc(b.ref)}</b> <span class="st st-${esc(b.status)}">${esc(b.status)}</span></div><div>${esc(b.type)} · ${esc(b.date)} · ${esc(b.venue)}</div><div>${b.mo+b.af+b.ni} staff · total ${inr(b.total)} · advance ${inr(b.advance)}</div><div>${esc(payText(b))}${p&&p.utr?' · UTR '+esc(p.utr):''}</div>${admin?`<div>${esc(b.name)} · ${esc(b.phone)} · ${esc(b.account)}</div>`:''}
 <div class="acts">${admin?`${pend?`<button class="btn" data-pp="${p.id}" data-s="paid">Mark paid</button><button class="btn line" data-pp="${p.id}" data-s="rejected">Reject payment</button>`:''}${b.status!=='confirmed'?`<button class="btn" data-bs="${esc(b.ref)}" data-s="confirmed">Confirm booking</button>`:''}${b.status!=='cancelled'?`<button class="btn line" data-bs="${esc(b.ref)}" data-s="cancelled">Cancel</button>`:''}`:`${b.status!=='cancelled'&&(!p||p.status==='rejected'||p.status==='created')?`<button class="btn" data-pay="${esc(b.ref)}">Pay advance</button>`:''}`}</div></article>`};

const H={
login(){
 $$('.lc>*').forEach((el,i)=>el.style.setProperty('--i',i));
 $('#t1').onclick=()=>{S.sign=false;route()};$('#t2').onclick=()=>{S.sign=true;route()};$('#sw').onclick=e=>{e.preventDefault();S.sign=!S.sign;route()};
 $('#eye').onclick=()=>{const p=$('#pw'),s=p.type==='password';p.type=s?'text':'password';$('#eye').textContent=s?'Hide':'Show'};
 $$('[data-g]').forEach(b=>b.onclick=async()=>{
  const g=b.dataset.g;
  try{await api('POST','/guest');S.guest=!S.user;S.pay=g==='upi'?(S.cfg.upi?'upi':'cash'):g==='wa'?'wa':g;go('booking')}
  catch(err){$('#e').textContent='! '+err.message}});
 $('#lf').onsubmit=async e=>{e.preventDefault();
  const email=$('#em').value.trim(),pw=$('#pw').value;
  if(S.sign&&$('#nm').value.trim().length<2)return showErr('#nm','Enter your full name.');
  if(!mail(email))return showErr('#em','Enter a valid email, like name@example.com.');
  if(!pw)return showErr('#pw','Enter your password.');
  if(S.sign&&pw.length<10)return showErr('#pw','Password must be at least 10 characters.');
  busy(true);
  try{const j=await api('POST',S.sign?'/auth/signup':'/auth/login',{name:S.sign?$('#nm').value:undefined,phone:S.sign?$('#ph').value:undefined,email,password:pw,remember:$('#rem').checked});
   S.csrf=j.csrf;S.user=j.user;S.guest=false;S.sign=false;const n=S.next||'home';S.next='';go(n)}
  catch(err){busy(false);showErr(null,err.message);$('#pw').value=''}}},
forgot(){$('#ff').onsubmit=async e=>{e.preventDefault();const em=$('#em').value.trim();if(!mail(em))return showErr('#em','Enter a valid email.');
 try{const j=await api('POST','/auth/forgot',{email:em});$('#ff').innerHTML=`<p>${esc(j.message)}</p><p class="sub"><a href="#login">← Back to login</a></p>`}catch(err){showErr(null,err.message)}}},
reset(){$('#rf2').onsubmit=async e=>{e.preventDefault();const a=$('#pw').value;if(a!==$('#pw2').value)return showErr('#pw2','The two passwords do not match.');
 try{await api('POST','/auth/reset',{token:S.resetToken,password:a});S.resetToken='';S.user=null;S.guest=false;init().catch(()=>{});$('#rf2').innerHTML='<p>Password changed. Please log in with your new password.</p><p><a class="btn" href="#login">Go to login</a></p>'}catch(err){showErr('#pw',err.message)}}},
home(){$('#rf').onsubmit=e=>{e.preventDefault();wa(['Customer feedback for A Brothers Catering Service','Name: '+$('#rn').value,'Rating: '+$('#rr').value,'Feedback: '+$('#rm').value].join('\n'))}},
booking(){
 const t=new Date();$('#dt').min=new Date(t.getTime()-t.getTimezoneOffset()*6e4).toISOString().slice(0,10);
 $('#bf').onsubmit=async e=>{e.preventDefault();
  const d={name:$('#nm').value.trim(),phone:$('#ph').value,type:$('#ty').value,date:$('#dt').value,venue:$('#vn').value.trim(),guests:$('#gs').value,mo:+$('#mo').value||0,af:+$('#af').value||0,ni:+$('#ni').value||0,msg:$('#ms').value};
  Object.assign(S.draft,d);
  if(d.name.length<2)return showErr('#nm','Enter your name.');
  if(d.phone.replace(/\D/g,'').length<10)return showErr('#ph','Enter a 10-digit phone number.');
  if(!d.type)return showErr('#ty','Choose the event type.');
  if(!d.date)return showErr('#dt','Choose the event date.');
  if(d.venue.length<3)return showErr('#vn','Enter the event venue and area.');
  if(d.mo+d.af+d.ni<1)return showErr('#mo','Enter at least one serving staff member.');
  busy(true);
  try{const j=await api('POST','/bookings',d);S.booking=j.booking;go('payment')}catch(err){busy(false);showErr(null,err.message)}}},
payment(){
 $$('[data-m]').forEach(b=>b.onclick=()=>{S.pay=b.dataset.m;route()});
 const b=S.booking,pf=$('#pf');
 if(S.pay==='upi')return upiPanel();
 pf.onsubmit=async e=>{e.preventDefault();busy(true);
  try{
   if(S.pay==='online')return await razorpayPay();
   const path={cash:'cash',wa:'whatsapp'}[S.pay];
   const j=await api('POST',`/bookings/${b.ref}/pay/${path}`);S.booking=j.booking;S.waUrl=j.wa_url||'';go('done')
  }catch(err){busy(false);showErr(null,err.message)}}},
done(){$('#sw').onclick=()=>{if(S.waUrl)window.open(S.waUrl,'_blank','noopener');else wa(enquiry(S.booking))}},
account(){
 api('GET','/bookings').then(j=>{$('#bl').innerHTML=j.bookings.length?j.bookings.map(b=>bookingCard(b)).join(''):'<p>No bookings yet. <a href="#booking">Book our staff</a></p>';
  $$('[data-pay]').forEach(x=>x.onclick=()=>{S.booking=j.bookings.find(b=>b.ref===x.dataset.pay);go('payment')})}).catch(err=>{$('#bl').textContent=err.message});
 const f=$('#cpf');if(f)f.onsubmit=async e=>{e.preventDefault();
  try{await api('POST','/auth/change-password',{current:$('#cp').value,password:$('#np').value});f.reset();$$('input').forEach(i=>i.removeAttribute('aria-invalid'));$('#e').textContent='✓ Password changed.'}catch(err){showErr(null,err.message)}}},
admin(){
 const load=()=>api('GET','/admin/bookings').then(j=>{$('#al').innerHTML=j.bookings.length?j.bookings.map(b=>bookingCard(b,true)).join(''):'<p>No bookings yet.</p>';
  $$('[data-pp]').forEach(x=>x.onclick=async()=>{x.disabled=true;try{await api('POST',`/admin/payments/${x.dataset.pp}/mark`,{status:x.dataset.s});load()}catch(err){alert(err.message);x.disabled=false}});
  $$('[data-bs]').forEach(x=>x.onclick=async()=>{x.disabled=true;try{await api('POST',`/admin/bookings/${x.dataset.bs}/status`,{status:x.dataset.s});load()}catch(err){alert(err.message);x.disabled=false}})}).catch(err=>{$('#al').textContent=err.message});
 load()}
};

const enquiry=b=>['Hello A Brothers Catering Service, I would like to enquire about serving staff.','Name: '+b.name,'Phone: '+b.phone,'Event: '+b.type,'Date: '+b.date,'Venue / location: '+b.venue,'Approx. guests: '+(b.guests||'Not specified'),'Morning staff: '+b.mo,'Afternoon staff: '+b.af,'Night staff: '+b.ni,'Details: '+(b.msg||'Not specified'),'Advance: '+inr(b.advance),'Booking ref: '+b.ref].join('\n');

// ---- Scan & Pay: QR is built in the browser from the UPI link the server created for this exact booking and amount.
async function upiPanel(){
 const b=S.booking,box=$('#qrbox');
 try{
  const u=await api('POST',`/bookings/${b.ref}/pay/upi`);
  box.innerHTML=`<p style="margin:8px 0">Scan with any UPI app (Google Pay, PhonePe, Paytm, BHIM) and pay <b>${inr(u.amount)}</b>.</p><div class="qr">${QR.toSvg(u.uri,{label:'UPI payment QR code for '+inr(u.amount)})}</div>
  <p class="upid">Pay to: <b>${esc(u.payee)}</b><br>UPI ID: <b>${esc(u.upi_id)}</b><br>Amount: <b>${inr(u.amount)}</b> · Note: <b>Advance ${esc(b.ref)}</b></p>
  <p><a class="btn line" href="${esc(u.uri)}">On a phone? Open UPI app ↗</a></p>
  <label for="utr">After paying, enter the 12-digit UPI reference number (UTR)</label><input id="utr" inputmode="numeric" maxlength="14" autocomplete="off" placeholder="e.g. 412345678901" value="${esc(u.status==='awaiting_verification'?'(submitted)':'')}">
  <p class="err" id="e" role="alert"></p><button class="btn dark full" id="ub" type="button">I have paid: submit reference</button><small>Our team confirms your payment by checking this reference in our bank app. Do not submit a reference unless you actually paid.</small>`;
  $('#ub').onclick=async()=>{const v=$('#utr').value.replace(/\s/g,'');if(!/^\d{12}$/.test(v))return showErr('#utr','Enter the 12-digit reference number from your payment app.');
   $('#ub').disabled=true;try{const j=await api('POST',`/bookings/${b.ref}/pay/upi/utr`,{utr:v});S.booking=j.booking;S.waUrl='';go('done')}catch(err){$('#ub').disabled=false;showErr('#utr',err.message)}}
 }catch(err){box.innerHTML=`<p class="err">! ${esc(err.message)}</p>`}}

// ---- Razorpay Checkout (cards, UPI, net banking, wallets). The server creates the order and verifies the result.
function loadRazorpay(){return new Promise((res,rej)=>{if(window.Razorpay)return res();const s=document.createElement('script');s.src='https://checkout.razorpay.com/v1/checkout.js';s.onload=res;s.onerror=()=>rej(new Error('Could not load the secure payment window. Check your connection.'));document.head.appendChild(s)})}
async function razorpayPay(){
 const b=S.booking;
 const o=await api('POST',`/bookings/${b.ref}/pay/razorpay`);
 await loadRazorpay();
 await new Promise((resolve,reject)=>{
  const rz=new Razorpay({key:o.key,amount:o.amount,currency:o.currency,name:o.name,description:o.description,order_id:o.order_id,prefill:o.prefill,theme:{color:'#bd9a2a'},
   modal:{ondismiss:()=>{busy(false);resolve()}},
   handler:async r=>{try{const j=await api('POST',`/bookings/${b.ref}/pay/razorpay/verify`,r);S.booking=j.booking;S.waUrl='';go('done');resolve()}catch(err){busy(false);showErr(null,err.message);resolve()}}});
  rz.on('payment.failed',r=>{busy(false);showErr(null,(r.error&&r.error.description)||'Payment failed. You were not charged, or the amount will be refunded.')});
  rz.open()})}

// ---- shell
let io;const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
function fx(){if(reduce||!('IntersectionObserver' in window))return;if(io)io.disconnect();
io=new IntersectionObserver(es=>es.forEach(x=>{if(x.isIntersecting){x.target.classList.add('v');io.unobserve(x.target)}}),{threshold:.12,rootMargin:'0px 0px -30px 0px'});
$$('.svi,.cards article,.ha,.ow,.fc,.head,.notice,.faq details,.sum,.cd').forEach((el,i)=>{el.classList.add('rv');el.style.setProperty('--d',(i%5)*85+'ms');io.observe(el)})}

function route(){
 let r=(location.hash||(loggedIn()?'#home':'#login')).slice(1);
 if(r.startsWith('reset=')){S.resetToken=r.slice(6);history.replaceState(null,'','#reset');r='reset'} // token leaves the address bar at once
 if(!R[r])r=loggedIn()?'home':'login';
 if(r==='login'&&S.user)r='home';
 if(['booking','payment','done','account'].includes(r)&&!loggedIn()){S.next=r==='booking'?'booking':'';r='login'}
 if(r==='admin'&&!(S.user&&S.user.role==='admin'))r=loggedIn()?'home':'login';
 if(r==='payment'&&!S.booking)r='booking';
 if(r==='done'&&!S.booking)r='home';
 if(r==='reset'&&!S.resetToken)r='forgot';
 document.body.classList.toggle('nohead',r==='login');
 $('#app').innerHTML=R[r]();$('#hl').src=LOGO;
 $('#auth').textContent=loggedIn()?'Log out':'Log in';
 $('#nacc').hidden=!loggedIn();$('#nadm').hidden=!(S.user&&S.user.role==='admin');
 $$('#nav a').forEach(a=>a.dataset.r===r?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
 $('#nav').classList.remove('open');$('#mb').setAttribute('aria-expanded','false');
 scrollTo(0,0);(H[r]||(()=>{}))();fx();
}
$('#auth').onclick=async e=>{if(!loggedIn())return;e.preventDefault();
 try{await api('POST','/auth/logout')}catch{}
 S.user=null;S.guest=false;S.booking=null;S.waUrl='';S.draft={name:'',phone:'',type:'',date:'',venue:'',guests:'',mo:0,af:0,ni:0,msg:''};
 try{await init()}catch{}
 go('login')};
$('#mb').onclick=()=>{const o=$('#nav').classList.toggle('open');$('#mb').setAttribute('aria-expanded',String(o))};
let tk=false;addEventListener('scroll',()=>{if(tk)return;tk=true;requestAnimationFrame(()=>{const y=scrollY,m=document.documentElement.scrollHeight-innerHeight;$('#bar').style.width=(m>0?y/m*100:0)+'%';$('.header').classList.toggle('sc',y>12);tk=false})},{passive:true});
addEventListener('hashchange',route);
init().catch(()=>{}).finally(route);
