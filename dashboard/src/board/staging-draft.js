const key = project => `openmontage.staging.v1:${encodeURIComponent(project)}`;

export function loadDraft(storage, project, source) {
  try {
    const raw=storage.getItem(key(project));
    if (!raw) return {draft:null,stale:false,error:false};
    const saved=JSON.parse(raw);
    if (!saved || typeof saved.source!=='string' || !saved.draft || typeof saved.draft!=='object') return {draft:null,stale:false,error:true};
    return {draft:saved.draft,stale:saved.source!==source,error:false};
  } catch { return {draft:null,stale:false,error:true}; }
}

export function saveDraft(storage, project, source, draft) {
  try { storage.setItem(key(project),JSON.stringify({source,draft})); return true; }
  catch { return false; }
}

export function clearDraft(storage, project) {
  try { storage.removeItem(key(project)); return true; }
  catch { return false; }
}
