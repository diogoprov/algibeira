/* eslint-disable */
// ⚠️ DADOS FICTÍCIOS, só para as imagens do README. Fora do projeto e nunca no banco real.
const R=new URL("../packages/",import.meta.url).href;
const s=await import(R+"store/dist/index.js"), c=await import(R+"core/dist/index.js");
const {rmSync}=await import("node:fs"); const path=process.argv[2]; rmSync(path,{force:true});
const db=s.openStore(path), E=(n)=>c.findCategory("expense",n).id, I=(n)=>c.findCategory("income",n).id;
let seed=7; const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647; // semente fixa: imagens reproduzíveis
const vary=(base,p)=>(base*(1+(rnd()*2-1)*p)).toFixed(2), mm=(m)=>String(m).padStart(2,"0");
const put=(cat,m,v)=>s.setManualCell(db,{category:cat,month:`2026-${mm(m)}`,amount:v},true);
for(let m=1;m<=12;m++){
  put(I("Salário"),m,"7200.00"); put(I("Auxílio alimentação"),m,"800.00");
  if([3,6,9].includes(m)) put(I("Extras"),m,vary(900,.3));
  put(E("Aluguel"),m,"1850.00"); put(E("Condomínio"),m,"420.00"); put(E("Energia"),m,vary(190,.25)); put(E("Água"),m,vary(75,.15));
  put(E("Internet"),m,"99.90"); put(E("Plano de Saúde"),m,"480.00"); put(E("Financiamento do carro"),m,"690.00"); put(E("Academia"),m,"109.90");
}
put(I("Férias"),7,"2400.00"); put(I("13º Salário"),11,"3600.00"); put(I("13º Salário"),12,"2900.00"); put(E("IPVA + Seguro Obrigatório + Licenciamento"),1,"1320.00"); put(E("Seguro do carro"),4,"1680.00");
// cartão
const batch=db.prepare("INSERT INTO import_batch (source,file_hash,imported_at,parsed_count,inserted_count,conflict_count) VALUES ('dados fictícios','demo','2026-12-01T00:00:00Z',0,0,0) RETURNING id").get().id;
const buys=[["Supermercado","Mercado Exemplo",360,.2,3],["Hortifruti","Feira Exemplo",60,.3,2],["Combustível","Posto Exemplo",190,.15,2],["Restaurantes","Restaurante Exemplo",95,.4,4],["Streaming","Vídeo Exemplo",44.9,0,1],["Medicamentos","Farmácia Exemplo",85,.5,1],["Uber/Táxi","Corrida Exemplo",27,.4,3],["Vestuário","Loja Exemplo",170,.5,1],["Cursos","Curso Exemplo",129,0,1],["Software e IA","Nuvem Exemplo",19.9,0,1]];
// Meses caros e baratos: é o que dá largura à faixa da projeção.
const swing=[.7,1.2,.6,1.45,.8,1.3,1.6,.7,1.15,.65,1.25,.95]; const txns=[];
for(let m=1;m<=13;m++) for(const [cat,name,base,p,n] of buys) for(let k=0;k<n;k++){
  const pm=m===1?"2025-12":`2026-${mm(m-1)}`; txns.push({account:"Cartão Exemplo",date:`${pm}-${mm(3+Math.floor(rnd()*22))}`,cashDate:m===13?'2027-01-10':`2026-${mm(m)}-10`,amount:c.money(vary(p===0?base:base*(swing[m-1]??.8),p),"BRL"),description:name,categoryId:E(cat),installment:null});}
