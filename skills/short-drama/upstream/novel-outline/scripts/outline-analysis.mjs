// Shared, browser-safe outline calculations used by both the HTML report and Dashboard.

export const CHARACTER_TIERS = ['lead', 'support', 'functional'];
export const TIER_LABELS = { lead: '主角组', support: '重要配角', functional: '功能性角色' };
/** AI 短剧的角色资产量折算——资产清单按这个自动汇总，不让模型写。 */
export const TIER_ASSET_SPEC = {
  lead: '全套角色设定图 + 逐镜一致性核对',
  support: '半身参考图，关键戏核对',
  functional: '提示词直出，松散一致即可',
};

export const DEFAULT_THRESHOLDS = {
  maxLeads: 5,          // 主角组上限（男女主 + 主反派）
  maxSupport: 10,       // 有名字的重要配角上限
  maxFunctional: 10,    // 功能性角色上限（占脸不占名，name 用称呼标签）
  maxBeatGap: 3,        // 相邻爽点最大间隔（集）
  maxProps: 8,          // 叙事道具上限。跟主角数量一个量级——收多了就不是叙事道具，
                        //   是场景陈设，那归 novel-art 的场景锚点管
  // maxPrimaryScenes 不在这里——它随集数动态，见 primarySceneCap()
};

/**
 * 主场景上限随集数走。
 *
 * 这是给 **AI 短剧**定的数，不是实景剧组的数——场景是生成的，没有搭景钱，
 * 「≤ 5」那种实景经济学在这里不成立。上限守的只剩两件事：每个主场景的
 * **跨集一致性资产**（环境参考图、光照基调），以及观众的空间认知负担。
 * 所以放得宽：观赏性直接吃场景多样性，别为省不存在的钱把戏憋在一个屋里。
 *
 *   上限 = clamp(4 + ⌈集数 / 10⌉, 5, 15)
 *
 * 锚点：6 集微型剧 5 个；60 集 10 个；110 集以上封顶 15。
 * `params.thresholds.maxPrimaryScenes` 显式给了就用给的，动态值只是缺省。
 */
export function primarySceneCap(episodes) {
  if (!Number.isInteger(episodes) || episodes < 1) return 8; // 没有集数信息给个居中值
  return Math.max(5, Math.min(15, 4 + Math.ceil(episodes / 10)));
}

/**
 * 生成难点关键词表：梗概里扫到就必须进该集的 warnings。
 * 宁可多报不可漏报——预警清单的意义就是拍摄前有人看过一眼。
 */
export const RISK_PATTERNS = {
  雨戏: /雨/,
  肢体接触: /吻|拥抱|相拥|牵手|贴身|扭打|搂/,
  人群: /人群|围观|众人|满堂|满座|集市|人山/,
  手部特写: /手部|指尖|十指|特写.{0,4}手/,
};

/** 梗概必须是叙述体——出现引号对白就是在写剧本，越界。 */
const DIALOGUE_RE = /「|」|『|』|“|”/;

/* ------------------------------------------------------------------ */
/* chunk — 按章节分卷                                                   */
/* ------------------------------------------------------------------ */
/*
 * 长篇（80 万字级）塞不进上下文，两层 map-reduce：
 * 章 → 卷（每卷 N 章出一份中间摘要）→ 全书。
 * 识别不出章节标题就退回按字数切。
 */

export const CHAPTER_RE =
  /^[ \t　]*(第[0-9零一二三四五六七八九十百千两]+[章回节卷部][^\n]*|楔子[^\n]*|序章[^\n]*|尾声[^\n]*|番外[^\n]*|Chapter\s+\d+[^\n]*)$/gm;


export const thText = (s) => typeof s === 'string' && s.trim();

export function thresholdsOf(outline) {
  const explicit = outline?.params?.thresholds ?? {};
  const th = { ...DEFAULT_THRESHOLDS, ...explicit };
  if (explicit.maxPrimaryScenes === undefined) th.maxPrimaryScenes = primarySceneCap(outline?.params?.episodes);
  return th;
}

