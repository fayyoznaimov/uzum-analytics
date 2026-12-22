"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Landmark, TrendingUp, WalletCards } from 'lucide-react';
import AppShell from './AppShell';
import { MetricCard, Status } from './UI';
import { api, compact, money } from '@/lib/api';
import { useOverview } from '@/lib/overview';

function dayLabel(value:string){return new Date(`${value}T12:00:00+05:00`).toLocaleDateString('ru-RU',{day:'2-digit',month:'short'});}
function pointLabel(value:string){return /^\d{4}-\d{2}-\d{2}$/.test(value)?dayLabel(value):value;}
const MONTHS=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
function monthLabel(month:string){const [year,mon]=month.split('-').map(Number);return `${MONTHS[mon-1]||month} ${year}`;}
const signed=(value:number)=>`${value<0?'− ':''}${money(Math.abs(value))}`;
// Календарные месяцы: прибыль по товарам, свои расходы бизнеса и остаток. От выбранного в шапке периода не зависит.
function MonthsTable(){
 const [span,setSpan]=useState<6|12>(6);const [res,setRes]=useState<any>(null);const [busy,setBusy]=useState(true);const [err,setErr]=useState('');const seq=useRef(0);
 const load=useCallback(async()=>{const id=++seq.current;setBusy(true);setErr('');try{const r=await api(`/dashboard/monthly?months=${span}`);if(id===seq.current)setRes(r)}catch(e:any){if(id===seq.current)setErr(e?.message||'Не удалось посчитать месяцы')}finally{if(id===seq.current)setBusy(false)}},[span]);
 useEffect(()=>{void load()},[load]);
 useEffect(()=>{const handler=()=>{void load()};window.addEventListener('ua:overview-refresh',handler);return()=>window.removeEventListener('ua:overview-refresh',handler)},[load]);
 const rows:any[]=res?.rows||[];const anyOwn=rows.some(r=>r.ownExpenses>0);
 return <section className="panel"><div className="panel-head month-head"><div><h2>По месяцам</h2><p>Прибыль по товарам, свои расходы бизнеса и остаток по календарным месяцам. От периода в шапке не зависит; идущий месяц — по сегодня.</p></div><div className="month-span">{([6,12] as const).map(n=><button key={n} className={span===n?'active':''} onClick={()=>setSpan(n)}>{n} мес.</button>)}<a href="/expenses">{anyOwn?'Свои расходы →':'Внести свои расходы →'}</a></div></div>
  {err?<div className="month-state"><span>{err}</span><button className="ghost" onClick={()=>void load()}>Повторить</button></div>:!res?<div className="month-state"><span>Считаем прибыль по месяцам — первый раз это занимает до полуминуты…</span></div>:
  <div className="supplier-scroll"><table className={`supplier-days month-rows${busy?' stale':''}`}><thead><tr><th>Месяц</th><th>Выкуплено</th><th>Прибыль по товарам</th><th>Свои расходы</th><th>После своих расходов</th></tr></thead><tbody>{rows.map(r=>{const cats:any[]=r.ownByCategory||[];return <tr key={r.month}>
   <td><b>{monthLabel(r.month)}</b>{r.current&&<small>идёт · по {dayLabel(r.to)}</small>}</td>
   <td><b>{money(r.revenue)}</b><small>{r.units} шт.</small></td>
   <td>{r.profit===null?<span className="muted">не рассчитана</span>:<><b className={r.profit<0?'minus':''}>{signed(r.profit)}</b><small>{r.revenue>0?`${(r.profit/r.revenue*100).toFixed(1)}% выручки`:''}{r.profitFinal?'':`${r.revenue>0?' · ':''}на сейчас`}</small></>}</td>
   <td>{r.ownExpenses>0?<><b>− {money(r.ownExpenses)}</b><small>{cats.slice(0,2).map(c=>`${c.label} ${compact(c.amount)}`).join(' · ')}{cats.length>2?` · ещё ${cats.length-2}`:''}</small></>:<span className="muted">не внесены</span>}</td>
   <td>{r.afterOwn===null?<span className="muted">—</span>:<><b className={r.afterOwn<0?'minus':'plus'}>{signed(r.afterOwn)}</b>{!r.profitFinal&&<small>на сейчас</small>}</>}</td>
  </tr>})}{!rows.length&&<tr><td colSpan={5} className="muted">Данных по месяцам пока нет</td></tr>}</tbody></table></div>}
 </section>
}
export default function MonthlyClient(){
 const {data,loading,error}=useOverview();
 const m=data?.metrics||{};const chart=data?.chart||[];
 const profitKnown=m.profitKnown===true;
 const advertisingRevenue=Number(m.revenue??0);const advertisingEffectivePercent=Number(data?.advertising?.effectivePercent??(advertisingRevenue>0?Number(data?.advertising?.totalExpense??m.advertisingExpense??0)/advertisingRevenue*100:0));const advertisingMayBeIncomplete=Boolean(data?.advertising?.freshExpenseMayBeIncomplete||data?.advertising?.orderBoostExpensePending||data?.advertising?.topExpensePending);
 const best=useMemo(()=>[...(data?.profitDays||[])].sort((a:any,b:any)=>(b.orderedRevenue||0)-(a.orderedRevenue||0)).slice(0,5),[data]);
 return <AppShell title="Профит">
 <MonthsTable/>
 {loading?<div className="loading">Собираем отчёт…</div>:error?<div className="error-box settings-notice">{error}</div>:<>
  <div className="metrics-grid"><MetricCard label="ОПЛАЧЕННЫЕ ПРОДАЖИ" value={money(m.revenue||0)} change={data?.comparison?.deltas?.revenue}/><MetricCard label="К ВЫПЛАТЕ" value={money(m.payout||0)} change={data?.comparison?.deltas?.payout} tone="green"/><MetricCard label={profitKnown?'ЧИСТАЯ ПРИБЫЛЬ':'ПРИБЫЛЬ НЕ РАССЧИТАНА'} value={profitKnown?money(m.profit||0):'—'} tone={profitKnown?'cyan':'orange'}/><MetricCard label="УЧТЕННЫЕ РАСХОДЫ" value={money(Math.abs(m.expenses||0))} tone="red"/><MetricCard label="ВЫКУПЫ" value={String(m.paidOrders||0)} tone="orange"/><MetricCard label="СРЕДНИЙ ЧЕК" value={money(m.paidOrders?m.revenue/m.paidOrders:0)} tone="blue"/></div>
  <section className="panel monthly-hero"><div className="monthly-hero-card"><CalendarDays/><span>КАЛЕНДАРЬ ПЕРИОДА</span><b>{chart.length} дней/точек</b><small>детализация меняется автоматически: час, день, неделя, месяц</small></div><div className="monthly-hero-card"><WalletCards/><span>КОРЗИНА ВЫВОДА</span><b>{money(data?.payoutForecast?.summary?.basketNext7||0)}</b><small>попадёт в корзину за 7 дней</small></div><div className="monthly-hero-card"><Landmark/><span>ВЫПЛАТЫ UZUM</span><b>{money(data?.payoutForecast?.summary?.next7Days||0)}</b><small>по выбранному графику</small></div><div className="monthly-hero-card"><TrendingUp/><span>{profitKnown?'ЧИСТАЯ МАРЖА':'МАРЖА НЕ РАССЧИТАНА'}</span><b>{profitKnown&&m.revenue?((m.profit||0)/m.revenue*100).toFixed(1)+'%':'—'}</b><small>{profitKnown?`реклама: фактический ДРР ${advertisingEffectivePercent.toFixed(1)}%; налог ${Number(data?.financialSettings?.taxPercent??0)}%`:`Нет полного набора выплат, себестоимости или финальных рекламных списаний${advertisingMayBeIncomplete?' за свежий период':''}; ноль не подставляется.`}</small></div></section>
  <section className="panel"><div className="panel-head"><div><h2>Календарь продаж</h2><p>Быстрый визуальный контроль сильных и слабых периодов.</p></div><Status tone="green">период</Status></div><div className="calendar-bars">{chart.length?chart.map((d:any,index:number)=>{const key=String(d.date||d.label||index);return <div key={key} title={`${pointLabel(key)} — ${money(d.revenue||0)}`}><span style={{height:`${Math.max(8,Math.min(100,((d.revenue||0)/Math.max(1,...chart.map((x:any)=>x.revenue||0))*100)))}%`}}/><small>{pointLabel(key)}</small></div>}):<div className="payout-empty">Нет данных за период.</div>}</div></section>
  <section className="panel"><div className="panel-head"><div><h2>Лучшие дни</h2><p>Дни с максимальной выручкой фактических выкупов. Прибыль скрыта для дней с неполными исходными данными.</p></div><Status tone="blue">top</Status></div><div className="modern-table"><div className="modern-row head"><span>Дата</span><span>Выручка</span><span>К выплате</span><span>Прибыль</span><span>Выкупы</span><span>Единицы</span></div>{best.map((d:any)=>{const dayProfitKnown=d.profitKnown===true;return <div className="modern-row" key={d.date}><b>{dayLabel(d.date)}</b><span>{money(d.orderedRevenue||0)}</span><span>{money(d.payout||0)}</span><strong className={dayProfitKnown?((d.profit||0)>=0?'positive':'negative'):''}>{dayProfitKnown?money(d.profit||0):'—'}</strong><span>{d.orderedOrders||0}</span><span>{d.orderedUnits||0}</span></div>})}</div></section>
 </>}
 </AppShell>
}
