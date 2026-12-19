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
try { data = migrate(JSON.parse(localStorage.getItem(key)) || data) }
catch { $('info').textContent='Хранилище недоступно. Проверьте настройки браузера.' }
function save(next){
  try { localStorage.setItem(key,JSON.stringify(next)) }
  catch { alert('Не удалось сохранить данные. Проверьте свободное место и доступ к хранилищу.'); return false }
  data=next
  render()
  return true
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
function render(){
  $('profiles').replaceChildren()
  people().forEach((name,id)=>{
    const b=button($('profiles'),name,()=>{person=id;render()},id===person?'active':'')
    const avatar=element(b,'span',id?Array.from(name)[0].toUpperCase():'✦','avatar')
    tint(avatar,id)
    b.prepend(avatar)
  })
  $('filters').replaceChildren()
  if(person!==eva && extra(category) || person===eva && category===3)category=0
  const filters=person===eva?[0,6,7,2,4,5,1]:[0,1,2,3,4,5]
  for(const id of filters){
    button($('filters'),types[id],()=>{category=id;render()},id===category?'active':'')
  }
  const filtered=data.events.filter(e=>(!person || !e.person || person===e.person) && (!category || category===e.category || (category===3 && extra(e.category))))
  const date=asDate(selected), year=date.getFullYear(), month=date.getMonth()
  $('month').textContent=cap(format(selected,{month:'long'}))+' '+year
  $('dateTitle').textContent=cap(format(selected,{weekday:'short',day:'numeric',month:'long'}))
  const grid=$('days')
  grid.replaceChildren()
  for(const name of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс']) element(grid,'span',name)
  for(let n=0;n<(new Date(year,month,1).getDay()+6)%7;n++) element(grid,'div','')
  for(let n=1;n<=new Date(year,month+1,0).getDate();n++){
    const day=localDate(new Date(year,month,n))
    const b=button(grid,n,()=>{selected=day;render()},day===selected?'active':day===now()?'today':'')
    const dots=element(b,'i','')
    const ids=new Set(filtered.filter(e=>occurs(e,day)).map(e=>e.person))
    for(const id of ids) tint(element(dots,'b',''),id)
  }
  const events=filtered.filter(e=>occurs(e,selected)).sort((a,b)=>a.time.localeCompare(b.time))
  const list=$('list')
  list.replaceChildren()
  if(!events.length){
    const blank=element(list,'div','','panel empty')
    element(blank,'h2','Нет записей')
    element(blank,'small',category||person?'Попробуйте другой фильтр или добавьте запись.':'Добавьте задачу, занятие или мероприятие.')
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
    const check=button(row,done?'✓':'',()=>{
      const dates=done?e.done.filter(d=>d!==selected):[...e.done,selected]
      save({...data,events:data.events.map(item=>item===e?{...e,done:dates}:item)})
    },'check')
    check.setAttribute('aria-label',done?'Снять отметку':'Выполнено')
  }
}
function move(delta){
  const d=asDate(selected)
  d.setMonth(d.getMonth()+delta,1)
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
  $('editor').showModal()
}
$('eventForm').onsubmit=event=>{
  event.preventDefault()
  const e={title:$('title').value.trim(),date:$('date').value,time:$('time').value,
    person:+$('person').value,category:+$('category').value,repeat:+$('repeat').value,
    note:$('note').value.trim(),done:editing?.done||[]}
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
  $('family').showModal()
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
    if(confirm('Заменить текущий календарь данными из копии? Записей в копии — '+copy.events.length)
      && save(migrate(copy))) $('family').close()
  }catch{alert('Не удалось прочитать копию календаря.')}
}
