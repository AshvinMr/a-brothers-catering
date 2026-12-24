
const $=i=>document.getElementById(i),R=400,boxes=[...document.querySelectorAll('[data-n]')];
function show(){let h=location.hash.slice(1);if(!['home','about','login','book','pay'].includes(h))h='home';if(!user)h='login';else if(h=='login')h='home';document.body.classList.toggle('gate',!user);
document.querySelectorAll('section').forEach(s=>s.classList.toggle('on',s.id==h));document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.hash=='#'+h));scrollTo(0,0);calc()}
const num=b=>Math.max(0,parseInt(b.value)||0),shifts=()=>boxes.filter(num).map(b=>b.dataset.n+' '+num(b)),staff=()=>boxes.reduce((t,b)=>t+num(b),0),base=()=>staff()*R,total=base,rs=n=>'₹'+n.toLocaleString('en-IN');
function calc(){$('tt').textContent=rs(total());$('amt').textContent=total()?rs(total()):'Fill in your booking first';
$('upi').href='upi://pay?pa=ashla1401@okaxis&pn=Ashvin&cu=INR'+(total()?'&am='+total():'')}
const phone=v=>/^[6-9]\d{9}$/.test(v),today=new Date(Date.now()-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,10);$('dt').min=today;
const mail=v=>/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v),strong=v=>v.length>=10&&/[a-z]/i.test(v)&&/[\d\W_]/.test(v);
const ding=new Audio('/notify.mp3');let csrf='',user=null,signup=false;
async function api(path,body){const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)}:{}),j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'Something went wrong.');if(j.csrf)csrf=j.csrf;return j}
function enter(u){user=u;$('pw').value=$('so').value='';if(u){$('bn').value=u.name;$('bp').value=u.phone}location.hash=u?'home':'login';show()}
const load=()=>api('session').then(j=>enter(j.user)).catch(x=>{show();$('e1').textContent=x.message});
const run=(id,err,fn)=>$(id).onclick=async()=>{$(err).textContent='';$(id).disabled=true;try{await fn()}catch(x){$(err).textContent=x.message}$(id).disabled=false};
function tab(u){signup=u;$('lf').classList.toggle('signup',u);$('t1').className=u?'':'on';$('t2').className=u?'on':'';$('in').textContent=u?'Create account':'Login';$('il').textContent=u?'Email address':'Email or phone number';$('e1').textContent='';reset(false)}
const reset=f=>{$('lf').hidden=f;$('rf').hidden=!f;$('step').hidden=true;$('e4').textContent=''};
$('ca').onclick=()=>$('t2').click();$('t1').onclick=()=>tab(false);$('t2').onclick=()=>tab(true);tab(false);$('fg').onclick=()=>reset(true);$('back').onclick=()=>reset(false);
$('eye').onclick=()=>$('pw').type=$('pw').type=='password'?'text':'password';
document.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>$('e1').textContent=b.dataset.m);
run('get','e1',async()=>{const e=$('id').value.trim();if(!mail(e))throw Error('Enter your email address first.');await api('auth/otp',{email:e,purpose:'signup'});$('e1').textContent='OTP sent. Check your email and spam folder.'});
run('in','e1',async()=>{const email=$('id').value.trim(),password=$('pw').value,remember=$('rem').checked;
if(signup){const name=$('sn').value.trim(),p=$('sp').value;if(!name||!phone(p))throw Error('Enter your name and a 10-digit mobile number.');if(!strong(password))throw Error('Password needs 10+ characters with letters and a number.');enter((await api('auth/signup',{name,phone:p,email,password,remember,otp:$('so').value})).user)}
else enter((await api('auth/login',{email,password,remember})).user)});
run('send','e4',async()=>{await api('auth/otp',{email:$('rid').value.trim(),purpose:'reset'});$('step').hidden=false;$('code').textContent='If that email has an account, an OTP has been sent.'});
run('ver','e4',async()=>{await api('auth/reset-otp',{email:$('rid').value.trim(),otp:$('otp').value,password:$('np').value});$('np').value=$('otp').value='';reset(false);$('e1').textContent='Password changed. Log in now.'});
$('out').onclick=async e=>{e.preventDefault();try{await api('auth/logout',{})}catch(x){}await load()};
function valid(){return $('bn').value.trim()&&phone($('bp').value)&&$('dt').value>=today&&$('ar').value.trim()&&staff()&&shifts().length}
$('go').onclick=()=>{if(!valid()){$('e2').textContent='Fill name, mobile, a coming date, area, staff count and staff for at least one shift.';return}$('e2').textContent='';location.hash='pay'};
function finish(method){if(!valid()){location.hash='book';$('e2').textContent='Complete these details first.';return}
const msg=['*New order – A Brothers Catering*','Name: '+$('bn').value,'Mobile: '+$('bp').value,'Date: '+$('dt').value.split('-').reverse().join('-'),'Function: '+($('ft').value||'-'),'Area: '+$('ar').value,'Staff by shift: '+shifts().join(', '),'Total staff: '+staff(),'Staff charge: '+rs(base())+' (₹400 per staff per shift)','Petrol charge: ₹100 per bike (not included in total)','Total: '+rs(total()),'Payment: '+method].join('\n');
$('wa').href='https://wa.me/917904427452?text='+encodeURIComponent(msg);
ding.currentTime=0;ding.play().catch(()=>{});$('od').textContent=msg.split('\n').slice(1).join('\n');const o=$('ov');o.style.display='grid';o.className='';$('om').textContent='Sending your order';$('os').textContent='';$('wa').style.display='none';
const n=d=>num(boxes.find(b=>b.dataset.n==d)||{value:0});
api('order',{name:$('bn').value,phone:$('bp').value,date:$('dt').value,fn:$('ft').value,area:$('ar').value,morning:n('Morning'),afternoon:n('Afternoon'),night:n('Night'),payment:method}).catch(()=>({})).then(r=>{o.className='done';
if(r.whatsapp||r.email){$('om').textContent='Order placed successfully';$('os').textContent='A Brothers has received your order and will contact you to confirm.'}
else{$('om').textContent='Your order details';$('os').textContent='Not sent yet. Tap the button below and press send so A Brothers receives your order.';$('wa').style.display='block';}})}
$('paid').onclick=()=>{const u=$('utr').value;if(!/^\d{12}$/.test(u)){$('e3').textContent='Enter the 12-digit UTR from your UPI app.';return}$('e3').textContent='';finish('UPI, UTR '+u+' (please verify)')};
$('cancel').onclick=()=>{['dt','ft','ar','utr'].forEach(i=>$(i).value='');boxes.forEach(b=>b.value=0);$('e3').textContent='';calc();location.hash='home'};
$('cash').onclick=()=>finish('Cash');
$('cp').onclick=()=>navigator.clipboard.writeText('ashla1401@okaxis').then(()=>$('cp').textContent='UPI ID copied').catch(()=>$('cp').textContent='Press and hold the ID to copy');
$('x').onclick=()=>$('ov').style.display='none';
document.addEventListener('input',calc);addEventListener('hashchange',show);load();
