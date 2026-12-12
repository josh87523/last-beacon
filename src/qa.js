// Localhost-only QA controls. Fixtures are labeled; ordinary play never imports this module.
export function installQA(api) {
  const { game, world, reset, refresh, ENEMIES, pathPosition } = api;
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;bottom:210px;right:12px;z-index:8;background:#27343eee;padding:6px;border:1px dashed #a5bdc9;font-size:10px;display:flex;gap:5px;flex-wrap:wrap;max-width:460px';
  panel.id = 'qa-controls';
  panel.innerHTML =
    '<span>本地测试场景</span><button id="qa-v2">V2模型与分支</button><button id="qa-boss">Boss近景</button><button id="qa-skill">技能演示</button><button id="qa-record">录制技能</button><button id="qa-manage">战中操作场景</button><button id="qa-live-record">录制战中操作</button><span id="qa-status"></span><button id="qa-reset">恢复新局</button>';
  document.body.append(panel);

  const fixture = () => {
    reset();
    game.wave = 9;
    game.start();
    game.spawned = game.schedule.length;
    game.towers = [
      { id: 90, type: 'gun', pad: 4, level: 2, invested: 100, cooldown: 0, shots: 0 },
      { id: 91, type: 'net', pad: 3, level: 1, invested: 40, cooldown: 0, shots: 0 },
      { id: 92, type: 'mortar', pad: 8, level: 1, invested: 100, cooldown: 0, shots: 0 },
    ];
    game.parts = 220;
    game.baseCapacity = 20;
    game.bossSpawned = true;
    game.bossDefeated = false;
    game.enemies = [];
    game.events = [];
  };

  const add = (kind, d) => {
    const def = ENEMIES[kind];
    const e = {
      ...def,
      id: game.nextId++,
      kind,
      distance: d,
      ...pathPosition(d),
      hp: def.hp,
      maxHp: def.hp,
      shield: def.shield || 0,
      maxShield: def.shield || 0,
      slow: 0,
      slowUntil: 0,
      freeze: 0,
      hit: 0,
      resolved: false,
      atTower: false,
      impactCD: 0,
    };
    game.enemies.push(e);
    return e;
  };

  document.getElementById('qa-v2').onclick = () => {
    reset();
    game.wave = 5;
    game.start();
    game.spawned = game.schedule.length;
    game.baseCapacity = 30;
    game.parts = 350;
    game.towers = [
      { id: 201, type: 'gun', pad: 0, level: 3, branch: 'rapid', invested: 208, cooldown: 0, shots: 0 },
      { id: 202, type: 'gun', pad: 1, level: 2, invested: 113, cooldown: 0, shots: 0 },
      { id: 203, type: 'mortar', pad: 2, level: 3, branch: 'cluster', invested: 315, cooldown: 0, shots: 0 },
      { id: 204, type: 'net', pad: 3, level: 3, branch: 'freeze', invested: 145, cooldown: 0, shots: 0, freezeCD: 0 },
      { id: 205, type: 'arc', pad: 4, level: 3, branch: 'chain', invested: 347, cooldown: 0, shots: 0 },
      { id: 206, type: 'relay', pad: 5, level: 3, invested: 85, cooldown: 0, shots: 0 },
    ];
    game.enemies = [];
    add('raider', 7);
    add('shield', 11);
    add('healer', 14);
    add('jammer', 17);
    game.paused = true;
    world.overview();
    refresh();
    document.getElementById('qa-status').textContent = `模型已加载：${world.models?.loadedCount ?? 0} 个`;
  };

  document.getElementById('qa-boss').onclick = () => {
    fixture();
    const boss = add('boss', 20);
    add('green', 5);
    add('red', 7);
    add('purple', 9);
    game.paused = true;
    world.locate(boss.x, boss.z);
    world.zoomTo(2.5);
    refresh();
    requestAnimationFrame(() => {
      const model = world.enemyMeshes.get(boss.id);
      let heads = 0;
      let legs = 0;
      model?.traverse?.((o) => {
        if (o.userData?.part === 'head') heads++;
        if (o.userData?.part === 'leg') legs++;
      });
      document.getElementById('qa-status').textContent = `模型核对：${heads}头 / ${legs}腿`;
    });
  };

  document.getElementById('qa-skill').onclick = () => {
    fixture();
    for (let i = 0; i < 5; i++) add(i % 2 ? 'purple' : 'red', 14 + i * 0.35);
    add('boss', 7);
    world.overview();
    world.zoomTo(1.3);
    game.overdrive();
    const p = pathPosition(16);
    game.beginAim();
    game.strike(p.x, p.z);
    refresh();
  };

  document.getElementById('qa-record').onclick = () => {
    const status = document.getElementById('qa-status');
    if (!window.MediaRecorder) {
      status.textContent = '当前浏览器不支持录制';
      return;
    }
    reset();
    fixture();
    for (let i = 0; i < 5; i++) add(i % 2 ? 'purple' : 'red', 14 + i * 0.35);
    add('boss', 7);
    world.overview();
    world.zoomTo(1.25);
    game.paused = true;
    const stream = document.getElementById('world').captureStream(30);
    const chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      try {
        const r = await fetch('/__qa_recording', { method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: new Blob(chunks, { type: 'video/webm' }) });
        status.textContent = r.ok ? '技能录屏已保存' : '请使用tests/serve-qa.py录制';
      } catch {
        status.textContent = '录屏保存失败';
      }
      stream.getTracks().forEach((t) => t.stop());
    };
    recorder.start();
    status.textContent = '录制中（8秒）';
    setTimeout(() => {
      game.paused = false;
      game.overdrive();
      const p = pathPosition(16);
      game.beginAim();
      game.strike(p.x, p.z);
    }, 650);
    setTimeout(() => recorder.stop(), 8000);
  };

  const managementFixture = () => {
    reset();
    game.wave = 3;
    game.start();
    const leak = game.spawn('green');
    leak.distance = api.PATH_LENGTH - 3;
    Object.assign(leak, pathPosition(leak.distance));
    const enemy = game.spawn('purple');
    enemy.distance = 12;
    Object.assign(enemy, pathPosition(12));
    game.spawned = 0;
    game.schedule = game.schedule.slice(2);
    world.overview();
    refresh();
  };

  document.getElementById('qa-manage').onclick = managementFixture;
  document.getElementById('qa-live-record').onclick = () => {
    managementFixture();
    const status = document.getElementById('qa-status');
    const source = document.getElementById('world');
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(30);
    const chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    let active = true;
    let note = '本地战斗测试：真实按钮操作，敌人持续移动';
    const draw = () => {
      if (!active) return;
      ctx.drawImage(source, 0, 0, 1280, 720);
      ctx.fillStyle = '#102e32ed';
      ctx.fillRect(14, 12, 1252, 95);
      ctx.fillStyle = '#f4edda';
      ctx.font = '20px sans-serif';
      ctx.fillText(`涨潮第${game.wave}波 · ${game.waveTime.toFixed(1)}秒 · 完整度${game.hp}% · 零件${game.parts} · 负载${game.load}/${game.capacity}`, 30, 43);
      ctx.font = '17px sans-serif';
      ctx.fillText(note, 30, 76);
      ctx.fillStyle = '#102e32ed';
      ctx.fillRect(14, 650, 1252, 55);
      ctx.fillStyle = '#f4edda';
      ctx.fillText(`场上${game.enemies.length} · 手动暂停：${game.paused ? '是' : '否'} · 器械射击次数 ${game.towers.map((t) => t.shots).join(' / ')} · 修复灯塔：${game.repairReason() || '可用（30零件/+15点）'}`, 30, 684);
      requestAnimationFrame(draw);
    };
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      active = false;
      stream.getTracks().forEach((t) => t.stop());
      const r = await fetch('/__qa_live_recording', { method: 'POST', body: new Blob(chunks, { type: 'video/webm' }) });
      status.textContent = r.ok ? '战中操作录像已保存' : '录像保存失败';
    };
    recorder.start();
    draw();
    status.textContent = '录制中（14秒）';
    const click = (selector) => document.querySelector(selector)?.click();
    setTimeout(() => {
      click('[data-type="gun"]');
      click('[data-pad="4"]');
      note = '选择海岸弩炮与5号基座：战斗不暂停';
    }, 800);
    setTimeout(() => {
      click('[data-action="install"]');
      note = '点击安装：扣65零件，新弩炮立即索敌';
    }, 1700);
    setTimeout(() => {
      click('#repair');
      note = '真实怪物撞塔100→85，点击修复灯塔：扣30，85→100';
    }, 4400);
    setTimeout(() => {
      click('[data-action="upgrade"]');
      note = '战中升级：扣48，保留剩余攻击CD';
    }, 6500);
    setTimeout(() => {
      click('[data-action="sell"]');
      note = '战中拆除：累计投入113，返还96，释放全部负载';
    }, 10000);
    setTimeout(() => recorder.stop(), 14000);
  };

  document.getElementById('qa-reset').onclick = () => {
    reset();
    world.overview();
  };
}
