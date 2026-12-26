'use strict'
const $ = id => document.getElementById(id)
const tg = window.Telegram?.WebApp
tg?.ready()
tg?.expand()
const key = 'family-plans-v1-' + (tg?.initDataUnsafe?.user?.id || 'local')
const types = ['Все', 'Работа', 'Дом', 'Занятия', 'Мероприятия', 'Задачи', 'Школа', 'Дополнительные занятия']
const colors = ['#5947dc','#117467','#b34b21','#3467c4','#ac397c']
const pad = n => String(n).padStart(2,'0')
const localDate = d => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
const now = () => localDate(new Date())
const asDate = s => new Date(s+'T12:00:00')
const format = (date,options) => asDate(date).toLocaleDateString('ru-RU',options)
const cap = s => s[0].toUpperCase()+s.slice(1)
function occurs(e, date){
  const days = (Date.parse(date)-Date.parse(e.date))/86400000
  return days===0 || (days>0 && e.repeat>0 && days%e.repeat===0)
}
const defaults=['Я','Дима','Костя','Ева']
const eva=4
const extra=id=>id===6||id===7
function migrate(calendar){
  const legacy=['Я','Взрослый','Ребёнок 1','Ребёнок 2']
  if(!calendar.version){
    calendar.names=calendar.names.map((name,i)=>name===legacy[i]?defaults[i]:name)
    calendar.version=2
  }
  return calendar
}
let data = {version:2,names:defaults,events:[]}
let person=0, category=0, selected=now(), editing=null
const inTelegram=!!(tg?.initData && tg.initDataUnsafe?.user?.id)
const cloud=inTelegram && tg.isVersionAtLeast('6.9') && tg.CloudStorage && typeof FamilySync!=='undefined'
  ? FamilySync.storage(tg.CloudStorage):null
