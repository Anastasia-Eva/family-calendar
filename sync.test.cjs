const assert=require('node:assert/strict')
const S=require('./sync.js')
const store=new Map()
let fail=false
const cloud={
 getKeys(cb){cb(null,[...store.keys()])},
 getItems(keys,cb){cb(null,Object.fromEntries(keys.map(k=>[k,store.get(k)])))},
 setItem(k,v,cb){
   assert.ok(k.length<=128 && v.length<=4096)
   if(fail&&!k.slice(7).includes('_'))return cb('offline')
   store.set(k,v);cb(null,true)
 },
 removeItems(keys,cb){keys.forEach(k=>store.delete(k));cb(null,true)}
}
const names=['me','a','b','c']
const lesson={title:'Урок',person:4,date:'2027-01-02',category:6,note:'',time:'09:00',repeat:7,done:[]}
function client(events=[]){
 const db=S.storage(cloud)
 let state=S.create({names,events},names)
 function view(){return S.view(state.records,names,()=>true)}
 function edit(fn){const v=view();fn(v);state=S.update(state,view(),v)}
 async function sync(){const remote=await db.pull(state);state.records=remote.records;await db.push(state,remote)}
 return {view,edit,sync}
}
async function run(){
 const a=client([lesson]),b=client([lesson])
 await a.sync();await b.sync();await a.sync()
 assert.equal(a.view().events.length,1)
 a.edit(v=>v.events[0].title='Танцы')
 b.edit(v=>v.events[0].done.push('2027-01-02'))
 await Promise.all([a.sync(),b.sync()]);await a.sync();await b.sync()
 assert.equal(b.view().events[0].title,'Танцы')
 assert.deepEqual(a.view().events[0].done,['2027-01-02'])
 a.edit(v=>{v.events=[];v.names[1]='Дима'})
 await a.sync();await b.sync()
 assert.deepEqual(b.view().events,[])
 assert.equal(b.view().names[1],'Дима')
 a.edit(v=>{for(let i=0;i<80;i++)v.events.push({...lesson,title:'Дело '+i,note:'🏠'.repeat(100)})})
 fail=true
 await assert.rejects(a.sync())
 fail=false
 await b.sync()
 assert.equal(b.view().events.length,0)
 await a.sync();await b.sync()
 assert.equal(b.view().events.length,80)
 assert.ok(b.view().events.every(e=>e.note==='🏠'.repeat(100)))
 b.edit(v=>v.events.push({...lesson,title:'Без сети'}))
 a.edit(v=>v.events.push({...lesson,title:'С телефона'}))
 await a.sync();await b.sync();await a.sync()
 assert.equal(a.view().events.length,82)
 console.log('PASS: migration, independent edits, deletes, profile, split pages, interrupted transfer, offline merge')
}
run().catch(e=>{console.error(e);process.exitCode=1})
