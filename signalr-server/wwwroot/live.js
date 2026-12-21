'use strict';
const $ = id => document.getElementById(id);
const clock = () => performance.timeOrigin + performance.now();
let session = null;
let connection = null;
let sequence = -1;
let lastPulse = -Infinity;
let offset = 0;
const status = s => $('status').textContent = s;
function controls() {
  $('torch').disabled = $('screen').disabled = !!session;
  $('stop').disabled = !session;
}
function clearTimers(s) {
  clearTimeout(s.onTimer); clearTimeout(s.offTimer);
  s.onTimer = s.offTimer = null;
}
function setLight(s, on, expected = s.blackout) {
  if (s.mode === 'screen') {
    if (session === s) $('flash').classList.toggle('on', on);
    return Promise.resolve();
  }
  s.ops = s.ops.catch(()=>{}).then(async () => {
    if (session !== s || !s.track || s.cancelled) return;
    if (on && s.blackout !== expected) return;
    await s.track.applyConstraints({advanced:[{torch:on}]});
    if (session === s && on && s.blackout !== expected) {
      await s.track.applyConstraints({advanced:[{torch:false}]});
    }
  });
  return s.ops;
}
function blackout(s) {
  s.blackout++;
  clearTimers(s);
  setLight(s,false).catch(()=>disarm('No se puede apagar la linterna. Se ha liberado la cámara.'));
}
async function disarm(message='Has dejado de participar.') {
  const s = session;
  if (!s) return;
  session = null; s.cancelled = true;
  clearTimers(s);
  s.stream?.getTracks().forEach(t=>t.stop());
  $('camera').srcObject = null;
  $('flash').hidden = true; $('flash').classList.remove('on');
  s.wake?.release().catch(()=>{});
  if (connection) { const old=connection;connection=null;old.stop().catch(()=>{}); }
  status(message);controls();
}
async function sync(c) {
  let best = null;
  for(let i=0;i<5;i++){
    const a=clock(), remote=await c.invoke('Clock'), b=clock();
    const sample={rtt:b-a, offset:remote-(a+b)/2};
    if(!best||sample.rtt<best.rtt)best=sample;
  }
  offset=best.offset;
}
function pulse(cmd) {
  const s=session;
  if(!s || !s.ready || !Number.isSafeInteger(cmd.sequence) || cmd.sequence<=sequence)return;
  sequence=cmd.sequence;
  if(!Number.isFinite(cmd.startUnixMs) || cmd.durationMs!==400)return;
  const localStart=cmd.startUnixMs-offset, now=clock();
  // No recuperar destellos perdidos ni permitir ráfagas al volver de una pausa.
  if(localStart < now-120 || localStart > now+2500 || localStart-lastPulse<1700)return;
  lastPulse=localStart;
  clearTimers(s);
  const gen=s.blackout;
  s.onTimer=setTimeout(()=>{
    if(session!==s || s.blackout!==gen || clock()>localStart+120)return;
    setLight(s,true,gen).catch(()=>disarm('No se puede controlar el flash. Prueba con la pantalla.'));
  },Math.max(0,localStart-now));
  s.offTimer=setTimeout(()=>{
    if(session===s && s.blackout===gen)blackout(s);
  },Math.max(0,localStart+400-now));
}
async function arm(mode) {
  if(session)return;
  if(!window.signalR){status('Cliente SignalR no disponible. Abre la dirección HTTPS del servidor del evento.');return;}
  if(!window.isSecureContext){status('Abre la web mediante HTTPS.');return;}
  const s={mode,stream:null,track:null,ops:Promise.resolve(),blackout:0,ready:false,cancelled:false};
  session=s;sequence=-1;lastPulse=-Infinity;controls();status('Preparando dispositivo…');
  try{
    if(mode==='torch'){
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:320},height:{ideal:240},frameRate:{ideal:10}}});
      if(session!==s){stream.getTracks().forEach(t=>t.stop());return;}
      s.stream=stream;s.track=stream.getVideoTracks()[0];
      const cap=s.track.getCapabilities?.().torch;
      if(!(cap===true || (Array.isArray(cap)&&cap.includes(true))))throw Error('Flash no compatible. Prueba con la pantalla.');
      await s.track.applyConstraints({advanced:[{torch:false}]});
      if(session!==s)return;
      s.track.addEventListener('ended',()=>{if(session===s)disarm('La cámara se ha desconectado.');},{once:true});
      $('camera').srcObject=stream;$('camera').play().catch(()=>{});
    }
    const c=new signalR.HubConnectionBuilder().withUrl('/showhub').build();
    connection=c;
    c.on('Pulse',pulse);
    c.on('Stop',n=>{if(session===s && Number.isSafeInteger(n)&&n>sequence){sequence=n;blackout(s);}});
    c.onclose(()=>{if(session===s)disarm('Conexión perdida. Pulsa para volver a participar.');});
    await c.start();if(session!==s){await c.stop();return;}
    await sync(c);if(session!==s)return;
    s.ready=true;await c.invoke('Ready');if(session!==s)return;
    if(mode==='screen')$('flash').hidden=false;
    try{const wake=await navigator.wakeLock?.request('screen');if(session===s)s.wake=wake;else wake?.release().catch(()=>{});}catch{}
    if(session===s)status('Conectado. Esperando la música del organizador.');
  }catch(e){if(session===s)await disarm(e.message||'No se ha podido preparar el móvil.');}
}
$('torch').onclick=()=>arm('torch');$('screen').onclick=()=>arm('screen');
$('stop').onclick=$('screenStop').onclick=()=>disarm();
document.addEventListener('visibilitychange',()=>{if(document.hidden)disarm('La iluminación se ha detenido al salir de la página.');});
window.addEventListener('pagehide',()=>disarm());
controls();
