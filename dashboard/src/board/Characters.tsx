import { useState, type ReactNode } from 'react';
import { Star } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { mediaURL } from '../lib/api';
import './characters.css';
type Data = Record<string, any>;
const items = (value: unknown): any[] => Array.isArray(value) ? value : [];
const importance:Record<string,string>={protagonist:'主角',major:'主要角色',supporting:'配角',minor:'功能角色'};
const fieldLabels:Record<string,string>={gender:'性别',ageRange:'年龄',identity:'身份',appearance:'外貌',personality:'性格',temperament:'气质',motivation:'动机',arc:'人物弧光',relationships:'人物关系',evidence:'原文依据',timbre:'音色',pitch:'音高',pace:'语速',accent:'口音',emotion:'情绪',referenceHint:'声音参考'};
function fieldText(value:unknown):string {if(typeof value==='string')return value;if(Array.isArray(value))return value.map(item=>typeof item==='string'?item:item&&typeof item==='object'&&('name' in item||'relation' in item)?[item.name,item.relation].filter(Boolean).join('：'):JSON.stringify(item)).join('\n');return JSON.stringify(value,null,2)??'';}
const hasContent = (value:unknown) => value != null && fieldText(value).trim() !== '';
const keyedItems = (value:unknown) => {const counts=new Map<string,number>();return items(value).map(item=>{const label=fieldText(item);const count=counts.get(label)||0;counts.set(label,count+1);return {label,key:`${label}:${count}`};});};
function CharacterFields({data,keys}:{data:Data;keys:string[]}) {
  return <>{keys.filter(key=>hasContent(data[key])).map(key=><div className="character-field" key={key}><h4>{fieldLabels[key]||key}</h4><p>{fieldText(data[key])}</p></div>)}</>;
}
const characterFacts=['gender','ageRange','identity','personality','relationships'];
const imagePromptKeys=['prompt','sheet','negativePrompt','promptLocal'];
const voiceFieldOrder=['timbre','pitch','pace','accent','emotion','referenceHint'];
function CharacterInfo({persona,voice,image}:{persona:Data;voice:Data;image:Data}) {
  const knownVoiceFields=new Set([...voiceFieldOrder,'prompt']);
  const voiceKeys=[...voiceFieldOrder,...Object.keys(voice).filter(key=>!knownVoiceFields.has(key))].filter(key=>hasContent(voice[key]));
  const imageFields=Object.keys(image).filter(key=>key!=='tags'&&typeof image[key]!=='string');
  return <aside className="character-info">
    {characterFacts.some(key=>hasContent(persona[key]))&&<section className="character-info-card"><h4>人物资料</h4>{characterFacts.map(key=>key==='personality'&&hasContent(persona[key])?<div className="character-field" key={key}><h4>性格</h4><ul className="character-tags character-personality-tags" aria-label="性格">{keyedItems(Array.isArray(persona[key])?persona[key]:[persona[key]]).map(tag=><li key={tag.key}>{tag.label}</li>)}</ul></div>:<CharacterFields key={key} data={persona} keys={[key]}/>)}</section>}
    {voiceKeys.length>0&&<section className="character-info-card"><h4>声音</h4><dl className="character-voice">{voiceKeys.map(key=><div key={key}><dt>{key==='referenceHint'?'类比':fieldLabels[key]||key}</dt><dd>{fieldText(voice[key])}</dd></div>)}</dl></section>}
    {(hasContent(image.tags)||imageFields.some(key=>hasContent(image[key])))&&<section className="character-info-card"><h4>形象</h4>{Array.isArray(image.tags)?<ul className="character-tags">{keyedItems(image.tags).map(tag=><li key={tag.key}>{tag.label}</li>)}</ul>:hasContent(image.tags)&&<p>{fieldText(image.tags)}</p>}<CharacterFields data={image} keys={imageFields}/></section>}
  </aside>;
}
function CharacterPrompts({image,voice,copy}:{image:Data;voice:Data;copy:(value:string)=>void}) {
  const knownKeys=new Set([...imagePromptKeys,'tags']);
  const extraPrompts=Object.keys(image).filter(key=>!knownKeys.has(key)&&typeof image[key]==='string');
  const labels:Record<string,string>={prompt:'出图提示词 · 英文',promptLocal:'出图提示词 · 中文',sheet:'角色设定图提示词',negativePrompt:'反向提示词'};
  const keys=[...imagePromptKeys,...extraPrompts].filter(key=>typeof image[key]==='string'&&image[key]);
  return <div className="character-prompts">
    {keys.length>0&&<section><h4>图像提示词</h4>{keys.map(key=><details key={key}><summary>{labels[key]||key}</summary><pre>{image[key]}</pre><Button variant="outline" onClick={()=>copy(image[key])}>复制</Button></details>)}</section>}
    {typeof voice.prompt==='string'&&voice.prompt&&<section><h4>声音提示词</h4><details><summary>音色提示词</summary><pre>{voice.prompt}</pre><Button variant="outline" onClick={()=>copy(voice.prompt)}>复制</Button></details></section>}
  </div>;
}
const wardrobeApproval:Record<string,string>={pending:'待确认',approved:'已确认',rejected:'已拒绝'};
const wardrobeSource:Record<string,string>={stated:'原文',inferred:'推断',user_edited:'用户修改'};
function CharacterWardrobeProfile({current}:{current:Data}) {
  const identity=current.visual_identity;
  const outfits=items(current.outfits).filter(item=>item&&typeof item==='object');
  if (!identity&&!outfits.length) return null;
  return <section className="character-wardrobe-profile" aria-label="身材与服装设定">
    {identity&&<div className="character-info-card"><h4>身份与身材 <small>{wardrobeApproval[identity.approval]||'待确认'}</small></h4>
      {([['face','面貌'],['build','身材与体态'],['hair','发型']] as const).map(([key,label])=>identity[key]?.text&&<div className="character-field" key={key}><h4>{label} <span>{wardrobeSource[identity[key].source]||identity[key].source}</span></h4><p>{identity[key].text}</p>{items(identity[key].evidence).length>0&&<small>依据：{items(identity[key].evidence).join('；')}</small>}</div>)}
    </div>}
    {outfits.length>0&&<div className="character-info-card"><h4>服装方案</h4><div className="character-outfit-list">{outfits.map(outfit=><article key={outfit.outfit_id}><div><b>{outfit.label||outfit.outfit_id}</b><small>{wardrobeApproval[outfit.approval]||'待确认'} · {wardrobeSource[outfit.source]||outfit.source||'来源未注明'} · v{outfit.revision??'—'}</small></div><p>{[outfit.top,outfit.bottom,...items(outfit.details)].filter(Boolean).join('；')}</p>{outfit.context&&<p>适用：{outfit.context}</p>}{items(outfit.evidence).length>0&&<small>依据：{items(outfit.evidence).join('；')}</small>}</article>)}</div></div>}
  </section>;
}
function CharacterProfile({current,persona,photo,reference,copyImage}:{current:Data;persona:Data;photo:string|null;reference:{card:ReactNode;hasRecordedImage:boolean}|null|undefined;copyImage:(url:string)=>Promise<void>}) {
  const narrative=['appearance','temperament','motivation','arc'];
  const personaKeys=new Set([...narrative,...characterFacts,'evidence']);
  const remainingPersona=Object.keys(persona).filter(key=>!personaKeys.has(key));
  const knownTopLevel=['id','name','importance','aliases','oneLiner','persona','voice','image','sheetImage','visual_identity','outfits'];
  const knownKeys=new Set(knownTopLevel);
  const extraTopLevel=Object.keys(current).filter(key=>!knownKeys.has(key));
  return <div className="character-detail-main">
    <div className={photo && reference?.card ? 'character-visuals has-two' : 'character-visuals'}>
      {reference?.card}
      {photo && <div><a href={photo} target="_blank" rel="noreferrer"><img className="character-image" src={photo} alt={`${current.name} 角色设定图`}/></a><div><Button variant="outline" onClick={()=>void copyImage(photo)}>复制图片</Button></div></div>}
      {!photo && !reference?.hasRecordedImage && <p className="muted">尚未出图</p>}
    </div>
    <div className="character-narrative"><CharacterFields data={persona} keys={narrative}/></div>
    <CharacterWardrobeProfile current={current}/>
    {hasContent(persona.evidence)&&<section className="character-evidence"><h4>原文依据</h4><div>{Array.isArray(persona.evidence)?keyedItems(persona.evidence).map(quote=><blockquote key={quote.key}>{quote.label}</blockquote>):<blockquote>{fieldText(persona.evidence)}</blockquote>}</div></section>}
    {remainingPersona.length>0&&<section className="character-extra"><CharacterFields data={persona} keys={remainingPersona}/></section>}
    {extraTopLevel.length>0&&<section className="character-extra"><CharacterFields data={current} keys={extraTopLevel}/></section>}
  </div>;
}
function CharacterDetail({current,photo,reference,copy,copyImage}:{current:Data;photo:string|null;reference:{card:ReactNode;hasRecordedImage:boolean}|null|undefined;copy:(value:string)=>void;copyImage:(url:string)=>Promise<void>}) {
  const persona=current.persona && typeof current.persona==='object' ? current.persona : {};
  const voice=current.voice && typeof current.voice==='object' ? current.voice : {};
  const image=current.image && typeof current.image==='object' ? current.image : {};
  return <div className="character-detail">
    <header className="character-detail-header"><div><h3>{current.name}</h3>{current.importance&&<span className="character-importance">{importance[current.importance]||current.importance}</span>}{items(current.aliases).length>0&&<span className="muted">别名：{items(current.aliases).join('、')}</span>}</div>{current.oneLiner&&<p className="muted">{current.oneLiner}</p>}</header>
    <div className="character-detail-columns">
      <CharacterProfile current={current} persona={persona} photo={photo} reference={reference} copyImage={copyImage}/>
      <CharacterInfo persona={persona} voice={voice} image={image}/>
    </div>
    <CharacterPrompts image={image} voice={voice} copy={copy}/>
    <Button variant="outline" onClick={()=>copy(JSON.stringify(current,null,2))}>复制角色 JSON</Button>
  </div>;
}
function ClassicCharacterDetail({current,photo,reference,copy,copyImage}:{current:Data;photo:string|null;reference:{card:ReactNode;hasRecordedImage:boolean}|null|undefined;copy:(value:string)=>void;copyImage:(url:string)=>Promise<void>}) {
  return <><h3>{current.name}</h3><p className="muted">{[current.oneLiner,items(current.aliases).length?`别名：${items(current.aliases).join('、')}`:null].filter(Boolean).join(' · ')}</p>
    <div className={photo && reference?.card ? 'grid gap-4 xl:grid-cols-2' : undefined}>{reference?.card}{photo&&<div><a href={photo} target="_blank" rel="noreferrer"><img className="character-image" src={photo} alt={`${current.name} 角色设定图`}/></a><div><Button variant="outline" onClick={()=>void copyImage(photo)}>复制图片</Button></div></div>}{!photo&&!reference?.hasRecordedImage&&<p className="muted">尚未出图</p>}</div>
    <CharacterFields data={current.persona||{}} keys={Object.keys(current.persona||{})}/><div className="character-field"><h4>声音</h4><p>{Object.entries(current.voice||{}).filter(([key])=>key!=='prompt').map(([key,value])=>`${fieldLabels[key]||key}：${value}`).join('\n')}</p></div>
    {Object.entries({...current.image,voicePrompt:current.voice?.prompt}).map(([key,value])=>typeof value==='string'&&<details key={key}><summary>{({prompt:'出图提示词 · 英文',promptLocal:'出图提示词 · 中文',sheet:'角色设定图提示词',negativePrompt:'反向提示词',voicePrompt:'音色提示词'} as Record<string,string>)[key]||key}</summary><pre>{value}</pre><Button variant="outline" onClick={()=>copy(value)}>复制</Button></details>)}<Button variant="outline" onClick={()=>copy(JSON.stringify(current,null,2))}>复制角色 JSON</Button>
  </>;
}
function Relationships({characters,onSelect}:{characters:Data[];onSelect:(character:Data)=>void}) {
  const [labels,setLabels]=useState<boolean|null>(null); const [active,setActive]=useState(''); const [activeEdge,setActiveEdge]=useState('');
  const index=new Map<string,Data>(); characters.forEach(c=>[c.name,...items(c.aliases)].filter(Boolean).forEach(n=>index.set(String(n).trim().toLocaleLowerCase(),c)));
  const edges=new Map<string,{a:Data;b:Data;notes:string[]}>(); let dangling=0;
  characters.forEach(c=>items(c.persona?.relationships).forEach((r:Data)=>{const other=index.get(String(r?.name||'').trim().toLocaleLowerCase());if(!other||other===c){if(r?.name)dangling++;return;}const key=[c.name,other.name].sort().join('\u0000');const edge=edges.get(key)||{a:c,b:other,notes:[]};if(r.relation)edge.notes.push(`${c.name}：${r.relation}`);edges.set(key,edge);}));
  const valid=characters.filter(c=>c.name);const showLabels=labels??edges.size<=14;const positions=new Map(valid.map((c,i)=>{const angle=-Math.PI/2+2*Math.PI*i/valid.length;return [c.name,[300+190*Math.cos(angle),240+160*Math.sin(angle)]];}));
  return <div><div className="panel-title"><h3>人物关系图 · {valid.length} 人 · {edges.size} 条关系</h3><Button variant="outline" aria-pressed={showLabels} onClick={()=>setLabels(!showLabels)}>显示关系文字</Button></div><p className="muted">悬停或聚焦高亮关系，选择人物查看详情。</p><div className="graph-layout"><svg viewBox="0 0 600 480" role="group" aria-label="人物关系图">{[...edges.values()].map(edge=>{const a=positions.get(edge.a.name)!,b=positions.get(edge.b.name)!;const key=[edge.a.name,edge.b.name].sort().join('::');const hot=activeEdge?activeEdge===key:active===edge.a.name||active===edge.b.name;return <g key={key} className={(active||activeEdge)&&!hot?'graph-dim':''}><line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--muted)"/><title>{edge.notes.join('\n')}</title>{showLabels&&edge.notes.length>0&&<text x={(a[0]+b[0])/2} y={(a[1]+b[1])/2} fill="var(--text)" textAnchor="middle" fontSize="11">{edge.notes[0].slice(0,18)}</text>}</g>;})}{valid.map(c=>{const [x,y]=positions.get(c.name)!;return <g key={c.name} role="button" tabIndex={0} aria-label={`查看${c.name}`} onClick={()=>onSelect(c)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(c);}}} onMouseEnter={()=>setActive(c.name)} onMouseLeave={()=>setActive('')} onFocus={()=>setActive(c.name)} onBlur={()=>setActive('')}><circle cx={x} cy={y} r="12" fill="var(--accent)"/><text x={x} y={y-22} textAnchor="middle" fill="var(--text)" fontSize="13">{c.name}</text></g>;})}</svg><aside><b>全部关系</b>{[...edges.values()].map(e=><button className="person" key={`${e.a.name}-${e.b.name}`} onMouseEnter={()=>setActiveEdge([e.a.name,e.b.name].sort().join("::"))} onMouseLeave={()=>setActiveEdge("")} onFocus={()=>setActiveEdge([e.a.name,e.b.name].sort().join("::"))} onBlur={()=>setActiveEdge("")} onClick={()=>onSelect(e.a)}><b>{e.a.name} — {e.b.name}</b><small>{e.notes.join(' · ')}</small></button>)}{!edges.size&&<p className="muted">暂无人物关系。</p>}{!!dangling&&<p className="muted">{dangling} 条关系指向未列入的人物或本人。</p>}</aside></div></div>;
}
export function Characters({cast,project,images,renderReference,richLayout=false}:{cast:Data;project:string;images:Data;renderReference?:(character:Data)=>{card:ReactNode;hasRecordedImage:boolean}|null;richLayout?:boolean}) {
  const [query,setQuery]=useState('');const [selected,setSelected]=useState('');const [graph,setGraph]=useState(false);const [feedback,setFeedback]=useState('');
  const characters=(Array.isArray(cast.characters)?cast.characters:[]).filter((c:Data)=>c&&typeof c==='object');
  const filtered=characters.filter((c:Data)=>[c.name,...items(c.aliases),c.oneLiner,c.persona?.identity,...items(c.persona?.personality)].filter(Boolean).join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const groupKeys=[...Object.keys(importance),...new Set<string>(filtered.map((c:Data)=>typeof c.importance==='string'&&c.importance?c.importance:'').filter((key:string)=>!(key in importance)))];
  const current=filtered.find((c:Data)=>(c.id||c.name)===selected)||filtered[0];
  const copy=(s:string)=>navigator.clipboard?.writeText(s).then(()=>setFeedback('已复制'),()=>setFeedback('复制失败，请手动选择文字')) || setFeedback('复制不可用');
  const copyImage=async(url:string)=>{try{const image=new Image();image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;canvas.getContext('2d')!.drawImage(image,0,0);const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob||!window.ClipboardItem)throw new Error();await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);setFeedback('图片已复制');}catch{setFeedback('复制失败，请打开图片保存');}};
  const download=()=>{const exported={...cast,characters:characters.map(c=>images[c.name]?{...c,sheetImage:images[c.name]}:c)};const url=URL.createObjectURL(new Blob([JSON.stringify(exported,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='characters.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);};
  const imagePath=images[current?.name]||current?.sheetImage;
  const photo=typeof imagePath==='string' && imagePath.trim() &&
    !imagePath.includes('\\')&&!imagePath.startsWith('/')&&!imagePath.split('/').includes('..')&&!/^[a-z]+:/i.test(imagePath)?mediaURL(project,imagePath):null;
  const reference=current && renderReference?.(current);
  return <section className="characters">
    <div className="panel-title"><div><span className="section-kicker">CHARACTER WORKBENCH</span><h3>角色档案</h3><p className="muted">{cast.summary}</p></div><div className="take-list"><Button variant="outline" onClick={()=>setGraph(!graph)}>{graph?'人物详情':'关系图谱'}</Button><Button variant="outline" onClick={download}>导出 JSON</Button></div></div>
    <div className="character-layout">
      <aside><Input aria-label="搜索角色" placeholder="搜索角色、特质、身份" value={query} onChange={e=>{setQuery(e.target.value);setGraph(false);}}/>
        {groupKeys.map(key=>{const members=filtered.filter((c:Data)=>(typeof c.importance==='string'?c.importance:'')===key);if(!members.length)return null;const title=importance[key]||key||'未分类';return <div className="character-group" role="group" aria-label={title} key={key}><h4>{title}</h4>{members.map((c:Data)=><button className={`person ${current===c&&!graph?'active':''}`} key={c.id||c.name} aria-pressed={current===c&&!graph} onClick={()=>{setSelected(c.id||c.name);setGraph(false);}}><b>{c.name}</b>{key==='protagonist'&&<Star className="character-star" size={14} aria-hidden="true"/>}</button>)}</div>;})}
        {!filtered.length&&<p>没有找到匹配的人物。</p>}
      </aside>
      <div>{graph ? <Relationships characters={characters} onSelect={c=>{setSelected(c.id||c.name);setQuery('');setGraph(false);}}/> : current ? <>{richLayout?<CharacterDetail current={current} photo={photo} reference={reference} copy={copy} copyImage={copyImage}/>:<ClassicCharacterDetail current={current} photo={photo} reference={reference} copy={copy} copyImage={copyImage}/>}<span role="status"> {feedback}</span></> : <p>没有可显示的人物。</p>}</div>
    </div>
    <div className="print-cast">{characters.map((c:Data)=><section key={c.id||c.name}><h2>{c.name}</h2><pre>{JSON.stringify(c,null,2)}</pre></section>)}</div>
  </section>;
}
