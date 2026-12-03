export function stagingCore() {
  const SIDES = ['north', 'east', 'south', 'west', 'on'];
  const POSTURES = ['sit', 'stand'];
  const FACINGS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  /** 人站在一件东西边上时，离它的边多远。 */
  const PLAN_GAP = 0.04;
  /** 同一件东西同一侧的两个人，along 至少差这么多才不算叠在一处。 */
  const MIN_APART = 0.12;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  const ZH_SIDE = { north: '北侧', east: '东侧', south: '南侧', west: '西侧' };
  const ZH_FACING = {
    north: '北', northeast: '东北', east: '东', southeast: '东南', south: '南', southwest: '西南', west: '西', northwest: '西北',
  };
  /** 东西两侧沿南北排，南北两侧沿东西排。 */
  const runsNorthSouth = (side) => side === 'east' || side === 'west';

  /** 从正上方看是圆的（圆桌、圆地毯）：画成圆，人围着它一圈。没写 round 就看名字。 */
  const isRound = (i) => (typeof i.round === 'boolean' ? i.round : /圆|round|circular|oval/i.test(`${i.name} ${i.alt ?? ''}`));

  function alongWord(side, along, lang) {
    if (side === 'on') return '';
    const third = along < 1 / 3 ? 0 : along > 2 / 3 ? 2 : 1;
    if (runsNorthSouth(side)) {
      return lang === 'zh' ? ['靠北', '中段', '靠南'][third] : ['toward the north end', 'in the middle', 'toward the south end'][third];
    }
    return lang === 'zh' ? ['靠西', '', '靠东'][third] : ['toward the west end', '', 'toward the east end'][third];
  }

  /**
   * 一个人的位置写成一句走位：「胡二爷坐在左舷长坐板上，面朝东」。`after` 是同一件东西
   * 同一侧排在他前面的那个人（「…东侧中段、胡二爷南侧」），落在同一段里也说得清先后。
   */
  function placeSentence(p, lang, after, itemName) {
    const thing = itemName ?? p.item;
    if (!p.present || !p.item || !thing) return null;
    const step = runsNorthSouth(p.side) ? 'south' : 'east';
    if (lang === 'zh') {
      const verb = p.posture === 'sit' ? '坐在' : '站在';
      const where = p.side === 'on'
        ? `${thing}上`
        : `${thing}${ZH_SIDE[p.side]}${alongWord(p.side, p.along, 'zh')}${after ? `、${after.name}${step === 'south' ? '南' : '东'}侧` : ''}`;
      return `${p.name}${verb}${where}，面朝${ZH_FACING[p.facing] ?? p.facing}`;
    }
    const verb = p.posture === 'sit' ? 'sits' : 'stands';
    const where = p.side === 'on'
      ? `on the ${thing}`
      : [`on the ${p.side} side of the ${thing}`, alongWord(p.side, p.along, 'en'), after ? `just ${step} of ${after.name}` : '']
          .filter(Boolean).join(', ');
    return `${p.name} ${verb} ${where}, facing ${p.facing}`;
  }

  /** 同一件东西同一侧，每个人前面紧挨着的是谁（按 along 排）。 */
  function neighbours(places) {
    const groups = new Map();
    for (const p of places) {
      if (!p.present || !p.item || p.side === 'on') continue;
      const key = `${p.item}:${p.side}`;
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    const before = new Map();
    for (const list of groups.values()) {
      const sorted = [...list].sort((a, b) => a.along - b.along);
      sorted.forEach((p, i) => { if (i > 0) before.set(p.id, sorted[i - 1]); });
    }
    return before;
  }

  function extrasSentence(s, lang) {
    const where = (s.extrasWhere ?? '').trim();
    if (!(s.extras > 0)) return lang === 'zh' ? '其余座位空着，没有其他人' : 'every other seat is empty and nobody else is there';
    return lang === 'zh'
      ? `另有 ${s.extras} 名群演${where ? `在${where}` : ''}，只作背景`
      : `${s.extras} extra${s.extras === 1 ? '' : 's'}${where ? ` ${where}` : ''}, background only`;
  }

  /**
   * 这一场的开场走位：在场的每个人一句，按站位表的顺序，最后一句交代还有没有别人。
   * 分镜这一场第一段的开场走位就照抄它。`nameIn` 把东西的名字换成另一种语言。
   */
  function stagingBlocking(scene, lang, nameIn) {
    const places = (scene.places ?? []).filter((p) => p.present && p.item);
    const before = neighbours(places);
    const clauses = places
      .map((p) => placeSentence(p, lang, before.get(p.id), nameIn ? nameIn(p.item) : p.item))
      .filter(Boolean);
    if (!clauses.length) return null;
    clauses.push(extrasSentence(scene, lang));
    return lang === 'zh' ? `${clauses.join('；')}。` : `${clauses.join('; ')}.`;
  }

  /** 面朝他所在的那件东西：在它东侧就面朝西。在它上面就面朝房间——背对它靠着的那面墙，不靠墙就朝南（机位）。 */
  function defaultFacing(side, item) {
    if (side === 'east') return 'west';
    if (side === 'west') return 'east';
    if (side === 'north') return 'south';
    if (side === 'south') return 'north';
    if (!item) return 'south';
    const cx = (item.plan[0] + item.plan[2]) / 2;
    if (cx < 0.25) return 'east';
    if (cx > 0.75) return 'west';
    return 'south';
  }

  /*
   * 圆的东西一侧是四分之一圈，along 沿这段弧走，跟沿直边走一样：南侧是下面那段，从西南（0）
   * 到东南（1）；东侧是右边那段，从东北（0）到东南（1）。角度在平面上量，y 朝下：0 是东、90 是南。
   */
  const ARC_START = { south: 135, west: 225, north: 225, east: -45 };
  const ARC_TURN = { south: -90, west: -90, north: 90, east: 90 };

  function arcPlace(deg) {
    const a = ((deg % 360) + 360) % 360;
    if (a > 45 && a <= 135) return { side: 'south', along: (135 - a) / 90 };
    if (a > 135 && a <= 225) return { side: 'west', along: (225 - a) / 90 };
    if (a > 225 && a <= 315) return { side: 'north', along: (a - 225) / 90 };
    return { side: 'east', along: ((a > 315 ? a - 360 : a) + 45) / 90 };
  }

  /** 一个位置画在平面上的哪一点。 */
  function placePoint(item, side, along, spread = 0) {
    const [x0, y0, x1, y1] = item.plan;
    const t = clamp01(along ?? 0.5);
    if (side !== 'on' && isRound(item)) {
      const deg = ((ARC_START[side] + ARC_TURN[side] * t) * Math.PI) / 180;
      return {
        x: clamp01((x0 + x1) / 2 + ((x1 - x0) / 2 + PLAN_GAP) * Math.cos(deg)),
        y: clamp01((y0 + y1) / 2 + ((y1 - y0) / 2 + PLAN_GAP) * Math.sin(deg)),
      };
    }
    let p;
    if (side === 'north') p = { x: x0 + (x1 - x0) * t, y: y0 - PLAN_GAP };
    else if (side === 'south') p = { x: x0 + (x1 - x0) * t, y: y1 + PLAN_GAP };
    else if (side === 'west') p = { x: x0 - PLAN_GAP, y: y0 + (y1 - y0) * t };
    else if (side === 'east') p = { x: x1 + PLAN_GAP, y: y0 + (y1 - y0) * t };
    // 在它上面：放在中间，几个人就并排
    else p = { x: (x0 + x1) / 2 + (x1 - x0) * 0.2 * spread, y: (y0 + y1) / 2 };
    return { x: clamp01(p.x), y: clamp01(p.y) };
  }

  /**
   * 每个在场的人画在平面上的哪一点，按句子里说的（东西、哪一侧、沿着多远）算——画出来的跟写出来的
   * 永远是一回事。几个人在同一件东西上就并排。东西不在 items 里的人没有点。
   */
  function placePoints(places, items) {
    const byName = new Map(items.map((i) => [i.name, i]));
    const onSoFar = new Map();
    const out = new Map();
    for (const p of places) {
      const it = p.present && p.item ? byName.get(p.item) : undefined;
      if (!it) continue;
      let spread = 0;
      if (p.side === 'on') {
        const k = onSoFar.get(it.name) ?? 0;
        onSoFar.set(it.name, k + 1);
        spread = k === 0 ? 0 : k % 2 ? (k + 1) / 2 : -k / 2;
      }
      out.set(p.id, placePoint(it, p.side, p.along, spread));
    }
    return out;
  }

  /**
   * 拖到平面上某一点松手，人落在哪：落在能坐能站的东西里面（最小的那件）就在它上面；否则落在
   * 最近那件东西最近的一侧、沿这一侧多远——松在桌面上就是桌子最近的那条边。
   */
  function nearestPlace(pt, items) {
    const inside = (b) => pt.x >= b[0] && pt.x <= b[2] && pt.y >= b[1] && pt.y <= b[3];
    const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
    const seat = items.filter((i) => i.on && inside(i.plan)).sort((a, b) => area(a.plan) - area(b.plan))[0];
    if (seat) return { item: seat.name, side: 'on', along: 0.5 };
    let best = null;
    for (const i of items) {
      const [x0, y0, x1, y1] = i.plan;
      if (isRound(i)) {
        const rx = (x1 - x0) / 2 || 0.001;
        const ry = (y1 - y0) / 2 || 0.001;
        const dx = pt.x - (x0 + x1) / 2;
        const dy = pt.y - (y0 + y1) / 2;
        const deg = Math.atan2(dy / ry, dx / rx);
        const d = Math.hypot(dx - rx * Math.cos(deg), dy - ry * Math.sin(deg));
        const bias = (dx / rx) ** 2 + (dy / ry) ** 2 <= 1 ? -1 + area(i.plan) * 0.01 : 0;
        if (!best || d + bias < best.d) best = { item: i.name, ...arcPlace((deg * 180) / Math.PI), d: d + bias };
        continue;
      }
      const cx = Math.min(x1, Math.max(x0, pt.x));
      const cy = Math.min(y1, Math.max(y0, pt.y));
      const sides = [
        ['north', Math.hypot(pt.x - cx, pt.y - y0), clamp01((pt.x - x0) / (x1 - x0 || 1))],
        ['south', Math.hypot(pt.x - cx, pt.y - y1), clamp01((pt.x - x0) / (x1 - x0 || 1))],
        ['west', Math.hypot(pt.x - x0, pt.y - cy), clamp01((pt.y - y0) / (y1 - y0 || 1))],
        ['east', Math.hypot(pt.x - x1, pt.y - cy), clamp01((pt.y - y0) / (y1 - y0 || 1))],
      ];
      // 点在某件东西里面就算它最近，不管哪条边；两件都罩着它时取小的那件
      const bias = inside(i.plan) ? -1 + area(i.plan) * 0.01 : 0;
      for (const [side, d, along] of sides) {
        if (!best || d + bias < best.d) best = { item: i.name, side, along, d: d + bias };
      }
    }
    return best ? { item: best.item, side: best.side, along: best.along } : null;
  }

  /**
   * 拖动后这个人怎么变：换了东西或换了一侧就转过去面朝它；落在能坐的东西上就坐下；
   * 原来不在场、刚拖进来的人站着。
   */
  function moveTo(place, target, items) {
    const it = items.find((i) => i.name === target.item);
    const turned = !place.present || target.side !== place.side || target.item !== place.item;
    return {
      ...place,
      present: true,
      item: target.item,
      side: target.side,
      along: target.side === 'on' ? 0.5 : Math.round(target.along * 100) / 100,
      posture: target.side === 'on' && it?.on ? 'sit' : !place.present ? 'stand' : place.posture ?? 'stand',
      facing: turned ? defaultFacing(target.side, it) : place.facing,
    };
  }

  /**
   * 一场的站位哪里不对：质量门按 gate 汇总，报告页面上改一下就重算一遍。
   * `location` 是这一场所在地点的认图结果。
   */
  function sceneProblems(scene, location, lang = 'zh') {
    const zh = lang === 'zh';
    const out = [];
    const add = (gate, text) => out.push({ gate, text });
    const items = location?.items ?? [];
    const things = new Map(items.map((i) => [i.name, i]));
    const cast = scene.cast ?? [];
    const places = scene.places ?? [];
    const ids = places.map((p) => p.id);
    const castIds = cast.map((c) => c.id);
    const missing = cast.filter((c) => !ids.includes(c.id)).map((c) => c.name);
    if (missing.length) add('cast-complete', zh ? `站位表里少了：${missing.join('、')}` : `missing from the places: ${missing.join(', ')}`);
    const extra = places.filter((p) => !castIds.includes(p.id)).map((p) => p.name ?? p.id);
    if (extra.length) add('cast-complete', zh ? `出场人物表以外的人：${extra.join('、')}` : `not in the scene's cast: ${extra.join(', ')}`);
    const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (twice.length) add('cast-complete', zh ? `同一个人写了两次：${[...new Set(twice)].join('、')}` : `listed twice: ${[...new Set(twice)].join(', ')}`);

    const undecided = places.filter((p) => typeof p.present !== 'boolean').map((p) => p.name);
    if (undecided.length) add('present-set', zh ? `还没定开场在不在：${undecided.join('、')}` : `not yet said whether they are there at the opening: ${undecided.join(', ')}`);
    else if (places.length && !places.some((p) => p.present)) add('present-set', zh ? '开场一个人都不在' : 'nobody is there when the scene opens');

    for (const p of places) {
      if (p.present === false) {
        if (p.item != null || p.side != null || p.along != null) {
          add('place-valid', zh ? `${p.name} 开场不在，item、side、along 要空着` : `${p.name} is not there at the opening: leave item, side and along empty`);
        }
        continue;
      }
      if (p.present !== true) continue;
      const it = things.get(p.item);
      if (!it) add('place-valid', zh ? `${p.name} 站的「${p.item ?? ''}」不在这个地点认出来的东西里` : `${p.name}'s "${p.item ?? ''}" is not one of the things read off this place`);
      if (!SIDES.includes(p.side)) add('place-valid', zh ? `${p.name} 的 side 要是 north / east / south / west / on` : `${p.name}'s side must be north / east / south / west / on`);
      else if (p.side === 'on' && it && !it.on) add('place-valid', zh ? `${p.name} 写了在「${p.item}」上，可它上面不能坐也不能站，写它的哪一侧` : `${p.name} is on the "${p.item}", which nobody can sit or stand on: say which side`);
      if (p.side !== 'on' && !(typeof p.along === 'number' && p.along >= 0 && p.along <= 1)) {
        add('place-valid', zh ? `${p.name} 的 along 要是 0 到 1 之间的数` : `${p.name}'s along must be a number from 0 to 1`);
      }
      if (!POSTURES.includes(p.posture)) add('place-valid', zh ? `${p.name} 的 posture 要是 sit 或 stand` : `${p.name}'s posture must be sit or stand`);
      if (!FACINGS.includes(p.facing)) add('place-valid', zh ? `${p.name} 的 facing 要是八个方位之一` : `${p.name}'s facing must be one of the eight directions`);
    }

    const sideGroups = new Map();
    for (const p of places) {
      if (p.present !== true || !things.has(p.item) || p.side === 'on' || typeof p.along !== 'number') continue;
      const key = `${p.item}:${p.side}`;
      sideGroups.set(key, [...(sideGroups.get(key) ?? []), p]);
    }
    for (const list of sideGroups.values()) {
      const sorted = [...list].sort((a, b) => a.along - b.along);
      for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i - 1];
        const b = sorted[i];
        if (b.along - a.along < MIN_APART) {
          add('no-overlap', zh
            ? `${a.name} 和 ${b.name} 叠在「${b.item}」${ZH_SIDE[b.side]}同一处，沿这一侧拉开`
            : `${a.name} and ${b.name} stand on one spot on the ${b.side} side of the "${b.item}": spread them along it`);
        }
      }
    }

    if (!(Number.isInteger(scene.extras) && scene.extras >= 0)) add('extras', zh ? '群演人数要是 0 或正整数（剧本没写有别人就是 0）' : 'extras must be 0 or a whole number (0 when the script names nobody else)');
    else if (scene.extras > 0 && !(scene.extrasWhere ?? '').trim()) add('extras', zh ? `有 ${scene.extras} 名群演，没写他们在哪` : `${scene.extras} extras, but not where they are`);
    else if (scene.extras === 0 && (scene.extrasWhere ?? '').trim()) add('extras', zh ? '没有群演，extrasWhere 要空着' : 'no extras: leave extrasWhere empty');
    return out;
  }

  return {
    SIDES, POSTURES, FACINGS, PLAN_GAP, MIN_APART, ZH_FACING,
    isRound, placeSentence, extrasSentence, stagingBlocking, defaultFacing,
    placePoint, placePoints, nearestPlace, moveTo, sceneProblems,
  };
}
