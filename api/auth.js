const {Pool}=require('pg');const crypto=require('crypto');const webpush=require('web-push');
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}});
const hash=(p,s)=>crypto.scryptSync(p,s,32).toString('hex');
async function init(c){await c.query(`CREATE TABLE IF NOT EXISTS te_users(id SERIAL PRIMARY KEY,nome TEXT,login TEXT UNIQUE,senha TEXT,salt TEXT,aprovado BOOLEAN DEFAULT false,admin BOOLEAN DEFAULT false,device TEXT,dados JSONB DEFAULT '{}',criado TIMESTAMP DEFAULT now())`);await c.query('ALTER TABLE te_users ADD COLUMN IF NOT EXISTS expira TIMESTAMP');await c.query('CREATE TABLE IF NOT EXISTS te_config(chave TEXT PRIMARY KEY,valor TEXT)');await c.query('ALTER TABLE te_users ADD COLUMN IF NOT EXISTS push JSONB');await c.query('ALTER TABLE te_users ADD COLUMN IF NOT EXISTS oculto BOOLEAN DEFAULT false');await c.query('ALTER TABLE te_users ALTER COLUMN expira TYPE TIMESTAMP')}
async function vapid(c){let r=await c.query("SELECT valor FROM te_config WHERE chave='vapid'");if(!r.rows.length){const k=webpush.generateVAPIDKeys();await c.query("INSERT INTO te_config VALUES('vapid',$1)",[JSON.stringify(k)]);return k}return JSON.parse(r.rows[0].valor)}
module.exports=async(req,res)=>{
 const c=await pool.connect();
 try{await init(c);const b=req.body||{};const a=b.acao;
  if(a==='vapid'){const k=await vapid(c);return res.json({ok:true,publicKey:k.publicKey});}
  if(a==='cadastrar'){const salt=crypto.randomBytes(8).toString('hex');
   const n=(await c.query('SELECT count(*)::int n FROM te_users')).rows[0].n;
   try{await c.query('INSERT INTO te_users(nome,login,senha,salt,aprovado,admin,device) VALUES($1,$2,$3,$4,$5,$6,$7)',[b.nome,b.login.toLowerCase(),hash(b.senha,salt),salt,n===0,n===0,b.device]);}catch(e){return res.json({ok:false,erro:'Esse login já existe.'})}
   if(n>0){try{const k=await vapid(c);webpush.setVapidDetails('mailto:viniciustricolortyf@gmail.com',k.publicKey,k.privateKey);const adm=await c.query('SELECT push FROM te_users WHERE admin AND push IS NOT NULL');for(const r of adm.rows)await webpush.sendNotification(r.push,JSON.stringify({title:'Tricolor Express',body:b.nome+' pediu autorização de acesso.'}))}catch(e){}}
   return res.json({ok:true,admin:n===0,msg:n===0?'Conta criada. Você é o administrador.':'Cadastro enviado. Aguarde a autorização.'});}
  const u=(await c.query('SELECT * FROM te_users WHERE login=$1',[(b.login||'').toLowerCase()])).rows[0];
  if(!u||hash(b.senha||'',u.salt)!==u.senha)return res.json({ok:false,erro:'Login ou senha errados.'});
  if(a==='entrar'){
   if(u.oculto){await c.query('UPDATE te_users SET oculto=false,aprovado=false WHERE id=$1',[u.id]);try{const k=await vapid(c);webpush.setVapidDetails('mailto:viniciustricolortyf@gmail.com',k.publicKey,k.privateKey);const adm=await c.query('SELECT push FROM te_users WHERE admin AND push IS NOT NULL');for(const r of adm.rows)await webpush.sendNotification(r.push,JSON.stringify({title:'Tricolor Express',body:u.nome+' pediu autorização de acesso novamente.'}))}catch(e){}return res.json({ok:false,erro:'Aguardando autorização do administrador.'});}
   if(u.expira&&new Date(u.expira)<new Date())return res.json({ok:false,erro:'Assinatura vencida. Fale com o administrador.'});
   if(!u.aprovado)return res.json({ok:false,erro:'Aguardando autorização do administrador.'});
   if(u.device&&u.device!==b.device)return res.json({ok:false,erro:'Esse login já está em outro aparelho. Peça ao administrador para liberar.'});
   if(!u.device)await c.query('UPDATE te_users SET device=$1 WHERE id=$2',[b.device,u.id]);
   return res.json({ok:true,nome:u.nome,admin:u.admin,dados:u.dados});}
  if(a==='push'){await c.query('UPDATE te_users SET push=$1 WHERE id=$2',[JSON.stringify(b.sub),u.id]);return res.json({ok:true});}
  if(a==='salvar'){await c.query('UPDATE te_users SET dados=$1 WHERE id=$2',[JSON.stringify(b.dados||{}),u.id]);return res.json({ok:true});}
  if(a==='listar'&&u.admin){const r=await c.query('SELECT id,nome,login,aprovado,admin,expira,device IS NOT NULL AS aparelho FROM te_users WHERE NOT COALESCE(oculto,false) ORDER BY id');return res.json({ok:true,usuarios:r.rows});}
  if(a==='admin'&&u.admin){
   if(b.op==='aprovar')await c.query('UPDATE te_users SET aprovado=true WHERE id=$1',[b.id]);
   if(b.op==='bloquear')await c.query('UPDATE te_users SET aprovado=false WHERE id=$1',[b.id]);
   if(b.op==='meses')await c.query("UPDATE te_users SET aprovado=true,expira=now() + ($2||' months')::interval WHERE id=$1",[b.id,String(b.meses)]);
   if(b.op==='teste')await c.query("UPDATE te_users SET aprovado=true,expira=now() + interval '8 hours' WHERE id=$1",[b.id]);
   if(b.op==='tempo'&&['hours','days','months'].includes(b.unidade)&&+b.valor>0)await c.query('UPDATE te_users SET aprovado=true,expira=now() + ($2||\' \'||$3)::interval WHERE id=$1',[b.id,String(Math.min(+b.valor,3650)),b.unidade]);
   if(b.op==='livre')await c.query('UPDATE te_users SET aprovado=true,expira=NULL WHERE id=$1',[b.id]);
   if(b.op==='excluir')await c.query('UPDATE te_users SET oculto=true,aprovado=false WHERE id=$1 AND NOT admin',[b.id]);
   if(b.op==='aparelho')await c.query('UPDATE te_users SET device=NULL WHERE id=$1',[b.id]);
   return res.json({ok:true});}
  return res.json({ok:false,erro:'Ação inválida.'});
 }catch(e){return res.json({ok:false,erro:'Erro no servidor.'})}finally{c.release()}
};
