"use client";
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, ReceiptText, RefreshCw, Trash2, TrendingUp, Wallet, X } from 'lucide-react';
import AppShell from './AppShell';
import { api, money } from '@/lib/api';
import { useOverview } from '@/lib/overview';
import { useAnalyticsPeriod } from '@/lib/period';

const day=(d:string)=>d.split('-').reverse().join('.');
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent'}).format(new Date());
const num=(v:string)=>Number(String(v).replace(/[^\d,.-]/g,'').replace(',','.'));
type Form={id:string;day:string;category:string;amount:string;note:string};

// Свои расходы бизнеса (зарплата, аренда, съёмка, сервисы) — то, чего Uzum не знает. Прибыль по товарам они не меняют:
// показываем её рядом и отдельно «после своих расходов» (правила — apps/api/src/common/business-expenses.ts).
export default function ExpensesClient(){
 const {query,label}=useAnalyticsPeriod();const {data:overview}=useOverview();
 const [data,setData]=useState<any>(null);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [form,setForm]=useState<Form|null>(null);
 const seq=useRef(0);
 // Период сначала приходит по умолчанию, потом из браузера — ответ старого запроса не должен затереть новый.
 const load=useCallback(async()=>{const id=++seq.current;try{const r=await api(`/business-expenses?${query}`);if(id===seq.current)setData(r)}catch(e:any){if(id===seq.current)setMessage(`Ошибка: ${e.message}`)}},[query]);
 useEffect(()=>{load()},[load]);
 const categories:any[]=data?.categories||[];
 const m=overview?.metrics;const inputsKnown=Boolean(m)&&Number(m.realizedPayoutPendingOrders||0)===0&&Number(m.realizedMissingCostItems||0)===0;
 const profit=Number(m?.profit||0);const total=Number(data?.total||0);const after=profit-total;
 const profitNote=!m?'загрузка…':!inputsKnown?'нет выплаты или себестоимости части выкупов':m.profitKnown===true?'финальный расчёт':'на сейчас — реклама свежих дней уточнится';
 const valid=form&&/^\d{4}-\d{2}-\d{2}$/.test(form.day)&&form.category&&num(form.amount)>0;
 async function save(){if(!form||!valid)return;const amount=num(form.amount);setBusy(true);setMessage('');try{await api(form.id?`/business-expenses/${form.id}`:'/business-expenses',{method:form.id?'PUT':'POST',body:JSON.stringify({day:form.day,category:form.category,amount,note:form.note.trim()||undefined})});const outside=data?.period&&(form.day<data.period.from||form.day>data.period.to);setMessage(`Записано: ${categories.find(c=>c.key===form.category)?.label||'расход'} ${money(amount)} от ${day(form.day)}${outside?'. Дата вне выбранного периода — в списке ниже этой записи не видно':''}`);setForm(null);await load()}catch(e:any){setMessage(`Ошибка: ${e.message}`)}finally{setBusy(false)}}
 async function remove(row:any){if(!confirm(`Удалить расход «${row.label}» ${money(row.amount)} от ${day(row.day)}?`))return;setBusy(true);setMessage('');try{await api(`/business-expenses/${row.id}`,{method:'DELETE'});await load()}catch(e:any){setMessage(`Ошибка: ${e.message}`)}finally{setBusy(false)}}
 return <AppShell title="Профит" subtitle="Расходы, которых нет в данных Uzum" actions={<><button className="primary" onClick={()=>{setMessage('');setForm({id:'',day:today(),category:'',amount:'',note:''})}}><Plus size={16}/>Добавить расход</button><button className="ghost" onClick={load} disabled={busy} title="Обновить"><RefreshCw size={16}/></button></>}>
  {message&&<div className={message.startsWith('Ошибка')?'error-box settings-notice':'success-box settings-notice'}>{message}</div>}
  <div className="supplier-kpis expense-kpis"><div className="debt"><Wallet/><span>СВОИ РАСХОДЫ ЗА ПЕРИОД</span><b>{data?money(total):'…'}</b><small>{data?`${data.count} зап. · ${label}`:''}</small></div><div><ReceiptText/><span>ПРИБЫЛЬ ПО ТОВАРАМ</span><b>{inputsKnown?money(profit):m?'не рассчитана':'…'}</b><small>{profitNote}</small></div><div className={inputsKnown&&data?after>=0?'plus':'minus':''}><TrendingUp/><span>ПОСЛЕ СВОИХ РАСХОДОВ</span><b>{inputsKnown&&data?`${after<0?'− ':''}${money(Math.abs(after))}`:m&&data?'не рассчитана':'…'}</b><small>{inputsKnown&&data?'прибыль по товарам − свои расходы':''}</small></div></div>
  {form&&<section className="panel supplier-form"><div className="panel-head"><div><h2>{form.id?'Изменить расход':'Новый расход'}</h2><p>Расход относится к дню записи: зарплата от 1-го числа попадёт в период, только если 1-е число в него входит.</p></div><button className="ghost icon" onClick={()=>setForm(null)}><X size={16}/></button></div>
   <div className="supplier-fields"><label>Дата<input type="date" value={form.day} onChange={e=>setForm({...form,day:e.target.value})}/></label><label>Категория<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option value="">Выберите…</option>{categories.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select></label><label>Сумма, сум<input inputMode="numeric" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} placeholder="3 500 000" autoFocus/></label><label className="grow">Заметка<input maxLength={300} value={form.note} onChange={e=>setForm({...form,note:e.target.value})} placeholder="например, зарплата упаковщика за ноябрь"/></label></div>
   <div className="supplier-submit">{num(form.amount)>0&&<b>{money(num(form.amount))}</b>}<button className="primary" disabled={busy||!valid} onClick={save}>{form.id?'Сохранить':'Записать'}</button></div>
  </section>}
  {data&&data.byCategory.length>0&&<section className="panel"><div className="panel-head"><div><h2>По категориям</h2><p>Доля каждой статьи в своих расходах периода</p></div></div><div className="expense-cats">{data.byCategory.map((c:any)=><div key={c.key}><span>{c.label}</span><i><em style={{width:`${Math.max(2,c.sharePercent)}%`}}/></i><b>{money(c.amount)}</b><small>{c.sharePercent.toFixed(0)}%</small></div>)}</div></section>}
  {data&&<section className="panel"><div className="panel-head"><div><h2>Записи</h2><p>{label}</p></div></div><div className="supplier-scroll"><table className="supplier-days expense-rows"><thead><tr><th>Дата</th><th>Категория</th><th>Заметка</th><th>Сумма</th><th></th></tr></thead><tbody>{data.rows.map((r:any)=><tr key={r.id}><td><b>{day(r.day)}</b></td><td>{r.label}</td><td className="muted">{r.note||''}</td><td><b>{money(r.amount)}</b></td><td><button className="ghost icon" title="Изменить" disabled={busy} onClick={()=>{setMessage('');setForm({id:r.id,day:r.day,category:categories.some(c=>c.key===r.category)?r.category:'OTHER',amount:String(r.amount),note:r.note||''})}}><Pencil size={14}/></button> <button className="ghost icon" title="Удалить" disabled={busy} onClick={()=>remove(r)}><Trash2 size={14}/></button></td></tr>)}{!data.rows.length&&<tr><td colSpan={5} className="muted">За этот период расходов нет</td></tr>}</tbody></table></div></section>}
  <section className="panel expense-help"><h3>Что сюда вносить</h3><p>Расходы, которых нет в данных Uzum: зарплата, аренда, съёмка и дизайн, сервисы и подписки, расходники, реклама вне Uzum, комиссии банка.</p><h3>Что не вносить</h3><p>Закупку товара, упаковку и доставку поставки, уже заложенные в себестоимость штуки, и налог с оборота — они уже вычтены из прибыли по товарам, иначе посчитаются дважды.</p></section>
 </AppShell>
}
