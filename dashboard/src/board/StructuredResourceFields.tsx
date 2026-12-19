import labels from './resource-field-labels.json';
import { useState, type ReactNode } from 'react';

type Labels = Record<string, string>;
const labelFor = (key:string, custom:Labels) => Object.hasOwn(custom,key) && typeof custom[key]==='string' ? custom[key] : Object.hasOwn(labels,key) ? (labels as Labels)[key] : key;
const INITIAL_FIELDS = 8;

function More({count, children}:{count:number;children:ReactNode}) {
  const [open,setOpen]=useState(false);
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>另外 {count} 项</summary>{open&&children}</details>;
}

function FieldValue({value, label, custom, depth=0}:{value:unknown;label:string;custom:Labels;depth?:number}) {
  if (Array.isArray(value)) {
    const rows=(entries:unknown[], offset:number)=>entries.map((entry,index)=><li key={index+offset}><FieldValue value={entry} label={String(index+offset+1)} custom={custom} depth={depth+1}/></li>);
    return <section className="resource-field"><b>{label}</b><ol aria-label={label}>{rows(value.slice(0,INITIAL_FIELDS),0)}</ol>{value.length>INITIAL_FIELDS&&<More count={value.length-INITIAL_FIELDS}><ol start={INITIAL_FIELDS+1}>{rows(value.slice(INITIAL_FIELDS),INITIAL_FIELDS)}</ol></More>}</section>;
  }
  if (value !== null && typeof value==='object') {
    const entries=Object.entries(value), fields=(list:typeof entries)=>list.map(([key,entry])=><FieldValue key={key} label={labelFor(key,custom)} value={entry} custom={custom} depth={depth+1}/>);
    return <section className="resource-field" aria-label={label}><b>{label}</b><div className="resource-fields">{fields(entries.slice(0,INITIAL_FIELDS))}{entries.length>INITIAL_FIELDS&&<More count={entries.length-INITIAL_FIELDS}>{fields(entries.slice(INITIAL_FIELDS))}</More>}</div></section>;
  }
  const text = value === null ? '未填写' : typeof value==='boolean' ? (value ? '是' : '否') : String(value);
  if (text.length > 500) return <details className="resource-field"><summary>{label}</summary><p className="resource-long-value">{text}</p></details>;
  return <div className="resource-field"><b>{label}：</b><span>{text}</span></div>;
}

export function StructuredResourceFields({value,fieldLabels,fieldOrder}:{value:Record<string,unknown>;fieldLabels?:unknown;fieldOrder?:unknown}) {
  const custom:Labels=fieldLabels && typeof fieldLabels==='object' && !Array.isArray(fieldLabels) ? fieldLabels as Labels : {};
  const original=Object.entries(value);
  const selected=Array.isArray(fieldOrder) ? [...new Set(fieldOrder.filter((key):key is string=>typeof key==='string'))] : [];
  const entries=[...selected.flatMap(key=>original.filter(([name])=>name===key)),...original.filter(([key])=>!selected.includes(key))];
  const fields=(list:typeof entries)=>list.map(([key,entry])=><FieldValue key={key} label={labelFor(key,custom)} value={entry} custom={custom}/>);
  return <div className="resource-fields">{fields(entries.slice(0,INITIAL_FIELDS))}{entries.length>INITIAL_FIELDS&&<More count={entries.length-INITIAL_FIELDS}>{fields(entries.slice(INITIAL_FIELDS))}</More>}</div>;
}