let state,blocked=false,busy=false,pending=false,refreshTimer,failures=0
function syncStatus(text,kind=''){
  $('sync').textContent=text
  $('sync').dataset.kind=kind
}
function calendar(records){
  const next=FamilySync.view(records,defaults,occurs)
  if(!validBackup(next))throw Error('format')
  return next
}
function commit(candidate){
  const next=calendar(candidate.records)
  localStorage.setItem(key,JSON.stringify({...next,sync:candidate}))
  state=candidate
  data=next
}
try {
  const local=migrate(JSON.parse(localStorage.getItem(key)) || data)
  if(!validBackup(local))throw Error('format')
  data={version:2,names:local.names,events:local.events}
  if(cloud){
    commit(local.sync || FamilySync.create(data,defaults))
    $('info').textContent='Календарь синхронизируется через Telegram в вашем аккаунте. Нажмите на статус под заголовком, чтобы обновить его вручную.'
  }else if(local.sync){
    state=local.sync
  }
}catch{
  blocked=true
  $('info').textContent='Не удалось открыть хранилище. Данные не перезаписаны.'
}
function save(next){
  if(blocked){alert($('info').textContent);return false}
  try {
    if(state)commit(FamilySync.update(state,data,next))
    else{
      localStorage.setItem(key,JSON.stringify(next))
      data=next
    }
  }catch{alert('Не удалось сохранить данные. Проверьте свободное место и доступ к хранилищу.');return false}
  render()
  if(cloud){
    syncStatus('Синхронизация…','busy')
    syncNow()
  }
  return true
}
async function syncNow(){
  if(!cloud || blocked)return
  clearTimeout(refreshTimer)
  if(busy){pending=true;return}
  if(navigator.onLine===false){
    syncStatus('Нет сети · сохранено на устройстве','warn')
    return
  }
  busy=true
  try{
    const remote=await cloud.pull(state)
    if(remote.keys.includes("family_faces"))loadPhotos()
    // An edit may have been saved while Telegram was returning its data.
    const merged=FamilySync.merge(state.records,remote.records)
    if(merged!==state.records){
      if(document.querySelector('dialog[open]')){
        syncStatus('Обновим после закрытия формы','busy')
        return
      }
      commit({...state,records:merged})
      render()
    }
    const snapshot=state
    await cloud.push(snapshot,remote)
    failures=0
    if(state===snapshot)syncStatus('Синхронизировано','ok')
    else pending=true
  }catch(err){
    failures++
    syncStatus(err.message==='limit'?'Облако заполнено · сохранено здесь':
      err.message==='format'?'Проверьте данные · сохранено здесь':'Сохранено здесь · повторить синхронизацию','warn')
  }finally{
    busy=false
    const delay=pending?150:Math.min(120000,15000*2**Math.min(failures,3))
    pending=false
    if(!document.hidden)refreshTimer=setTimeout(syncNow,delay)
  }
}
function startSync(){
  if(blocked){syncStatus('Хранилище недоступно','warn');return}
  if(!cloud){
    $('sync').disabled=true
    syncStatus(tg?.initData?'Только на устройстве · обновите Telegram':'Только на этом устройстве')
    return
  }
  syncStatus('Синхронизация…','busy')
  $('sync').onclick=()=>{syncStatus('Синхронизация…','busy');syncNow()}
  window.addEventListener('online',syncNow)
  window.addEventListener('offline',()=>syncStatus('Нет сети · сохранено на устройстве','warn'))
  window.addEventListener('pageshow',e=>{if(e.persisted)syncNow()})
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)clearTimeout(refreshTimer)
    else syncNow()
  })
  document.querySelectorAll('dialog').forEach(d=>d.addEventListener('close',()=>{if(!busy)syncNow()}))
  if(tg.isVersionAtLeast('8.0'))tg.onEvent('activated',syncNow)
  syncNow()
}
function element(parent,tag,text,cls=''){
  const node=document.createElement(tag)
  node.className=cls
  node.textContent=text
  parent.append(node)
  return node
}
function button(parent,text,action,cls=''){
  const b=element(parent,'button',text,cls)
  b.onclick=action
  return b
}
function tint(node,id){
  node.style.setProperty('--c',colors[id])
  node.style.setProperty('--t',colors[id]+'18')
}
function people(){return ['Все',...data.names]}
let weekMode = matchMedia('(max-width:819px)').matches
try { weekMode = JSON.parse(localStorage.getItem('plans-week')) ?? weekMode } catch {}
function changeView(week){
  weekMode=week
  try { localStorage.setItem('plans-week',JSON.stringify(week)) } catch {}
  render()
}
$('week').onclick=()=>changeView(true)
$('monthView').onclick=()=>changeView(false)
for(const b of $('quick').children)b.onclick=()=>{$('time').value=b.textContent.includes(':')?b.textContent:''}
if(tg?.initData && tg.isVersionAtLeast('8.0')){
  tg.checkHomeScreenStatus(status=>{ $('shortcut').hidden=!['unknown','missed'].includes(status) })
  $('shortcut').onclick=()=>tg.addToHomeScreen()
}
if(tg?.initData && tg.isVersionAtLeast('6.1')){
  tg.BackButton.onClick(()=>document.querySelector('dialog[open]')?.close())
  for(const d of document.querySelectorAll('dialog')){
    d.addEventListener('close',()=>tg.BackButton.hide())
  }
}
function showSheet(id){
  $(id).showModal()
  $(id).scrollTop=0
  if(tg?.initData && tg.isVersionAtLeast('6.1'))tg.BackButton.show()
}
function profileArt(id){
  if(!id)return '<svg viewBox="0 0 48 48"><path d="M7 23 24 9l17 14-4 1v15H11V24Z" fill="#7055dd"/><path d="M24 33c-3-3-7-5-7-9a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 4-4 6-7 9" fill="white"/></svg>'
  const hair=['','#562f37','#54352d','#b46a36','#773b27'][id]
  const style=['','M6 32Q1 3 24 4q19 0 18 28l3 10H3Z','M9 24Q4 6 19 6L18 3q24-2 21 21Z','M9 23Q3 13 14 9L11 6q14-5 23 1l4-1q6 8 1 17Z','M7 26Q3 5 24 5q20 0 17 21L39 37H9Z'][id]
  const fringe=['','M9 24Q22 21 26 11Q29 19 39 22L37 10L20 7L10 15Z','M10 19Q20 21 29 13L38 20L33 9L15 10Z','M8 22L20 15L17 21L29 15L38 20L33 10H12Z','M8 21Q24 23 25 14Q31 22 40 21L35 11L24 8L11 13Z'][id]
  return `<svg viewBox="0 0 48 48"><path fill="${hair}" d="${style}"/>
  ${id===4?'<g fill="#773b27"><circle cx="7" cy="21" r="6"/><circle cx="41" cy="21" r="6"/></g>':''}
  <path fill="${colors[id]}" d="M5 51Q9 35 24 35Q40 35 43 51"/>
  <rect x="20" y="31" width="8" height="10" rx="4" fill="#f3b185"/>
  <g fill="#ffd1a5"><circle cx="10" cy="26" r="3"/><circle cx="38" cy="26" r="3"/><rect x="10" y="10" width="28" height="28" rx="14"/></g>
  <path fill="${hair}" d="${fringe}"/>
  <g fill="#42272b"><ellipse cx="18" cy="25" rx="1.45" ry="1.9"/><ellipse cx="30" cy="25" rx="1.45" ry="1.9"/></g>
  <path d="M21 31q3 3 6 0" fill="none" stroke="#a34f42" stroke-width="1.45"/>
  <path d="M14 29h2m16 0h2" stroke="#f59b83" stroke-width="2.7"/></svg>`
}
function renderDates(filtered,date,year,month){
  const grid=$('days')
  grid.replaceChildren()
  for(const [id,active] of [['week',weekMode],['monthView',!weekMode]]){
    $(id).classList.toggle('active',active)
    $(id).setAttribute('aria-pressed',active)
  }
  for(const name of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс']) element(grid,'span',name)
  const offset=(new Date(year,month,1).getDay()+6)%7
  if(!weekMode)for(let n=0;n<offset;n++) element(grid,'div','')
  const start=weekMode?date.getDate()-(date.getDay()+6)%7:1
  const end=weekMode?start+6:new Date(year,month+1,0).getDate()
  for(let n=start;n<=end;n++){
    const d=new Date(year,month,n,12)
    if(d.getFullYear()<1900||d.getFullYear()>9999){element(grid,'div','');continue}
    const day=localDate(d)
    const b=button(grid,d.getDate(),()=>{selected=day;render()},day===selected?'active':day===now()?'today':'')
    b.setAttribute('aria-label',format(day,{weekday:'long',day:'numeric',month:'long'}))
    b.setAttribute('aria-pressed',day===selected)
    const dots=element(b,'i','')
    const ids=new Set(filtered.filter(e=>occurs(e,day)).map(e=>e.person))
    for(const id of ids) tint(element(dots,'b',''),id)
  }
}
let swipe
$('days').addEventListener('touchstart',e=>{swipe=e.touches[0]},{passive:true})
$('days').addEventListener('touchend',e=>{
  if(!swipe)return
  const dx=e.changedTouches[0].clientX-swipe.clientX
  const dy=e.changedTouches[0].clientY-swipe.clientY
  if(Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)*1.6)move(dx<0?1:-1)
  swipe=null
},{passive:true})

