// sw_stale_realdata_check.mjs — 真實資料的智慧換角端到端驗證（隔離 headless profile）
// 用真實 /api/loras（ComfyUI）與真實歷史資料跑完整流程：
// 產生預覽 → 純重畫不失效 → 確認套用鈕可按 → 套用成功。
// 隔離：獨立 headless profile；寫入只發生在該 profile 的 localStorage，不碰使用者資料。
// 執行：node devtools/sw_stale_realdata_check.mjs
import { launch, sleep } from './cdp_lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'devtools', 'reports');
const out = { steps: [] };
const { cdp, chrome } = await launch({ width: 1600, height: 1000, port: 9472 });
try {
  await cdp.send('Page.navigate', { url: 'http://127.0.0.1:7860/?v=swrealcheck1' });
  await sleep(2500);
  const loras = await cdp.eval(() => fetch('/api/loras').then(r => r.json()).then(j => (j.loras || []).map(x => x.name)));
  const pick = loras[0];
  out.lora = pick;
  if (!pick) throw new Error('沒有可用的 LoRA 清單');
  await cdp.eval((name) => {
    localStorage.setItem('sel', JSON.stringify([{t:'1girl',w:1},{t:'blue hair',w:1}]));
    localStorage.setItem('ui.extra', '目前的補充描述');
    localStorage.setItem('ui.loras', JSON.stringify({ v: 2, items: [{
      name: name, display: 'Probe', strength: 0.8, personalTriggers: ['swapprobe'],
      autoTrigger: true, enabled: false,
      authorSuggestions: { local: { groups: [['swapprobe','blonde hair']] },
        civitai: { versionId: null, groups: [], fetchedAt: 0, fingerprint: '' } },
      adoptionRecords: [] }]}));
    return true;
  }, pick);
  await cdp.send('Page.reload', { ignoreCache: true });
  await sleep(3000);
  const thumbs = await cdp.eval(() => document.querySelectorAll('#histBar .thumb').length);
  out.steps.push({ step: 'history', thumbs });
  if (!thumbs) throw new Error('歷史清單是空的');
  await cdp.eval(() => { document.querySelector('#histBar .thumb').click(); return true; });
  await sleep(700);
  await cdp.eval(() => { document.querySelector('#lbSwap').click(); return true; });
  await sleep(1500);
  await cdp.eval((name) => {
    const s = document.querySelector('#modalBody [data-sw="target"]');
    s.value = name; s.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  }, pick);
  await sleep(800);
  await cdp.eval(() => {
    const c = document.querySelector('#modalBody [data-sw="anchorConfirm"]');
    if (c) { c.checked = true; c.dispatchEvent(new Event('change', {bubbles:true})); }
    return true;
  });
  await sleep(800);

  const read = () => {
    const body = document.querySelector('#modalBody');
    const apply = body.querySelector('[data-sw="apply"]');
    return {
      staleWarning: body.innerHTML.indexOf('在預覽期間') >= 0,
      applyDisabled: apply ? apply.disabled : null,
      hasPlan: body.innerHTML.indexOf('3. 差異預覽') >= 0
    };
  };
  const clickPlan = () => { const b = document.querySelector('#modalBody [data-sw="plan"]'); if (!b) return 'no-btn'; b.click(); return 'clicked'; };

  await cdp.eval(clickPlan);
  await sleep(900);
  out.steps.push({ step: 'A_產生預覽', s: await cdp.eval(read) });

  await cdp.eval(() => { window.Tags.refresh(); return true; });
  await sleep(700);
  out.steps.push({ step: 'B_純重畫後', s: await cdp.eval(read) });

  await cdp.eval(clickPlan);
  await sleep(900);
  out.steps.push({ step: 'C_再產生預覽', s: await cdp.eval(read) });

  await cdp.eval(() => { window.Tags.refresh(); return true; });
  await sleep(700);
  out.steps.push({ step: 'D_再純重畫後', s: await cdp.eval(read) });

  const before = await cdp.eval(() => ({
    sel: localStorage.getItem('sel'),
    extra: localStorage.getItem('ui.extra')
  }));
  const clicked = await cdp.eval(() => {
    const b = document.querySelector('#modalBody [data-sw="apply"]');
    if (!b) return 'missing';
    if (b.disabled) return 'disabled';
    b.click();
    return 'clicked';
  });
  await sleep(1200);
  const after = await cdp.eval(() => ({
    sel: localStorage.getItem('sel'),
    extra: localStorage.getItem('ui.extra'),
    loras: localStorage.getItem('ui.loras'),
    modalHidden: document.querySelector('#modal').hidden,
    toast: (document.querySelector('#toasts') || {}).textContent || ''
  }));
  out.steps.push({ step: 'E_套用', clicked, before, after });
  await cdp.shot('sw_stale_realdata_check.png', OUT);
} catch (e) {
  out.error = String((e && e.stack) || e);
} finally {
  try { chrome.kill(); } catch (e) {}
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'sw_stale_realdata_check.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
