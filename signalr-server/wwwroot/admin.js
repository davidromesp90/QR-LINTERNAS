'use strict';
const $=id=>document.getElementById(id);
const clock=()=>performance.timeOrigin+performance.now();
let token='',offset=0,run=null,busy=false,connected=false,startupPending=false;
let lastPulse=-Infinity;
const status=t=>$('status').textContent=t;
async function api(path,body) {
  const response=await fetch('/api/admin/'+path,{
    method:body===undefined?'GET':'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  if(!response.ok)throw Error(response.status===401?'Clave incorrecta.':'Servidor: '+response.status);
  return response.json();
}
async function sync() {
  let best;
  for(let i=0;i<5;i++){
    const a=clock(),r=await fetch('/api/clock',{cache:'no-store'});
    if(!r.ok)throw Error('No se puede sincronizar el reloj.');
    const {unixMs}=await r.json(),b=clock();
    if(!best||b-a<best.rtt)best={rtt:b-a,offset:unixMs-(a+b)/2};
  }
  offset=best.offset;
}
function controls(){
  $('connect').disabled=!!run||busy;$('key').disabled=!!run||busy;
  $('source').disabled=$('music').disabled=!!run||busy;
  $('start').disabled=!connected||!!run||busy;
  $('manual').disabled=!run||busy;$('stop').disabled=!run;
  $('fileBox').hidden=$('source').value!=='file';
}
async function updateStatus(){
  if(!connected)return;
  try {const s=await api('status');$('ready').textContent=s.ready;}
  catch { if(run)await stop('Conexión perdida. Detección detenida.');connected=false;controls(); }
}
async function connect(){
  if(busy||run)return;
  busy=true;controls();
  token=$('key').value;
  try{const s=await api('status');await sync();$('ready').textContent=s.ready;connected=true;status('Conectado. Prepara la fuente de audio.');}
  catch(e){connected=false;token='';status(e.message);}
  finally{busy=false;controls();}
}
async function sendPulse(s, lead= s.source==='file'?1000:400) {
  if(run!==s||!s.sessionId||s.inflight)return;
  const target=clock()+offset+lead;
  if(target-lastPulse<1850)return;
  lastPulse=target;
  s.inflight=true;
  try{await api('pulse',{sessionId:s.sessionId,startUnixMs:Math.round(target)});}
  catch(e){if(run===s && !e.message.includes('409')){await stop('Fallo al enviar la orden: '+e.message);}}
  finally{s.inflight=false;}
}
function analyse(s){
  if(run!==s)return;
  s.analyser.getByteFrequencyData(s.bins);
  const hz=s.audioCtx.sampleRate/s.analyser.fftSize;
  let bass=0,n=0;
  for(let i=Math.max(1,Math.ceil(45/hz));i<=Math.floor(180/hz)&&i<s.bins.length;i++){bass+=s.bins[i]/255;n++;}
  bass=n?bass/n:0;
  $('level').value=bass;
  // Detectar el ataque de graves respecto al nivel de fondo, no cada frame fuerte.
  const baseline=s.mean;
  s.mean=baseline*.965+bass*.035;
  const attack=bass-s.previous;
  if(clock()-s.warmup>800 && bass>.16 && bass>baseline*1.22 && attack>.035)sendPulse(s);
  s.previous=bass;
  s.frame=requestAnimationFrame(()=>analyse(s));
}
async function start(){
  if(!connected||busy||run)return;
  const source=$('source').value,file=$('music').files[0];
  if(source==='file'&&!file){status('Selecciona un archivo musical.');return;}
  if(!window.isSecureContext){status('Necesitas HTTPS para usar el audio.');return;}
  busy=true;startupPending=true;
  const s={source,mean:0,previous:0,warmup:clock(),inflight:false,sessionId:null};
  run=s;controls();
  try{
    s.audioCtx=new (window.AudioContext||window.webkitAudioContext)();
    await s.audioCtx.resume();
    if(run!==s)return;
    const a=s.analyser=s.audioCtx.createAnalyser();
    a.fftSize=2048;a.smoothingTimeConstant=.15;s.bins=new Uint8Array(a.frequencyBinCount);
    if(source==='live'){
      const stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
      if(run!==s){stream.getTracks().forEach(t=>t.stop());return;}
      s.stream=stream;s.audioCtx.createMediaStreamSource(stream).connect(a);
      // Mantener activo el análisis sin reproducir el micrófono ni causar acoples.
      const silence=s.audioCtx.createGain();silence.gain.value=0;a.connect(silence).connect(s.audioCtx.destination);
    }else{
      s.url=URL.createObjectURL(file);s.audio=new Audio(s.url);
      s.audioCtx.createMediaElementSource(s.audio).connect(a);
      const delay=s.audioCtx.createDelay(2);delay.delayTime.value=1;
      a.connect(delay).connect(s.audioCtx.destination);
      s.audio.addEventListener('ended',()=>setTimeout(()=>{if(run===s)stop('Canción finalizada.');},1000),{once:true});
    }
    const result=await api('start',{});
    if(run!==s){await api('stop',{}).catch(()=>{});return;}
    s.sessionId=result.sessionId;
    if(s.audio)await s.audio.play();
    if(run!==s)return;
    s.warmup=clock();
    status(source==='file'?'Reproduciendo y analizando la canción.':'Escuchando la entrada de audio. Los destellos tendrán un pequeño retraso.');
    analyse(s);
  }catch(e){if(run===s)await stop(e.message||'No se pudo iniciar el audio.');}
  finally{startupPending=false;busy=false;controls();}
}
async function stop(message='Iluminación detenida.'){
  const s=run;if(!s)return;
  busy=true;run=null;controls();
  cancelAnimationFrame(s.frame);
  s.stream?.getTracks().forEach(t=>t.stop());
  if(s.audio){s.audio.pause();s.audio.src='';if(s.url)URL.revokeObjectURL(s.url);}
  try{await s.audioCtx?.close();}catch{}
  try{await api('stop',{});}catch{message+=' No se pudo confirmar la parada remota; los pulsos pendientes caducan automáticamente.';}
  $('level').value=0;status(message);busy=startupPending;controls();
}
$('connect').onclick=connect;$('source').onchange=controls;$('start').onclick=start;
$('manual').onclick=()=>run&&sendPulse(run);$('stop').onclick=()=>stop();
document.addEventListener('visibilitychange',()=>{if(document.hidden&&run)stop('Detenido al salir del panel.');});
setInterval(updateStatus,2000);controls();
