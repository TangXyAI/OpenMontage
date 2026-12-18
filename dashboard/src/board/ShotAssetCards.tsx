import { useEffect, useRef, useState, type RefObject } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ImageOff, X } from 'lucide-react';
import { mediaURL } from '../lib/api';
import type { SelectedAsset } from './VisualDesignInspector';
import './shot-assets.css';

export interface ShotAsset {id:string;kind:string;name:string;statusLabel:string;imagePath:string|null;imageSha256?:string|null;imageState?:string|null;characterId:string|null;detailTarget:SelectedAsset}
const kinds:Record<string,string>={scene:'场景',anchor:'锚图',view:'机位',character:'人物',outfit:'服装',intent:'服装意图',prop:'道具',material:'素材'};
function tone(label:string){if(['未绑定','未登记','素材不可用','已过期','已拒绝','批准记录不一致'].includes(label))return 'issue';if(['待核验','待批准','已生成，待核验','计划中','已记录批准（未核验）','计划关联（未核验）','人物关联待核验','版本待确认','服装意图（未绑定）'].includes(label))return 'pending';if(label==='已批准')return 'approved';return 'unknown';}
function imageURL(project:string, asset:ShotAsset, thumb:boolean){
  const url=mediaURL(project,asset.imagePath!,thumb);
  const params=new URLSearchParams(); if(asset.characterId)params.set('character_id',asset.characterId); if(asset.imageSha256)params.set('sha256',asset.imageSha256); return `${url}?${params.toString()}`;
}
export function ShotAssetCards({assets,projectId,shotId,onSelectAsset,headingRef}:{assets:ShotAsset[];projectId:string;shotId:string;onSelectAsset:(asset:SelectedAsset)=>void;headingRef?:RefObject<HTMLHeadingElement|null>}){
  const [preview,setPreview]=useState<ShotAsset|null>(null); const [failed,setFailed]=useState(false); const [broken,setBroken]=useState<Record<string,boolean>>({});
  const opener=useRef<HTMLElement|null>(null);
  const active=preview?assets.find(asset=>asset.id===preview.id):null;
  const previewCurrent=!!(preview&&active&&active.imagePath===preview.imagePath&&active.imageSha256===preview.imageSha256&&active.statusLabel===preview.statusLabel);
  useEffect(()=>{if(preview&&!previewCurrent)setPreview(null);},[preview,previewCurrent]);
  useEffect(()=>{setPreview(null);setFailed(false);setBroken({});},[shotId]);
  return <section className="vd-block vd-shot-assets" aria-label="本镜资产"><h3>本镜资产</h3><div className="vd-asset-cards">{assets.map(asset=><article className="vd-shot-asset" key={asset.id}>
    {asset.imagePath&&!broken[asset.id] ? <button type="button" className="vd-shot-asset-image" aria-label={`放大${asset.name}图片`} onClick={e=>{opener.current=e.currentTarget;setFailed(false);setPreview(asset);}}><img src={imageURL(projectId,asset,true)} alt="" loading="lazy" onError={()=>setBroken(x=>({...x,[asset.id]:true}))}/></button> : <div className="vd-shot-asset-image vd-shot-asset-placeholder"><ImageOff size={20} aria-hidden="true"/><span>{broken[asset.id]?'图片不可用':asset.imageState||'暂无图片'}</span></div>}
    <div className="vd-shot-asset-body"><span className="vd-shot-asset-kind">{kinds[asset.kind]||'素材'}</span>{asset.detailTarget?<button type="button" className="vd-shot-asset-link" aria-label={`${kinds[asset.kind]||'素材'} ${asset.name}`} onClick={()=>onSelectAsset(asset.detailTarget)}>{asset.name}</button>:<strong>{asset.name}</strong>}<span className="vd-shot-asset-status" data-tone={broken[asset.id]?'issue':tone(asset.statusLabel)}>{broken[asset.id]?'图片不可用，状态待核验':asset.statusLabel}</span></div>
  </article>)}</div><Dialog.Root open={previewCurrent} onOpenChange={open=>{if(!open)setPreview(null)}}><Dialog.Portal><Dialog.Overlay className="vd-image-overlay"/><Dialog.Content className="vd-image-dialog" onCloseAutoFocus={event=>{event.preventDefault();const target=opener.current;if(target?.isConnected)target.focus();else headingRef?.current?.focus();}}><div className="vd-image-header"><Dialog.Title>{preview?.name} · 原图</Dialog.Title><Dialog.Close className="vd-image-close" aria-label="关闭原图"><X size={20}/></Dialog.Close></div><Dialog.Description className="vd-sr-only">查看素材原图，按 Escape 关闭。</Dialog.Description><div className="vd-image-content">{preview?.imagePath&&!failed?<img src={imageURL(projectId,preview,false)} alt={`${preview.name}原图`} onError={()=>{setFailed(true);if(preview)setBroken(x=>({...x,[preview.id]:true}));}}/>:<p role="alert">原图不可用，请检查素材文件。</p>}</div></Dialog.Content></Dialog.Portal></Dialog.Root></section>;
}
