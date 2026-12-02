const array = value => Array.isArray(value) ? value : [];
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
export function normalize(data) {
  const media = object(data.media);
  const board = object(data.storyboard);
  const storyboard = Array.isArray(board.scenes) ? {...board, scenes:board.scenes.filter(scene=>scene && typeof scene==='object').map(scene=>({...scene,takes:array(scene.takes),audio:array(scene.audio),required_assets:array(scene.required_assets)}))} : null;
  return {...data, pipeline:object(data.pipeline), stages:array(data.stages).filter(stage=>stage && typeof stage==='object').map(stage=>({...stage,produces:array(stage.produces),artifacts:object(stage.artifacts)})), artifacts:object(data.artifacts), media:{...media,renders:array(media.renders),snapshots:array(media.snapshots),music:array(media.music)}, storyboard, events:array(data.events).filter(event=>event && typeof event==='object')};
}
