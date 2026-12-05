export type Project = { project_id: string; title: string; series?: string; poster?: string; live?: boolean; awaiting_human?: boolean; active_stage?: string; last_activity?: number; pipeline_type?: string; stage_states?: {name:string;status:string}[]; scene_count?:number; render_count?:number };

export async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json() as Promise<T>;
}

export function mediaURL(project: string, path: string, thumbnail = false): string {
  return `/${thumbnail ? 'thumb' : 'media'}/${encodeURIComponent(project)}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export function characterMediaURL(project: string, characterId: string, path: string): string {
  return `${mediaURL(project, path)}?character_id=${encodeURIComponent(characterId)}`;
}

export function subscribe(url: string, onChange: () => void): () => void {
  if (new URLSearchParams(location.search).has('static')) return () => {};
  const source = new EventSource(url);
  let timer: ReturnType<typeof setTimeout>;
  source.onopen = () => onChange();
  source.onmessage = event => {
    try {
      if (JSON.parse(event.data).type !== 'change') return;
      clearTimeout(timer);
      timer = setTimeout(onChange, 250);
    } catch { /* Ignore malformed server events. */ }
  };
  return () => { clearTimeout(timer); source.close(); };
}
