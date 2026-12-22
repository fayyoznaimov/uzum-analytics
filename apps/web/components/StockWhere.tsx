"use client";
import { Fragment, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { MetricCard, Status } from './UI';
import { api } from '@/lib/api';

// Где сейчас штуки каждой номенклатуры (владелец 22.12.2026): на складе Uzum, ждут выкупа, едут обратно, всего у Uzum.
// Сначала карточки с итогами, по нажатию — цвета и размеры. Как считается — apps/api/src/common/stock-where.ts.
const FILTERS: Array<[string, string]> = [['all', 'Все'], ['stock', 'Есть на складе'], ['soldOut', 'Кончились'], ['waiting', 'Ждут выкупа']];
const fits = (r: any, filter: string) => filter === 'all' || (filter === 'stock' ? r.stock > 0 : filter === 'soldOut' ? r.stock === 0 : r.waiting > 0);
const sum = (rows: any[], key: string) => rows.reduce((total, r) => total + Number(r[key] || 0), 0);
const name = (r: any) => [r.color, r.size].filter(Boolean).join(' · ') || r.sellerSku;
const time = (value?: string | null) => value ? new Date(value).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

export default function StockWhere(){
 const [data,setData]=useState<any>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [filter,setFilter]=useState('all');const [q,setQ]=useState('');const [open,setOpen]=useState<Set<string>>(new Set());
 const load=()=>{setBusy(true);setError('');api('/warehouse/where').then(setData).catch((e:any)=>setError(e.message)).finally(()=>setBusy(false))};
 useEffect(load,[]);
 const needle=q.trim().toLowerCase();
 const cards=useMemo(()=>(data?.cards||[]).map((c:any)=>({...c,rows:c.rows.filter((r:any)=>fits(r,filter)&&(!needle||`${c.name} ${c.title} ${r.color||''} ${r.size||''} ${r.sellerSku}`.toLowerCase().includes(needle)))})).filter((c:any)=>c.rows.length),[data,filter,needle]);
 const count=(key:string)=>(data?.cards||[]).reduce((total:number,c:any)=>total+c.rows.filter((r:any)=>fits(r,key)).length,0);
 const allOpen=cards.length>0&&cards.every((c:any)=>open.has(c.productId));
 const toggle=(id:string)=>setOpen(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next});
 const s=data?.summary;const shown=cards.flatMap((c:any)=>c.rows);
 const back=(rows:any[])=>rows.every(r=>r.returning===null)?<span title="Продано больше, чем принято по накладным в базе, — посчитать нельзя">не видно</span>:rows.some(r=>r.returning===null)?`≥ ${sum(rows,'returning')}`:sum(rows,'returning')?`≈ ${sum(rows,'returning')}`:'—';
 return <>
  {error&&<div className="error-box settings-notice"><span>{error}</span></div>}
  {!data?!error&&<div className="loading">Считаем, где товар…</div>:<>
   <div className="metrics-grid home-metrics"><MetricCard label="НА СКЛАДЕ UZUM" value={`${s.stock} шт.`} sub={`можно купить сейчас${s.defective?` • ещё ${s.defective} шт. брак`:''}`} tone="blue"/><MetricCard label="ЖДУТ ВЫКУПА" value={`${s.waiting} шт.`} sub={`едут к покупателю или лежат в пункте выдачи${data.waitingLong.units?` • дольше ${data.waitingLong.days} дней — ${data.waitingLong.units}`:''}`} tone="green"/><MetricCard label="ЕДУТ ОБРАТНО" value={`${s.returningUnknown?'≥':'≈'} ${s.returning} шт.`} sub="отказы и возвраты, ещё не дошли до склада" tone="orange"/><MetricCard label="ВСЕГО НА СТОРОНЕ UZUM" value={`${s.total} шт.`} sub={`${s.skus} номенклатур, из них кончились ${s.soldOut}`}/></div>
   {data.unlinkedWaiting>0&&<div className="profit-provisional"><AlertTriangle size={18}/><div><b>Ещё {data.unlinkedWaiting} шт. ждут выкупа в заказах без привязки к артикулу — в таблицу не вошли</b></div><Status tone="amber">проверить</Status></div>}
   <div className="losses-filters">{FILTERS.map(([key,label])=><button key={key} className={filter===key?'active':''} onClick={()=>setFilter(key)}>{label} <i>{count(key)}</i></button>)}<button onClick={()=>setOpen(allOpen?new Set():new Set(cards.map((c:any)=>c.productId)))}>{allOpen?'Свернуть':'Раскрыть все'}</button><div className="search"><Search size={16}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Поиск: серый, комплект, J471…"/></div></div>
   <section className="panel table-panel"><div className="panel-head"><div><h2>Сколько штук и где</h2><p>Данные Uzum на {time(data.updatedAt)}</p></div><button className="ghost" onClick={load} disabled={busy}><RefreshCw size={16} className={busy?'spin':''}/>Обновить</button></div>
    <div className="where-scroll"><table className="where-table"><thead><tr><th>Номенклатура</th><th>На складе</th><th>Ждут выкупа</th><th>Едут обратно</th><th>Всего у Uzum</th></tr></thead><tbody>
     {cards.map((c:any)=>{const expanded=Boolean(needle)||open.has(c.productId);return <Fragment key={c.productId}>
      <tr className="where-card"><td><button onClick={()=>toggle(c.productId)} aria-expanded={expanded}>{expanded?<ChevronDown size={16}/>:<ChevronRight size={16}/>}<span><b>{c.name}</b><small>{c.rows.length} {filter==='all'&&!needle?`арт.${c.soldOut?` • кончились ${c.soldOut}`:''}`:'арт. по фильтру'}</small></span></button></td><td><b>{sum(c.rows,'stock')}</b>{sum(c.rows,'defective')>0&&<small>+ {sum(c.rows,'defective')} брак</small>}</td><td><b>{sum(c.rows,'waiting')}</b></td><td>{back(c.rows)}</td><td><b>{sum(c.rows,'total')}</b></td></tr>
      {expanded&&c.rows.map((r:any)=><tr key={r.skuId} className="where-sku"><td><b>{name(r)}</b><small>{r.sellerSku}</small></td><td className={r.stock===0?'negative':''}>{r.stock}{r.defective>0&&<small>+ {r.defective} брак</small>}</td><td>{r.waiting||'—'}</td><td>{back([r])}</td><td>{r.total}</td></tr>)}
     </Fragment>})}
     {!cards.length&&<tr><td colSpan={5} className="losses-empty">Ничего не найдено.</td></tr>}
    </tbody>{cards.length>1&&<tfoot><tr><td>Итого</td><td>{sum(shown,'stock')}</td><td>{sum(shown,'waiting')}</td><td>{back(shown)}</td><td>{sum(shown,'total')}</td></tr></tfoot>}</table></div>
   </section>
   <details className="panel collapse losses-method"><summary><div className="panel-head"><h2>Как считается</h2></div></summary><p>«На складе» и заказы — данные Uzum. Заказ, который ждёт выкупа, на складе уже не числится, поэтому дважды штука не считается. «Едут обратно» Uzum не сообщает — это расчёт: принято по накладным − продано − ждут выкупа − на складе − брак, но не больше отказов и возвратов за {data.returnTransitDays} дней. Если не сходится сильнее — смотрите вкладку «Потери». Брак в «Всего» не входит.</p></details>
  </>}
 </>
}
