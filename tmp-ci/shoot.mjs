/* eslint-disable */
// TEMP: fotos da janela com dados fictícios
import {writeFileSync,writeFileSync as w2} from "node:fs"; import {spawn,execFileSync} from "node:child_process";
const [dir,db,out]=process.argv.slice(2), sleep=ms=>new Promise(r=>setTimeout(r,ms));
const app=spawn(dir+"\\FinApp.exe",{env:{...process.env,FINAPP_DB:db,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:"--remote-debugging-port=9334"}});
let t; for(let i=0;i<100&&!t;i++){try{t=(await (await fetch("http://127.0.0.1:9334/json")).json()).find(x=>x.type==="page"&&/127/.test(x.url))}catch{} await sleep(250)}
const ws=new WebSocket(t.webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r); let id=0; const w=new Map(),errs=[]; ws.onmessage=e=>{const m=JSON.parse(e.data); w.get(m.id)?.(m.result); if(m.method==="Runtime.exceptionThrown")errs.push(m.params.exceptionDetails.text); if(m.method==="Log.entryAdded")errs.push(m.params.entry.text)};
const cmd=(method,params={})=>new Promise(r=>{w.set(++id,r);ws.send(JSON.stringify({id,method,params}))});
const js=async x=>(await cmd("Runtime.evaluate",{expression:x,returnByValue:true,userGesture:true})).result?.value;
await cmd("Runtime.enable"); await cmd("Log.enable");
writeFileSync(out+"\\desk.ps1",`param($f) Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save($f)`);
const desk=n=>execFileSync("powershell",["-NoProfile","-ExecutionPolicy","Bypass","-File",out+"\\desk.ps1",out+"\\desk-"+n+".png"]);
await sleep(2000); desk("inicio");
for(const l of ["Início","Lançamentos","Planilha","Planejar","Investimentos","Dívidas","Relatório","Extratos","Importar","Ajustes"]){
  await js(`[...document.querySelectorAll('nav button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(l)})).click(); scrollTo(0,0)`); await sleep(1000);
  writeFileSync(out+"\\"+l.normalize("NFD").replace(/[^a-z]/gi,"")+".png",Buffer.from((await cmd("Page.captureScreenshot",{format:"png"})).data,"base64"));
  console.log(l, JSON.stringify(await js("[innerWidth, document.documentElement.scrollWidth, document.querySelector('[role=alert]')?.innerText ?? '']")));
  if(l==="Importar"){ js("document.querySelector('input[type=file]').click()"); await sleep(3000); desk("arquivo"); execFileSync("powershell",["-NoProfile","-Command","Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.SendKeys]::SendWait('{ESC}')"]); await sleep(1000); desk("arquivo-depois"); }
}
await js(`[...document.querySelectorAll('nav button')].find(b=>b.textContent.trim().startsWith("Relatório")).click()`); await sleep(1000);
js("[...document.querySelectorAll('main button')].find(b=>/imprimir|pdf/i.test(b.innerText)).click()"); await sleep(6000); desk("imprimir");
console.log("erros",errs); execFileSync("taskkill",["/F","/T","/PID",String(app.pid)]); process.exit(0);