const buy=(name,cat,m,v,of=1)=>{for(let n=1;n<=of&&m+n-1<=12;n++)txns.push({account:"Cartão Exemplo",date:`2026-${mm(m-1)}-14`,cashDate:`2026-${mm(m+n-1)}-10`,amount:c.money(v,"BRL"),description:name,categoryId:E(cat),installment:of>1?{n,of}:null});};
buy("Passagem Exemplo","Passagens",7,"640.00",3); buy("Hotel Exemplo","Hospedagem",7,"980.00"); buy("Presente Exemplo","Presentes do Mês",12,"320.00"); buy("Dentista Exemplo","Dentista",10,"350.00",2);
const keys=c.dedupeKeys(txns), ins=db.prepare("INSERT INTO txn (account,date,cash_date,amount,currency,description,category_id,user_category_id,installment_n,installment_count,dedupe_key,import_batch_id) VALUES (?,?,?,?,'BRL',?,?,?,?,?,?,?)");
txns.forEach((t,i)=>ins.run(t.account,t.date,t.cashDate,t.amount.amount.toString(),t.description,t.categoryId,t.categoryId,t.installment?.n??null,t.installment?.of??null,keys[i],batch));
// investimentos
const acc={"Corretora Exemplo":[21000,650,[1.1,.7,-.4,1.3,.9,.2,1.5,.6,-.3,1.2,.9,1.0]],"Previdência Exemplo":[14000,300,[.9,.8,.6,1.0,.8,.7,1.0,.9,.6,1.0,.8,.9]],"Reserva Exemplo":[9000,250,[1.1,1.0,1.0,1.1,1.1,1.1,1.2,1.1,1.1,1.1,1.0,1.1]]};
const assets={"Corretora Exemplo":[["Fundo de ações Exemplo","Ações",.45],["Fundo imobiliário Exemplo","Fundos imobiliários",.25],["Título público Exemplo","Renda fixa",.30]],"Previdência Exemplo":[["Plano Exemplo","Previdência",1]],"Reserva Exemplo":[["CDB Exemplo","Renda fixa",1]]};
const classes=[], hold=db.prepare("INSERT INTO holding (account,month,as_of,name,value,currency,import_batch_id) VALUES (?,?,?,?,?,'BRL',?)");
for(const [name,[start,add,ret]] of Object.entries(acc)){
  s.addAccount(db,name,{locked:name.startsWith("Prev"),goals:name.startsWith("Prev")?{2026:"4,00"}:{}}); let b=start;
  ret.forEach((r,i)=>{b=b*(1+r/100)+add; put(`investBalance/Investimentos/${name}`,i+1,b.toFixed(2)); put(`investContribution/Investimentos/${name}`,i+1,add.toFixed(2));
    let left=+b.toFixed(2); assets[name].forEach(([a,,w],j,l)=>{const v=j===l.length-1?left:+(b*w).toFixed(2); left=+(left-v).toFixed(2); hold.run(name,`2026-${mm(i+1)}`,`2026-${mm(i+1)}-28`,a,v.toFixed(2),batch);});});
  s.setAccountReturns(db,name,ret.slice(0,11).map((r,i)=>({month:`2026-${mm(i+1)}`,percent:r.toFixed(2).replace(".",",")})),true);
  for(const [a,cl] of assets[name]) classes.push({account:name,asset:a,className:cl});
}
s.saveAllocation(db,{classes,goals:[["Renda fixa","45"],["Ações","25"],["Fundos imobiliários","10"],["Previdência","20"]].map(([className,percent])=>({className,percent}))});
s.saveDebt(db,c.newDebt("demo",{name:"Financiamento do carro",start:"2025-06-10",first:"2025-07-10",count:36,amount:"690.00",paid:18},"2026-12-29"));
s.setAssetValue(db,"Carro","2026-12-01","48.000,00",true);
const rule=(cat,amount,variable,adjusts=true,to="2028-12")=>({categoryId:cat,from:"2027-01",to,amount,variable,adjusts});
s.saveRules(db,[rule(I("Salário"),"7200.00",false),rule(I("Auxílio alimentação"),"800.00",false),rule(E("Aluguel"),"1850.00",false),rule(E("Condomínio"),"420.00",false),rule(E("Energia"),"190.00",true),rule(E("Água"),"75.00",false),rule(E("Internet"),"99.90",false),rule(E("Plano de Saúde"),"480.00",false),rule(E("Financiamento do carro"),"690.00",false,false,"2028-06"),rule(E("Academia"),"109.90",true),rule(E("Supermercado"),"1080.00",true),rule(E("Hortifruti"),"120.00",true),rule(E("Combustível"),"380.00",true),rule(E("Restaurantes"),"380.00",true),rule(E("Streaming"),"44.90",true),rule(E("Uber/Táxi"),"80.00",true),rule(E("Vestuário"),"170.00",true),rule(E("Cursos"),"129.00",true),rule(E("Software e IA"),"19.90",true),rule(E("Medicamentos"),"85.00",false)]);
s.saveGoals(db,[{target:"",amount:"6800.00"},{target:"Habitação",amount:"3900.00"},{target:"Lazer",amount:"450.00"},{target:"Transporte",amount:"1200.00"}]);

