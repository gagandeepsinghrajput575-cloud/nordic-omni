import {adminSql as db} from './src/lib/db/client'
import {seedDemoWorkspace} from './src/lib/db/mutations'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
async function main(){
if(new URL(process.env.DATABASE_ADMIN_URL!).hostname!=='127.0.0.1')throw Error('local only')
let f='/tmp/ha-demo-id'
let slug=fs.existsSync(f)?fs.readFileSync(f,'utf8'):'heide-film-'+crypto.randomUUID().slice(0,8)
if(!fs.existsSync(f)){
await db`insert into tenants (name,slug,owner_name,owner_phone,owner_email,workspace_type,status,business_hours,pricing_catalog) values ('Heide ApS',${slug},'Demo','+4520111222',${slug+'@example.test'},'demo','active','{}','[]')`
fs.writeFileSync(f,slug)}
await db`with demo as (select id from tenants where slug=${slug} and workspace_type='demo' and name='Heide ApS'), u as (insert into users(email,password_hash,full_name,is_active) select ${slug+'-viewer@example.test'},'not-a-login-hash','Indehaver',false from demo on conflict do nothing returning id) insert into tenant_members(user_id,tenant_id,role) select u.id,demo.id,'owner' from u,demo`
let [a]=await db`select user_id from agency_members where role='admin' limit 1`
let d=await seedDemoWorkspace(a.user_id,{slug})
let r=spawnSync('python3',['/tmp/ha.py'],{cwd:'../loom-engine/video',stdio:'inherit',env:{...process.env,LOOM_SINGLE:'1',HA_SLUG:slug,LOOM_LEAD:d.leadId,LOOM_OFFER_PATH:d.offerPath,LOOM_REVIEW_PATH:d.reviewPath}})
process.exit(r.status||0)}
main().catch(e=>{console.log(e.message.slice(0,130));process.exit(1)})
