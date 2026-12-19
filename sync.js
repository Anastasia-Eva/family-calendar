'use strict'
// A device owns one head. Other devices only read it, so concurrent writes
// from a phone and a computer never replace each other's snapshots.
const FamilySync = (()=>{
  const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(36)).join('')
  const prefix='plans4_'
  const headPattern=/^plans4_([a-z0-9]+)$/
  const pageSize=3500
  function merge(records,other){
    let result=records
    for(const [key,row] of Object.entries(other)){
      if(!/^(n[0-3]|e[a-z0-9]+|c[a-z0-9]+_\d{4}-\d\d-\d\d)$/.test(key) ||
         !Array.isArray(row) || !Number.isSafeInteger(row[0]) || typeof row[1]!=='string')throw Error('format')
      const old=result[key]
      if(!old || row[0]>old[0] || (row[0]===old[0] && row[1]>old[1])){
        if(result===records)result={...records}
        result[key]=row
      }
    }
    return result
  }
  function view(records,names,occurs){
    const events=new Map()
    const result={version:2,names:[...names],events:[]}
    for(const [key,[,,value]] of Object.entries(records)){
      if(key.startsWith('n'))result.names[+key[1]]=value
      if(key.startsWith('e') && value){
        const id=key.slice(1)
        events.set(id,{...value,id,done:[]})
      }
    }
    for(const [key,[,,value]] of Object.entries(records)){
      if(!key.startsWith('c') || !value)continue
      const [id,date]=key.slice(1).split('_')
      const e=events.get(id)
      if(e && occurs(e,date))e.done.push(date)
    }
    result.events=[...events.values()]
    return result
  }
  // Old backups have no IDs. Match identical lessons from two old copies,
  // while keeping intentionally repeated entries in the same copy.
  function legacyId(text){
    let a=5381,b=7
    for(let i=0;i<text.length;i++){
      a=Math.imul(a,33)^text.charCodeAt(i)
      b=Math.imul(b,31)+text.charCodeAt(i)
    }
    return 'old'+(a>>>0).toString(36)+'z'+(b>>>0).toString(36)
  }
  function fields(e){
    const {title,date,time,person,category,repeat,note}=e
    return {title,date,time,person,category,repeat,note}
  }
  function update(state,before,after,initial=false){
    const records={...state.records}
    let stamp=initial?1:Date.now()
    if(!initial)for(const row of Object.values(records))stamp=Math.max(stamp,row[0]+1)
    const put=(key,value)=>{records[key]=[stamp,state.writer,value]}
    after.names.forEach((name,i)=>{if(before.names[i]!==name)put('n'+i,name)})
    const old=new Map(before.events.map(e=>[e.id,e]))
    const used=new Set()
    for(const e of after.events){
      const values=fields(e)
      let id=e.id
      if(typeof id!=='string'|| !/^[a-z0-9]{1,60}$/.test(id)){
        id=initial?legacyId(JSON.stringify(values)):uid()
      }
      if(used.has(id)){
        let n=1
        while(used.has(id+'x'+n))n++
        id+='x'+n
      }
      used.add(id)
      const prev=old.get(id)
      if(!prev || JSON.stringify(fields(prev))!==JSON.stringify(values))put('e'+id,values)
      const was=new Set(prev?.done)
      const now=new Set(e.done)
      for(const date of was)if(!now.has(date))put('c'+id+'_'+date,false)
      for(const date of now)if(!was.has(date))put('c'+id+'_'+date,true)
    }
    for(const id of old.keys())if(!used.has(id))put('e'+id,null)
    return {...state,records}
  }
  function create(calendar,defaults){
    return update({writer:uid(),records:{}},{names:defaults,events:[]},calendar,true)
  }
  function storage(cloud){
    const cache=new Map()
    function call(method,...args){
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('timeout')),12000)
        cloud[method](...args,(err,value)=>{
          clearTimeout(timer)
          if(err || value===false)reject(Error('telegram'))
          else resolve(value)
        })
      })
    }
    async function read(keys){
      const result={}
      for(let i=0;i<keys.length;i+=40){
        const batch=keys.slice(i,i+40)
        const values=await call('getItems',batch)
        for(const k of batch){
          if(!values?.[k])throw Error('retry')
          result[k]=values[k]
        }
      }
      return result
    }
    async function pull(state){
      const keys=await call('getKeys')
      const heads=await read(keys.filter(k=>headPattern.test(k)))
      let records=state.records
      for(const [key,raw] of Object.entries(heads)){
        const writer=key.slice(prefix.length)
        const head=JSON.parse(raw)
        if(head.pages){
          if(!Array.isArray(head.pages) || !head.pages.every(p=>/^[a-z0-9]+$/.test(p)))throw Error('format')
          const parts=head.pages.map(id=>key+'_'+id)
          const block=await read(parts.filter(p=>!cache.has(p)))
          for(const [p,value] of Object.entries(block))cache.set(p,value)
          head.rows=JSON.parse(parts.map(p=>cache.get(p)).join(''))
        }
        if(!Array.isArray(head.rows))throw Error('format')
        const remote={}
        for(const [id,stamp,value] of head.rows)remote[id]=[stamp,writer,value]
        records=merge(records,remote)
      }
      return {records,heads,keys}
    }
    async function push(state,{heads,keys}){
      const key=prefix+state.writer
      const rows=Object.entries(state.records).filter(([,row])=>row[1]===state.writer)
        .map(([id,[stamp,,value]])=>[id,stamp,value])
      if(!rows.length && !heads[key])return
      const previous=JSON.parse(heads[key]||'{}')
      let raw=JSON.stringify({rows})
      const keep=new Set()
      if(raw.length>pageSize){
        const text=JSON.stringify(rows)
        const pages=[]
        for(let i=0;i<text.length;){
          let end=Math.min(i+pageSize,text.length)
          if(/[\uD800-\uDBFF]/.test(text[end-1]))end--
          const chunk=text.slice(i,end)
          let id=previous.pages?.[pages.length]
          if(!id || cache.get(key+'_'+id)!==chunk){
            id=uid()
            const pageKey=key+'_'+id
            if(keys.length+1>=1024)throw Error('limit')
            await call('setItem',pageKey,chunk)
            keys.push(pageKey)
            cache.set(pageKey,chunk)
          }
          pages.push(id)
          keep.add(key+'_'+id)
          i=end
        }
        raw=JSON.stringify({pages})
      }
      if(raw.length>4096 || (!heads[key] && keys.length>=1024))throw Error('limit')
      // Commit only after every new page is present. A failed transfer
      // leaves the previous snapshot readable and local changes intact.
      if(heads[key]!==raw)await call('setItem',key,raw)
      const obsolete=keys.filter(k=>k.startsWith(key+'_')&&!keep.has(k))
      for(let i=0;i<obsolete.length;i+=40){
        const batch=obsolete.slice(i,i+40)
        await call('removeItems',batch)
        for(const k of batch)cache.delete(k)
      }
    }
    return {pull,push}
  }
  return {create,view,merge,update,storage}
})()
if(typeof module!=='undefined')module.exports=FamilySync