// Faturas e extratos fictícios de setembro a dezembro; a fatura de novembro falta de propósito, para mostrar a lista do que falta.
const cardTotal=(m)=>txns.filter(t=>t.cashDate===`2026-${mm(m)}-10`).reduce((x,t)=>x+Math.round(+t.amount.amount*100),0);
const inv=db.prepare("INSERT INTO invoice (account,due_date,total,import_batch_id) VALUES ('Cartão Exemplo',?,?,?)"); for(const m of [8,9,10,12]) inv.run(`2026-${mm(m)}-10`,(cardTotal(m)/100).toFixed(2),batch);
const days={"Salário":8,"Extras":18,"13º Salário":20,"Aluguel":5,"Condomínio":8,"Energia":12,"Água":15,"Internet":10,"Plano de Saúde":7,"Financiamento do carro":10,"Academia":3};
const nm={"Salário":"Salário Empresa Exemplo","Aluguel":"Pix Imobiliária Exemplo","Condomínio":"Boleto Condomínio Exemplo","Energia":"Débito Energia Exemplo","Água":"Débito Água Exemplo","Internet":"Débito Internet Exemplo","Plano de Saúde":"Boleto Saúde Exemplo","Financiamento do carro":"Parcela Banco Exemplo","Academia":"Débito Academia Exemplo","13º Salário":"13º Empresa Exemplo","Extras":"Pix Cliente Exemplo"};
const cells=s.loadCells(db), line=db.prepare("INSERT INTO statement_line (account,date,amount,description,dedupe_key,import_batch_id) VALUES ('Conta Exemplo',?,?,?,?,?)");
let bal=240000, k=0;
for(const m of [9,10,11,12]){
  db.prepare("INSERT INTO statement (account,holder,from_date,to_date,opening_balance,import_batch_id) VALUES ('Conta Exemplo',NULL,?,?,?,?)").run(`2026-${mm(m)}-01`,m===12?'2026-12-28':`2026-${mm(m)}-${[9,11].includes(m)?30:31}`,(bal/100).toFixed(2),batch);
  const add=(d,cents,t)=>{bal+=cents; line.run(`2026-${mm(m)}-${mm(d)}`,(cents/100).toFixed(2),t,"demo-"+k++,batch)};
  for(const [name,d] of Object.entries(days)){ const inc=["Salário","Extras","13º Salário"].includes(name), id=(inc?I:E)(name);
    const cell=[...cells.values()].find(x=>x.year===2026&&x.month===m&&x.categoryId===id); if(cell) add(d,Math.round(+cell.amount.amount*100)*(inc?1:-1),nm[name]); }
  add(10,-cardTotal(m),"Pagamento de fatura Cartão Exemplo"); add(6,-230000,"Aplicação Corretora Exemplo");
  if(m===12){add(14,-8500,"Pix Pessoa Exemplo"); add(22,-13490,"Débito Oficina Exemplo");}
}
console.log("saldo final",bal/100);
for(const [name,day] of [...Object.entries(days)]) if(!["Extras","13º Salário"].includes(name)) s.saveDueDay(db,{categoryId:(name==="Salário"?I:E)(name),day,account:"Conta Exemplo"});
s.saveTheme(db,"light"); await s.refreshRates(db); // séries públicas do Banco Central
db.close(); console.log("ok",txns.length);