let portraits=null,photoVersion='',photoBusy=false
const photoCache=key+'-portraits'
function validPhotos(p){
  return Array.isArray(p)&&p.length===4&&p.every(v=>typeof v==='string'&&v.length<16000&&/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v))
}
try{
  const cache=JSON.parse(localStorage.getItem(photoCache))
  if(validPhotos(cache?.photos)){portraits=cache.photos;photoVersion=cache.version}
}catch{}
function photoCall(db,method,...args){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error()),15000)
    db[method](...args,(err,value)=>{
      clearTimeout(timer)
      if(err||value===false)reject(Error())
      else resolve(value)
    })
  })
}
function showPhotos(photos,version){
  if(!validPhotos(photos))throw Error()
  localStorage.setItem(photoCache,JSON.stringify({photos,version}))
  portraits=photos
  photoVersion=version
  render()
}
async function loadPhotos(db=tg?.CloudStorage){
  if(photoBusy)return
  photoBusy=true
  try{
    const version=await photoCall(db,'getItem','family_faces')
    if(!version||version===photoVersion)return
    const [tag,n]=version.split('_')
    if(!/^[a-z0-9]+$/.test(tag)||!Number.isInteger(+n)||+n<1||+n>20)throw Error()
    const keys=Array.from({length:+n},(_,i)=>'faces_'+tag+'_'+i)
    const result=await photoCall(db,'getItems',keys)
    showPhotos(JSON.parse(keys.map(k=>result[k]).join('')),version)
    $('photoStatus').textContent='Фотографии обновлены.'
  }catch{$('photoStatus').textContent='Не удалось получить фотографии. Повторим при синхронизации.'}
  finally{photoBusy=false}
}
async function installPhotos({photos},db){
  if(!validPhotos(photos))throw Error()
  const tag=crypto.getRandomValues(new Uint32Array(2)).join('')
  const parts=JSON.stringify(photos).match(/.{1,3800}/g)
  const version=tag+'_'+parts.length
  if(db){
    for(let i=0;i<parts.length;i++){
      await photoCall(db,'setItem','faces_'+tag+'_'+i,parts[i])
    }
    await photoCall(db,'setItem','family_faces',version)
  }
  showPhotos(photos,version)
}
$('photoPick').onclick=()=>$('photoFile').click()
$('photoFile').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file)return
  while(photoBusy)await new Promise(r=>setTimeout(r,150))
  photoBusy=true
  $('photoPick').disabled=true
  $('photoStatus').textContent='Загружаем портреты…'
  try{
    if(file.size>70000)throw Error()
    await installPhotos(JSON.parse(await file.text()),cloud?tg.CloudStorage:null)
    $('photoStatus').textContent=cloud?'Готово. Фото сохранены в вашем Telegram.':'Готово. Фото сохранены только на этом устройстве.'
  }catch{$('photoStatus').textContent='Не удалось загрузить фото. Проверьте сеть и выберите family-photos.json.'}
  finally{photoBusy=false;$('photoPick').disabled=false}
}

