// Adapted from https://uiverse.io/forgingdestiny/brave-fireant-72
// Copyright (c) 2026 forgingdestiny (Matt Majewski). See THIRD_PARTY_LICENSES.md.
export function Loader({label='正在加载…'}: {label?:string}) {
  return <div className="empty" role="status"><div className="uiverse-loader" aria-hidden="true">{[0,1,2,3,4].map(i=><span key={i} style={{animationDelay:`${i * 0.1}s`}}/>)}</div><span>{label}</span></div>;
}
