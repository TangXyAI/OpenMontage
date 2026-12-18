const list = value => Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : [];
const invalid = item => item.availability === 'unavailable' || item.association_origin?.type === 'conflict' || item.association_origin?.report_conflict === true;

export function resolveShotMaterials({shot, resources, stagingDraft, stageName}) {
  const entries = [], diagnostics = [], seen = new Set();
  if (!shot?.id) return {entries, diagnostics};
  const items = list(resources).filter(item => item.stage === stageName);
  const add = (key, entry) => { if (!seen.has(key)) { seen.add(key); entries.push(entry); } };
  for (const item of items) {
    if (item.kind === 'shot_review') {
      const matches = list(item.reportShots).filter(row => row.shot_id === shot.id);
      if (!matches.length) continue;
      if (invalid(item) || matches.length !== 1 || (item.associations?.shot_id != null && item.associations.shot_id !== shot.id) || (item.associations?.episode_id != null && item.associations.episode_id !== shot.episode)) { diagnostics.push(item.id); continue; }
      add(`review:${item.id}`, {id:item.id, kind:'shot_review', title:item.title || '逐镜素材检查', status:item.status || '未知（未验证审批）', recordStatus:typeof item.recordStatus === 'string' ? item.recordStatus : '', scope:item.association_note || '', reportId:item.id, scenarioId:null, episode:shot.episode, sceneIndex:shot.sceneIndex, findings:list(matches[0].findings)});
      continue;
    }
    if (!['camera_plan_link','staging_link'].includes(item.kind) || item.associations?.shot_id !== shot.id) continue;
    if (invalid(item)) { diagnostics.push(item.id); continue; }
    const a = item.associations;
    if (item.kind === 'camera_plan_link') {
      const parents = items.filter(parent => parent.kind === 'camera_plan' && !invalid(parent) && parent.associations?.report_id != null && parent.associations.report_id === a.report_id);
      if (parents.length !== 1 || !a.scenario_id || (a.episode_id != null && a.episode_id !== shot.episode) || (item.review_ref && (item.review_ref.stage !== parents[0]?.review_ref?.stage || item.review_ref.key !== parents[0]?.review_ref?.key)) || list(parents[0]?.reportScenarios).filter(row => row.id === a.scenario_id).length !== 1) { diagnostics.push(item.id); continue; }
      const parent = parents[0];
      add(`camera:${parent.id}:${a.scenario_id}`, {id:item.id, kind:'camera', title:parent.title || '机位图', status:parent.status || '未知（未验证审批）', recordStatus:typeof parent.recordStatus === 'string' ? parent.recordStatus : '', scope:item.association_note || '', reportId:parent.id, scenarioId:a.scenario_id, episode:shot.episode, sceneIndex:shot.sceneIndex, findings:[]});
    } else {
      const scenes = list(stagingDraft?.scenes).filter(scene => scene.ep === a.episode_id && scene.scene === a.scene_index);
      if (item.review_ref?.stage !== stageName || item.review_ref?.key !== 'staging_draft' || a.episode_id !== shot.episode || a.scene_index !== shot.sceneIndex || scenes.length !== 1) { diagnostics.push(item.id); continue; }
      add(`staging:${a.episode_id}:${a.scene_index}`, {id:item.id, kind:'staging', title:item.title || '站位草稿', status:item.status || '未知（未验证审批）', recordStatus:'', scope:item.association_note || '', reportId:null, scenarioId:null, episode:a.episode_id, sceneIndex:a.scene_index, findings:[]});
    }
  }
  return {entries, diagnostics};
}

export function collectMaterialDiagnostics({shots, resources, stagingDraft, stageName}) {
  const items = list(resources).filter(item => item.stage === stageName);
  const allShots = list(shots);
  const matches = allShots.map(shot => resolveShotMaterials({shot,resources:items,stagingDraft,stageName}));
  const entries = matches.flatMap(result => result.entries);
  const bad = new Set(matches.flatMap(result => result.diagnostics));
  const shotIds = new Set(allShots.map(shot => shot.id));
  for (const item of items) {
    if (['camera_plan_link','staging_link'].includes(item.kind) && (invalid(item) || !shotIds.has(item.associations?.shot_id))) bad.add(item.id);
    if (item.kind === 'camera_plan' && !entries.some(entry => entry.kind === 'camera' && entry.reportId === item.id)) bad.add(item.id);
    if (item.kind === 'shot_review' && !entries.some(entry => entry.kind === 'shot_review' && entry.reportId === item.id)) bad.add(item.id);
  }
  if (list(stagingDraft?.scenes).length && !entries.some(entry => entry.kind === 'staging')) bad.add('staging_draft');
  return [...bad].map(id => ({id,title:items.find(item => item.id === id)?.title || (id === 'staging_draft' ? '站位草稿' : id),reason:'缺少有效镜头关联，或关联冲突、来源不可用'}));
}
