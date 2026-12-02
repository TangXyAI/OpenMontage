export function activityRows(events) {
  const open = new Map(); const rows = [];
  for (const ev of events) {
    const key = `${ev.tool}:${ev.scene_id || ''}`;
    if (ev.event === 'start') {
      const slot = open.get(key) || {count:0, ev}; slot.count++; slot.ev=ev; open.set(key,slot);
    } else {
      const slot=open.get(key); if (slot && --slot.count<=0) open.delete(key);
      rows.push(ev);
    }
  }
  for (const slot of open.values()) rows.push(slot.ev);
  return rows.sort((a,b)=>String(a.ts).localeCompare(String(b.ts))).slice(-10).reverse();
}
