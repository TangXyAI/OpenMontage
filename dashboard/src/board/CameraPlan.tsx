import { useState } from 'react';
import { mediaURL } from '../lib/api';
import './camera-plan.css';

type Data = Record<string, any>;

export function CameraPlan({ value, project, viewPlan }: { value: Data; project: string; viewPlan?: Data }) {
  const scenarios = Array.isArray(value.scenarios) ? value.scenarios : [];
  const [scenarioId, setScenarioId] = useState(scenarios[0]?.id ?? '');
  const [selected, setSelected] = useState('all');
  const scenario = scenarios.find((s: Data) => s.id === scenarioId);
  if (!scenario) return <p>暂无机位图数据。</p>;
  const cameras = Array.isArray(scenario.cameras) ? scenario.cameras : [];
  const people = Array.isArray(scenario.people) ? scenario.people : [];
  const items = Array.isArray(value.items) ? value.items : [];
  return <article className="camera-plan">
    <p className="camera-plan-note">{value.source_note}</p>
    {viewPlan && <details className="camera-view-plan"><summary>查看花厅视角补充方案 · {viewPlan.status === 'deferred_pending_storyboard_review' ? '已暂缓' : '首张样图待确认'}</summary>{viewPlan.review_note && <p>{viewPlan.review_note}</p>}<h3>{viewPlan.title}</h3><p>拟生成 {viewPlan.image_count} 张空景；{viewPlan.provider}，{viewPlan.model}。{viewPlan.aspect_ratio}。{viewPlan.cost_note}</p><p>输入：已确认花厅基准图；机位：茶座对话轴线北侧朝南。实际新露出的墙面仍待审阅。</p><ul>{(viewPlan.review_criteria || []).map((criterion: string) => <li key={criterion}>{criterion}</li>)}</ul><h4>后续视角</h4><ul>{(viewPlan.next_views || []).map((view: Data) => <li key={view.name}><b>{view.name}</b>：{view.usage}（{view.status}）</li>)}</ul><details><summary>查看样图完整提示词与保存位置</summary><p className="camera-view-prompt">{viewPlan.prompt}</p><p>{viewPlan.output_path}</p></details></details>}
    <div className="camera-plan-tabs" role="group" aria-label="选择人物关系">
      {scenarios.map((s: Data) => <button type="button" key={s.id} aria-pressed={s.id === scenarioId} onClick={() => { setScenarioId(s.id); setSelected('all'); }}>{s.label}</button>)}
    </div>
    <p className="camera-plan-description">{scenario.description}</p>
    <div className="camera-plan-layout">
      <div>
        <div className="camera-plan-heading"><b>茶座与机位 · 俯视示意</b><span>上北 · 下南</span></div>
        <svg viewBox="0 0 100 100" role="img" aria-label={`${scenario.label}的茶座机位俯视图`} className="camera-plan-map">
          <defs><marker id="camera-plan-approach" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#d5a36c"/></marker></defs>
          <rect x="0" y="0" width="100" height="100" className="camera-plan-ground"/>
          {items.filter((item:Data)=>Array.isArray(item.plan)&&item.plan.length===4).map((item:Data)=><g key={item.name}><rect className="camera-plan-item" x={item.plan[0]*100} y={item.plan[1]*100} width={(item.plan[2]-item.plan[0])*100} height={(item.plan[3]-item.plan[1])*100} rx="1"/><text className="camera-plan-item-label" x={(item.plan[0]+item.plan[2])*50} y={(item.plan[1]+item.plan[3])*50} textAnchor="middle">{item.name}</text></g>)}
          {people.length===2 && <line className="camera-plan-axis" x1={people[0].x} y1={people[0].y} x2={people[1].x} y2={people[1].y}/>}
          {scenario.approach && <g><line className="camera-plan-approach" x1={scenario.approach.fromX} y1={scenario.approach.fromY} x2={scenario.approach.toX} y2={scenario.approach.toY} markerEnd="url(#camera-plan-approach)"/><text className="camera-plan-approach-label" x={scenario.approach.fromX} y={scenario.approach.fromY-3} textAnchor="middle">{scenario.approach.label}</text></g>}
          {cameras.map((camera:Data)=>{const visible=selected==='all'||selected===camera.id;return <g key={camera.id} className={`camera-plan-camera ${visible?'':'is-dim'}`}><line className="camera-plan-sight" x1={camera.x} y1={camera.y} x2={camera.targetX} y2={camera.targetY}/><circle cx={camera.x} cy={camera.y} r="3.2"/><text x={camera.x} y={camera.y+1} textAnchor="middle">{camera.id}</text></g>;})}
          {people.map((person:Data)=><g key={person.name} className="camera-plan-person"><circle cx={person.x} cy={person.y} r="2.5"/><path d="M 0 -1.7 L 1 1 L 0 .5 L -1 1 Z" transform={`translate(${person.x} ${person.y}) rotate(${person.direction==='east'?90:270})`}/><text x={person.x} y={person.y+5} textAnchor="middle">{person.name}</text></g>)}
        </svg>
        <p className="camera-plan-key">虚线为对话轴线；蓝线为机位朝向，三台机位均位于轴线北侧。</p>
      </div>
      <div className="camera-plan-side"><h3>建议机位</h3><p>选择机位可单独查看朝向。</p><div className="camera-plan-options" role="group" aria-label="选择机位"><button type="button" aria-pressed={selected==='all'} onClick={()=>setSelected('all')}>全部机位</button>{cameras.map((camera:Data)=><button type="button" key={camera.id} aria-pressed={selected===camera.id} onClick={()=>setSelected(camera.id)}><b>{camera.id}</b><span>{camera.label}<small>{camera.description}</small></span></button>)}</div>
        {typeof value.referenceImagePath==='string' && <figure><img src={mediaURL(project,value.referenceImagePath)} alt="已确认花厅场景基准"/><figcaption>已确认的花厅空景基准</figcaption></figure>}
      </div>
    </div>
  </article>;
}