function render(){
  $('profiles').replaceChildren()
  people().forEach((name,id)=>{
    const b=button($('profiles'),name,()=>{person=id;category=0;$('filters').scrollLeft=0;render()},id===person?'active':'')
    tint(b,id)
    b.setAttribute('aria-pressed',id===person)
    const avatar=element(b,'span','','avatar')
    if(id && portraits?.[id-1]){
      avatar.classList.add('photo')
      const img=element(avatar,'img','')
      img.alt=''
      img.src='data:image/jpeg;base64,'+portraits[id-1]
    }else avatar.innerHTML=profileArt(id)
    tint(avatar,id)
    b.prepend(avatar)
  })
  const scroll=$('filters').scrollLeft
  $('filters').replaceChildren()
  if(person!==eva && extra(category) || person===eva && category===3)category=0
  const filters=person===eva?[0,6,7,2,4,5,1]:[0,1,2,3,4,5]
  for(const id of filters){
    button($('filters'),types[id],()=>{category=id;render()},id===category?'active':'')
  }
  $('filters').scrollLeft=scroll
  const filtered=data.events.filter(e=>(!person || !e.person || person===e.person) && (!category || category===e.category || (category===3 && extra(e.category))))
  const date=asDate(selected), year=date.getFullYear(), month=date.getMonth()
  $('month').textContent=cap(format(selected,{month:'long'}))+' '+year
  $('dateTitle').textContent=(selected===now()?'Сегодня, ':cap(format(selected,{weekday:'short'}))+', ')+format(selected,{day:'numeric',month:'long'})
  renderDates(filtered,date,year,month)
  const events=filtered.filter(e=>occurs(e,selected)).sort((a,b)=>a.time.localeCompare(b.time))
  $('count').textContent=events.length?'Готово '+events.filter(e=>e.done.includes(selected)).length+' из '+events.length:''
  const list=$('list')
  list.replaceChildren()
  if(!events.length){
    const blank=element(list,'div','','panel empty')
    blank.append($('art').content.cloneNode(true))
    element(blank,'h2',category?'Записей не найдено':'День свободен')
    element(blank,'small',category?'Выберите другую категорию или добавьте запись.':'Пока планов нет. Можно немного отдохнуть.')
  }
  for(const e of events){
    const done=e.done.includes(selected)
    const row=element(list,'article','',done?'entry done':'entry')
    tint(row,e.person)
    element(row,'time',e.time||'Весь день')
    const edit=button(row,'',()=>openEditor(e),'edit')
    element(edit,'strong',e.title)
    element(edit,'small',[e.person?people()[e.person]:'Вся семья',types[e.category],e.repeat===7?'еженедельно':e.repeat?'ежедневно':''].filter(Boolean).join(' · '))
    if(e.note) element(edit,'small',e.note)
    const check=button(row,'',()=>{
      const dates=done?e.done.filter(d=>d!==selected):[...e.done,selected]
      save({...data,events:data.events.map(item=>item===e?{...e,done:dates}:item)})
    },'check')
    check.setAttribute('aria-label',done?'Снять отметку':'Выполнено')
  }
}
function move(delta){
  const d=asDate(selected)
  if(weekMode)d.setDate(d.getDate()+delta*7)
  else d.setMonth(d.getMonth()+delta,1)
  if(d.getFullYear()<1900||d.getFullYear()>9999)return
  selected=localDate(d)
  render()
}
$('prev').onclick=()=>move(-1)
$('next').onclick=()=>move(1)
$('today').onclick=()=>{selected=now();render()}
$('add').onclick=()=>openEditor()
function setCategories(id){
  const owner=+$('person').value
  const options=owner===eva?[6,7,2,4,5,1]:[1,2,3,4,5]
  // Keep old lessons unclassified until the organizer chooses a category.
  if(owner===eva && editing?.person===eva && editing.category===3)options.push(3)
  $('category').replaceChildren(...options.map(i=>new Option(types[i],i)))
  $('category').value=options.includes(id)?id:owner===eva?6:3
}
$('person').onchange=()=>setCategories(+$('category').value)
function openEditor(e){
  editing=e
  $('heading').textContent=e?'Изменить запись':'Новая запись'
  $('person').replaceChildren(...people().map((name,i)=>new Option(i?name:'Вся семья',i)))
  const values=e||{date:selected,time:'',title:'',note:'',person:person||1,category:category||(person===eva?6:5),repeat:0}
  for(const id of ['title','person','date','time','note','repeat']) $(id).value=values[id]
  setCategories(values.category)
  $('series').hidden=!e?.repeat
  $('remove').hidden=!e
  showSheet('editor')
}
$('eventForm').onsubmit=event=>{
  event.preventDefault()
  const e={title:$('title').value.trim(),date:$('date').value,time:$('time').value,
    person:+$('person').value,category:+$('category').value,repeat:+$('repeat').value,
    note:$('note').value.trim(),done:editing?.done||[]}
  if(editing?.id)e.id=editing.id
  e.done=e.done.filter(d=>occurs(e,d))
  const events=editing?data.events.map(item=>item===editing?e:item):[...data.events,e]
  if(!save({...data,events}))return
  if(!editing||!occurs(e,selected)) selected=e.date
  if(person && e.person)person=e.person
  if(category)category=e.category
  $('editor').close()
  render()
}
$('remove').onclick=()=>{
  if(confirm(editing.repeat?'Удалить всю серию?':'Удалить запись?') &&
    save({...data,events:data.events.filter(item=>item!==editing)})) $('editor').close()
}
$('settings').onclick=()=>{
  $('names').replaceChildren()
  data.names.forEach((name,i)=>{
    const field=element(element($('names'),'label',i?'Член семьи '+(i+1):'Моё имя'),'input','')
    field.value=name
    field.maxLength=24
    field.required=true
    field.pattern='.*\\S.*'
  })
  showSheet('family')
}
$('familyForm').onsubmit=event=>{
  event.preventDefault()
  const names=Array.from($('names').querySelectorAll('input'),input=>input.value.trim())
  if(save({...data,names})) $('family').close()
}
render()

