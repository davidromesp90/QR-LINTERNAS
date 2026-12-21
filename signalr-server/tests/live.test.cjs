const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../wwwroot/live.js'),'utf8');
let now=100000,id=0,timers=new Map(),event={},elements={},stopCount=0,changes=[];
function el(name){return elements[name]??={disabled:false,hidden:true,textContent:'',classList:{toggle:(k,on)=>{if(name==='flash')changes.push({now,on})},remove(){}},play:()=>Promise.resolve()};}
const s={handlers:{},on(n,f){this.handlers[n]=f},onclose(f){this.closed=f},start:async()=>{},stop:async()=>{stopCount++},invoke:async m=>m==='Clock'?now+50:undefined};
const track={getCapabilities:()=>({torch:true}),applyConstraints:async c=>changes.push({now,on:c.advanced[0].torch}),addEventListener(){},stop(){stopCount++}};
const stream={getVideoTracks:()=>[track],getTracks:()=>[track]};
const context={document:{getElementById:el,hidden:false,addEventListener:(n,f)=>event[n]=f},window:{signalR:true,isSecureContext:true,addEventListener(){}},navigator:{mediaDevices:{getUserMedia:async()=>stream}},performance:{timeOrigin:0,now:()=>now},signalR:{HubConnectionBuilder:class{withUrl(){return this}build(){return s}}},setTimeout:(fn,delay)=>{timers.set(++id,{at:now+delay,fn});return id},clearTimeout:key=>timers.delete(key),console};
vm.runInNewContext(src,context);
async function flush(){for(let i=0;i<20;i++)await Promise.resolve()}
async function tick(){const [key,t]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];timers.delete(key);now=t.at;t.fn();await flush()}
(async()=>{
 await el('screen').onclick();
 assert.equal(el('flash').hidden,false);
 s.handlers.Pulse({sequence:1,startUnixMs:now+550,durationMs:400});
 await tick();assert.deepEqual(changes.at(-1),{now:100500,on:true});
 await tick();assert.deepEqual(changes.at(-1),{now:100900,on:false});
 // Overly frequent, stale and invalid pulses must not be queued.
 s.handlers.Pulse({sequence:2,startUnixMs:now+650,durationMs:400});assert.equal(timers.size,0);
 s.handlers.Pulse({sequence:1,startUnixMs:now+2500,durationMs:400});assert.equal(timers.size,0);
 s.handlers.Pulse({sequence:3,startUnixMs:now+2500,durationMs:1000});assert.equal(timers.size,0);
 s.handlers.Pulse({sequence:4,startUnixMs:now+2050,durationMs:400});assert.equal(timers.size,2);
 s.handlers.Stop(5);assert.equal(timers.size,0);
 await el('screenStop').onclick();assert.equal(el('flash').hidden,true);
 await el('torch').onclick();assert.equal(el('torch').disabled,true);
 s.handlers.Pulse({sequence:6,startUnixMs:now+550,durationMs:400});await tick();assert.equal(changes.at(-1).on,true);
 await tick();assert.equal(changes.at(-1).on,false);
 event.visibilitychange();await flush();
 s.closed();await flush();assert.equal(el('torch').disabled,false);assert.equal(timers.size,0);
 assert(stopCount>=3);
 console.log('PASS: clock offset, scheduled pulses, rate guard, stop, torch and disconnect');
})().catch(e=>{console.error(e);process.exit(1)});