/** 每集的正文字段，关键词扫描和对白检查都扫这三栏。 */
const EP_TEXT_FIELDS = ['synopsis', 'hook', 'suspense'];

export function gateReport(outline) {
  const th = thresholdsOf(outline);
  const gates = [];
  // enKey：中文标签会随条件变化的门（目前只有 refs），英文查表要另给一个键。
  // 门 id 保持稳定不动——它是日志与下游对账的凭据。
  const add = (id, label, ok, detail = '', enKey = null) =>
    gates.push({ id, label, ok, detail, ...(enKey ? { enKey } : {}) });

  const chars = Array.isArray(outline?.characters) ? outline.characters : [];
  const scenes = Array.isArray(outline?.scenes) ? outline.scenes : [];
  const beats = Array.isArray(outline?.beats) ? outline.beats : [];
  const eps = Array.isArray(outline?.episodes) ? outline.episodes : [];
  const total = outline?.params?.episodes ?? eps.length;
  // props 是后加的字段。**没有这个字段的旧大纲要照常通过**——两道相关的门
  // 都明说跳过而不是报错，否则每一份存量 outline.json 一升级就全红。
  const hasProps = Array.isArray(outline?.props);
  const props = hasProps ? outline.props : [];

  // G1a–G1c 角色分档上限。主角组还要求至少 1 人——没有主角的剧不成立
  const tierCap = { lead: th.maxLeads, support: th.maxSupport, functional: th.maxFunctional };
  for (const tier of CHARACTER_TIERS) {
    const n = chars.filter((c) => c?.tier === tier).length;
    const needMin = tier === 'lead';
    add(
      `${tier}-cap`,
      `${TIER_LABELS[tier]} ${needMin ? `1–${tierCap[tier]}` : `≤ ${tierCap[tier]}`} 人`,
      (needMin ? n >= 1 : true) && n <= tierCap[tier],
      `${n} 位`,
    );
  }

  // G2 主场景上限
  const primary = scenes.filter((s) => s?.primary);
  add('scene-cap', `主场景 ≤ ${th.maxPrimaryScenes}`, scenes.length > 0 && primary.length <= th.maxPrimaryScenes, `${primary.length} 个`);

  // G2b 叙事道具上限。只收有特写、跨集、承载剧情的那几件；数量失控说明把场景
  // 陈设也收进来了。没有 props 字段的旧大纲明说跳过，不判失败。
  add(
    'prop-cap',
    `叙事道具 ≤ ${th.maxProps} 件`,
    !hasProps || props.length <= th.maxProps,
    hasProps ? `${props.length} 件` : '大纲没有 props 字段，跳过',
  );

  // 场景/角色使用统计（G3、G10 共用）。
  // 只给已登记的 id 计数——未知 id 塞进索引会让「引用不存在」那道门形同虚设。
  const sceneUse = new Map(scenes.map((s) => [s?.id, 0]));
  const charUse = new Map(chars.map((c) => [c?.id, 0]));
  const propUse = new Map(props.map((pr) => [pr?.id, 0]));
  for (const e of eps) {
    for (const id of e?.sceneIds ?? []) if (sceneUse.has(id)) sceneUse.set(id, sceneUse.get(id) + 1);
    for (const id of e?.characterIds ?? []) if (charUse.has(id)) charUse.set(id, charUse.get(id) + 1);
    for (const id of e?.propIds ?? []) if (propUse.has(id)) propUse.set(id, propUse.get(id) + 1);
  }

  // G3 一次性场景要有规避方案
  const onceNoPlan = scenes.filter((s) => sceneUse.get(s?.id) === 1 && !thText(s?.reusePlan));
  add(
    'once-scene',
    '一次性场景已标注规避方案',
    eps.length > 0 && onceNoPlan.length === 0,
    onceNoPlan.length ? `缺：${onceNoPlan.map((s) => s.name ?? s.id).join('、')}` : '',
  );

  // G4 爽点间隔 ≤ N，首尾无真空
  const beatEps = [...new Set(beats.map((b) => b?.episode).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
  let gapOk = beatEps.length > 0 && total > 0;
  let gapDetail = '';
  if (gapOk) {
    if (beatEps[0] > th.maxBeatGap) {
      gapOk = false;
      gapDetail = `开头 ${beatEps[0] - 1} 集真空`;
    }
    for (let i = 1; i < beatEps.length && gapOk; i++) {
      if (beatEps[i] - beatEps[i - 1] > th.maxBeatGap) {
        gapOk = false;
        gapDetail = `第 ${beatEps[i - 1]}–${beatEps[i]} 集之间断档`;
      }
    }
    if (gapOk && total - beatEps[beatEps.length - 1] >= th.maxBeatGap) {
      gapOk = false;
      gapDetail = `结尾 ${total - beatEps[beatEps.length - 1]} 集真空`;
    }
  }
  add('beat-gap', `爽点间隔 ≤ ${th.maxBeatGap} 集，无真空区`, gapOk, gapDetail);

  // G5 第 1 集有钩子
  add('ep1-hook', '第 1 集有钩子', eps.length > 0 && thText(eps[0]?.hook), '');

  // G6 大爆点不能到最后一集才第一次出现
  const majors = beats.filter((b) => (b?.weight ?? 'minor') === 'major').map((b) => b.episode);
  add(
    'major-early',
    '大爆点不在最后一集才首次出现',
    majors.length > 0 && Math.min(...majors) < total,
    majors.length ? `最早在第 ${Math.min(...majors)} 集` : '没有 major 爽点',
  );

  // G7 每集三栏齐全（钩子/悬念必填）
  const incomplete = eps.filter((e) => !EP_TEXT_FIELDS.every((f) => thText(e?.[f])));
  add(
    'ep-fields',
    '每集梗概三栏齐全（含【钩子】【悬念】）',
    eps.length > 0 && incomplete.length === 0,
    incomplete.length ? `缺栏：第 ${incomplete.map((e) => e.ep).join('、')} 集` : '',
  );

  // G8 三人以上同框要有拆解方案
  const crowdBad = eps.filter((e) => (e?.characterIds?.length ?? 0) >= 3 && !thText(e?.crowdPlan));
  add(
    'crowd-plan',
    '三人以上同框已标注拆解方案',
    crowdBad.length === 0,
    crowdBad.length ? `缺：第 ${crowdBad.map((e) => e.ep).join('、')} 集` : '',
  );

  // G9 生成难点进预警清单（关键词扫描，宁可多报）
  const riskBad = [];
  for (const e of eps) {
    const text = EP_TEXT_FIELDS.map((f) => e?.[f] ?? '').join(' ');
    for (const [risk, re] of Object.entries(RISK_PATTERNS)) {
      if (re.test(text) && !(e?.warnings ?? []).includes(risk)) riskBad.push(`第 ${e.ep} 集缺「${risk}」`);
    }
  }
  add('risk-flag', '生成难点已进预警清单', eps.length > 0 && riskBad.length === 0, riskBad.join('；'));

  // G10 引用完整：ID 都存在、没有失业角色、没有空转场景
  const refBad = [];
  for (const e of eps) {
    for (const id of e?.sceneIds ?? []) if (!sceneUse.has(id)) refBad.push(`第 ${e.ep} 集引用了不存在的场景 ${id}`);
    for (const id of e?.characterIds ?? []) if (!charUse.has(id)) refBad.push(`第 ${e.ep} 集引用了不存在的角色 ${id}`);
    if (hasProps) {
      for (const id of e?.propIds ?? []) if (!propUse.has(id)) refBad.push(`第 ${e.ep} 集引用了不存在的道具 ${id}`);
    }
  }
  for (const b of beats) {
    if (Number.isInteger(b?.episode) && (b.episode < 1 || b.episode > total)) {
      refBad.push(`爽点 ${b.id} 落在不存在的第 ${b.episode} 集`);
    }
  }
  for (const [id, n] of charUse) if (n === 0) refBad.push(`角色 ${id} 从未在任何一集出现`);
  for (const [id, n] of sceneUse) if (n === 0) refBad.push(`场景 ${id} 从未被用到`);
  if (hasProps) {
    for (const [id, n] of propUse) if (n === 0) refBad.push(`道具 ${id} 从未在任何一集出现`);
    // 道具关联的爽点必须真的存在——beatIds 指错等于这件道具没有戏剧理由
    const beatIds = new Set(beats.map((b) => b?.id));
    for (const pr of props) {
      for (const bid of pr?.beatIds ?? []) {
        if (!beatIds.has(bid)) refBad.push(`道具 ${pr.id} 关联了不存在的爽点 ${bid}`);
      }
    }
  }
  add(
    'refs',
    hasProps ? '场景/角色/道具引用完整，无失业角色、无空转场景、无零集道具' : '场景/角色引用完整，无失业角色、无空转场景',
    eps.length > 0 && refBad.length === 0,
    refBad.join('；'),
    hasProps ? 'refs-props' : null,
  );

  // G11 梗概是叙述体
  const dlgBad = eps.filter((e) => EP_TEXT_FIELDS.some((f) => DIALOGUE_RE.test(e?.[f] ?? '')));
  add(
    'no-dialogue',
    '梗概是叙述体，无引号对白',
    dlgBad.length === 0,
    dlgBad.length ? `第 ${dlgBad.map((e) => e.ep).join('、')} 集出现引号` : '',
  );

  return gates;
}

/* ------------------------------------------------------------------ */

export function computeAssets(outline) {
  const eps = Array.isArray(outline?.episodes) ? outline.episodes : [];

  const scenes = (outline?.scenes ?? []).map((s) => {
    const episodes = eps.filter((e) => (e?.sceneIds ?? []).includes(s.id)).map((e) => e.ep);
    return { id: s.id, name: s.name, primary: !!s.primary, uses: episodes.length, episodes, reusePlan: s.reusePlan ?? null };
  });

  const characters = (outline?.characters ?? []).map((c) => {
    const episodes = eps.filter((e) => (e?.characterIds ?? []).includes(c.id)).map((e) => e.ep);
    return { id: c.id, name: c.name, role: c.role, tier: c.tier, uses: episodes.length, episodes };
  });

  // 道具跟场景同一个套路：分集既然带了 propIds，清单就是纯汇总。
  // 没有 props 字段的旧大纲返回空数组，调用方按空处理即可。
  const props = (outline?.props ?? []).map((pr) => {
    const episodes = eps.filter((e) => (e?.propIds ?? []).includes(pr.id)).map((e) => e.ep);
    return {
      id: pr.id, name: pr.name, function: pr.function ?? '',
      uses: episodes.length, episodes, beatIds: pr.beatIds ?? [],
    };
  });

  // 角色资产量折算：每档要备多少张脸、备到什么程度
  const castPlan = CHARACTER_TIERS.map((tier) => {
    const members = (outline?.characters ?? []).filter((c) => c?.tier === tier);
    return { tier, label: TIER_LABELS[tier], count: members.length, names: members.map((c) => c.name), spec: TIER_ASSET_SPEC[tier] };
  });

  const warnings = {};
  for (const e of eps) {
    for (const w of e?.warnings ?? []) {
      (warnings[w] ??= []).push(e.ep);
    }
  }

  const beatsByType = {};
  for (const b of outline?.beats ?? []) {
    (beatsByType[b.type] ??= []).push(b.episode);
  }

  return { scenes, characters, props, castPlan, warnings, beatsByType };
}

/* ------------------------------------------------------------------ */