$('backup').onclick=()=>{
  const link=document.createElement('a')
  link.download='family-'+now()+'.json'
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
$('restore').onclick=()=>$('upload').click()
function validBackup(obj){
  const validDate=d=>typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) && d>='1900-01-01' && localDate(asDate(d))===d
  const name=s=>typeof s==='string' && s.trim().length>0
  return Array.isArray(obj?.names) && obj.names.length===4 && obj.names.every(s=>name(s)&&s.length<=24)
    && Array.isArray(obj.events) && obj.events.every(e=>name(e.title) && e.title.length<=100
      && typeof e.note==='string' && e.note.length<=250 && validDate(e.date)
      && typeof e.time==='string' && /^(?:([01]\d|2[0-3]):[0-5]\d)?$/.test(e.time)
      && [0,1,7].includes(e.repeat) && [0,1,2,3,4].includes(e.person)
      && ([1,2,3,4,5].includes(e.category) || (e.person===eva && extra(e.category))) && Array.isArray(e.done) && e.done.every(validDate))
}
$('upload').onchange=async event=>{
  const file=event.target.files[0]
  if(!file)return
  event.target.value=''
  try{
    const copy=JSON.parse(await file.text())
    if(!validBackup(copy))throw Error()
    if(confirm('Заменить текущий календарь данными из копии на всех синхронизированных устройствах? Записей в копии — '+copy.events.length)
      && save(migrate({version:copy.version,names:copy.names,events:copy.events}))) $('family').close()
  }catch{alert('Не удалось прочитать копию календаря.')}
}
startSync()


// Chat links contain a draft in the URL fragment. Never save a draft on open.
function openPlan(encoded){
  if(!encoded || !inTelegram || encoded.length>2500)return
  const raw=atob(encoded.replace(/-/g,'+').replace(/_/g,'/'))
  const plan=JSON.parse(new TextDecoder().decode(Uint8Array.from(raw,c=>c.charCodeAt(0))))
  const draft={title:plan.title||'Запись',date:plan.date,time:plan.time||'',person:plan.person,
    category:plan.category||5,repeat:plan.repeat||0,note:'',done:[]}
  if(!validBackup({names:data.names,events:[draft]}))return
  selected=draft.date
  person=draft.person
  category=0
  render()
  if(plan.action==='add'){
    openEditor()
    $('title').value=plan.title||''
    $('time').value=draft.time
    $('person').value=draft.person||1
    $('repeat').value=draft.repeat
    setCategories(draft.category)
  }
}
try{openPlan(window.planLink)}catch{ /* Ignore incomplete chat links. */ }
