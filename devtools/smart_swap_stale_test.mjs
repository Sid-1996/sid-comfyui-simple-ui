// smart_swap_stale_test.mjs — 智慧換角「預覽被誤判為過期」的隔離測試
//
// 覆蓋三件事：
//   1) 資料沒變時，重複按「產生預覽」不會變成 stale、確認套用鈕一直可按。
//   2) 只是重畫畫面（收藏／學習標籤／跨分頁同步造成的 tags:change）不得讓預覽失效。
//   3) 資料真的變了（已選標籤／補充描述／目標 LoRA）時，指紋必須改變、舊預覽必須失效。
//   4) 端到端：產生預覽 → 確認套用 → 套用成功，寫入結果與行為前一致。
//
// 隔離方式：獨立 headless profile（tmpdir 隨機資料夾）、mock /api/loras 與 /api/history，
// 不碰使用者的 Chrome、localStorage、歷史 DB、正式服務或 GPU。
// 執行：node devtools/smart_swap_stale_test.mjs

import { launch, sleep } from './cdp_lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'devtools', 'reports');
const PORT = 9471;
const BASE = 'http://127.0.0.1:7860';

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else {
    fail++; failures.push(name + (extra ? ' :: ' + extra : ''));
    console.log('  FAIL ' + name + (extra ? ' :: ' + extra : ''));
  }
}

// ── 測試用資料：一筆有完整標籤／補充描述的歷史圖片 ─────────────────────────
const HIST_ITEM = {
  image_id: "swtest01",
  url: "/api/history/image/swtest01",
  filename: "swtest01.png",
  w: 512, h: 512, seed: 1, at: 1700000000000, status: "ok",
  prompt: "1girl, black hair, school uniform, running",
  prompt_present: 1,
  sel_present: 1,
  sel: [{ t: "1girl", w: 1 }, { t: "black hair", w: 1 }, { t: "school uniform", w: 1 }, { t: "running", w: 1 }],
  extra_present: 1,
  extra: "歷史補充文字",
  neg_present: 1,
  neg: "lowres",
  category_apply_source: "original"
};
const LORA_NAME = "swstale_test.safetensors";

// ── 隔離用注入碼：mock LoRA 清單與歷史清單，並準備一份可預期的本機資料 ────────
const SEED = [
"(function(){",
"  try {",
"    localStorage.setItem('sel', JSON.stringify([{t:'1girl',w:1},{t:'black hair',w:1}]));",
"    localStorage.setItem('ui.extra', '目前的補充描述');",
"    localStorage.setItem('ui.loras', JSON.stringify({ v: 2, items: [{",
"      name: 'swstale_test.safetensors', display: 'SwStaleTest', strength: 0.8,",
"      personalTriggers: ['swprobe'], autoTrigger: true, enabled: false,",
"      authorSuggestions: { local: { groups: [['swprobe','blonde hair']] },",
"        civitai: { versionId: null, groups: [], fetchedAt: 0, fingerprint: '' } },",
"      adoptionRecords: []",
"    }]}));",
"  } catch(e) { window.__seedErr = String(e); }",
"  var ITEM = " + JSON.stringify(HIST_ITEM) + ";",
"  var _f = window.fetch;",
"  window.fetch = function(u, o){",
"    try {",
"      var url = (typeof u === 'string') ? u : (u && u.url) || '';",
"      if (url.indexOf('/api/loras') >= 0) {",
"        return Promise.resolve(new Response(JSON.stringify({ ok:true, comfy:true, count:1,",
"          loras:[{name:'swstale_test.safetensors', display:'SwStaleTest', sub:'characters'}]",
"        }), {status:200, headers:{'Content-Type':'application/json'}}));",
"      }",
"      if (url.indexOf('/api/history?') >= 0) {",
"        return Promise.resolve(new Response(JSON.stringify({ ok:true, history:{ items:[ITEM], nextCursor:null } }),",
"          {status:200, headers:{'Content-Type':'application/json'}}));",
"      }",
"    } catch(e) {}",
"    return _f.apply(this, arguments);",
"  };",
"})();"
].join("\n");

const READ_STATE = () => {
  const body = document.querySelector('#modalBody');
  const apply = body.querySelector('[data-sw="apply"]');
  return {
    hasPlan: body.innerHTML.indexOf('3. 差異預覽') >= 0,
    staleWarning: body.innerHTML.indexOf('在預覽期間') >= 0 && body.innerHTML.indexOf('變了') >= 0,
    applyDisabled: apply ? apply.disabled : null,
    modalOpen: !document.querySelector('#modal').hidden
  };
};

async function waitFor(cdp, fn, ms, label) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < ms) {
    try { const v = await cdp.eval(fn); last = v; if (v) return v; } catch (e) { last = String(e); }
    await sleep(200);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

const { cdp, chrome } = await launch({ width: 1600, height: 1000, port: PORT });
const report = { steps: [] };
try {
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: SEED });
  await cdp.send('Page.navigate', { url: BASE + '/?v=swstaletest1' });
  await sleep(2000);
  await waitFor(cdp, () => document.querySelectorAll('#histBar .thumb').length > 0, 25000, 'history thumb');

  // 開燈箱 → 智慧換角
  await cdp.eval(() => { document.querySelector('#histBar .thumb').click(); return true; });
  await sleep(500);
  await cdp.eval(() => { document.querySelector('#lbSwap').click(); return true; });
  await waitFor(cdp, () => !!document.querySelector('#modalBody [data-sw="target"]'), 20000, 'sw lora select');
  await cdp.eval(() => {
    const s = document.querySelector('#modalBody [data-sw="target"]');
    s.value = 'swstale_test.safetensors';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  });
  await sleep(500);
  await cdp.eval(() => {
    const c = document.querySelector('#modalBody [data-sw="anchorConfirm"]');
    if (!c) return false;
    c.checked = true;
    c.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  });
  await sleep(500);

  const clickPlan = () => { const b = document.querySelector('#modalBody [data-sw="plan"]'); if (!b) return 'no-btn'; b.click(); return 'clicked'; };

  // ① 第一次產生預覽
  await cdp.eval(clickPlan);
  await sleep(700);
  let s = await cdp.eval(READ_STATE);
  report.steps.push({ step: 'plan-1', s });
  ok('① 產生預覽後確認套用鈕可按', s.applyDisabled === false, JSON.stringify(s));
  ok('① 產生預覽後沒有 stale 紅字', s.staleWarning === false, JSON.stringify(s));

  // ② 資料沒變時重複按產生預覽（3 次）
  for (let i = 0; i < 3; i++) { await cdp.eval(clickPlan); await sleep(500); }
  s = await cdp.eval(READ_STATE);
  report.steps.push({ step: 'plan-repeat', s });
  ok('② 重複按產生預覽不會變 stale', s.staleWarning === false, JSON.stringify(s));
  ok('② 重複按產生預覽後確認套用鈕仍可按', s.applyDisabled === false, JSON.stringify(s));

  // ③ 純重畫（只是重畫畫面，資料沒變）不得讓預覽失效
  await cdp.eval(() => { window.Tags.refresh(); return true; });
  await sleep(500);
  s = await cdp.eval(READ_STATE);
  report.steps.push({ step: 'pure-render', s });
  ok('③ 純重畫（Tags.refresh）不會讓預覽失效', s.staleWarning === false, JSON.stringify(s));
  ok('③ 純重畫後確認套用鈕仍可按', s.applyDisabled === false, JSON.stringify(s));

  // ④ 真改資料：改補充描述 → 必須失效
  await cdp.eval(() => {
    const p = document.querySelector('#pos');
    p.value = '被改過的補充描述';
    p.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  });
  await sleep(500);
  s = await cdp.eval(READ_STATE);
  report.steps.push({ step: 'change-pos', s });
  ok('④ 改補充描述後舊預覽失效', s.staleWarning === true, JSON.stringify(s));
  ok('④ 改補充描述後確認套用鈕停用', s.applyDisabled === true, JSON.stringify(s));

  // ⑤ 重新產生預覽 → 恢復可按
  await cdp.eval(clickPlan);
  await sleep(700);
  s = await cdp.eval(READ_STATE);
  report.steps.push({ step: 'replan', s });
  ok('⑤ 重新產生預覽後紅字消失', s.staleWarning === false, JSON.stringify(s));
  ok('⑤ 重新產生預覽後確認套用鈕可按', s.applyDisabled === false, JSON.stringify(s));

  // ⑥ 真改資料：改已選標籤 → 必須失效
  await cdp.eval(() => {
    localStorage.setItem('sel', JSON.stringify([{ t: '1girl', w: 1 }, { t: 'black hair', w: 1 }, { t: 'long hair', w: 1 }]));
    window.dispatchEvent(new CustomEvent('tags:change', { detail: { reason: 'selection' } }));
    return true;
  });
  await sleep(500);
  s = await cdp.eval(READ_STATE);
  report.steps.push({ step: 'change-sel', s });
  ok('⑥ 改已選標籤後舊預覽失效', s.staleWarning === true, JSON.stringify(s));

  // ⑦ 真改資料：目標 LoRA 的觸發詞變了 → 必須失效
  // （用視窗裡的「加入作者建議詞」：這是使用者真的會按、也真的會改到目標 LoRA 的路徑）
  await cdp.eval(clickPlan);
  await sleep(700);
  const added = await cdp.eval(() => {
    const b = document.querySelector('#modalBody [data-sw="addAuthor"]');
    if (!b) return 'no-button';
    b.click();
    return 'clicked';
  });
  await sleep(700);
  s = await cdp.eval(READ_STATE);
  report.steps.push({ step: 'change-lora', added, s });
  ok('⑦ 目標 LoRA 設定改變後舊預覽失效', s.staleWarning === true, JSON.stringify(s) + ' added=' + added);

  // ⑧ 端到端：重新產生預覽 → 確認套用 → 套用成功
  await cdp.eval(() => {
    localStorage.setItem('ui.loras', JSON.stringify({ v: 2, items: [{
      name: 'swstale_test.safetensors', display: 'SwStaleTest', strength: 0.8,
      personalTriggers: ['swprobe'], autoTrigger: true, enabled: false,
      authorSuggestions: { local: { groups: [['swprobe','blonde hair']] },
        civitai: { versionId: null, groups: [], fetchedAt: 0, fingerprint: '' } },
      adoptionRecords: [] }]}));
    return true;
  });
  await cdp.send('Page.reload', { ignoreCache: true });
  await sleep(2500);
  await waitFor(cdp, () => document.querySelectorAll('#histBar .thumb').length > 0, 25000, 'history thumb 2');
  await cdp.eval(() => { document.querySelector('#histBar .thumb').click(); return true; });
  await sleep(500);
  await cdp.eval(() => { document.querySelector('#lbSwap').click(); return true; });
  await waitFor(cdp, () => !!document.querySelector('#modalBody [data-sw="target"]'), 20000, 'sw lora select 2');
  await cdp.eval(() => {
    const s = document.querySelector('#modalBody [data-sw="target"]');
    s.value = 'swstale_test.safetensors';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  });
  await sleep(500);
  await cdp.eval(() => {
    const c = document.querySelector('#modalBody [data-sw="anchorConfirm"]');
    if (c) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }
    return true;
  });
  await sleep(500);
  await cdp.eval(clickPlan);
  await sleep(700);
  const before = await cdp.eval(() => {
    const body = document.querySelector('#modalBody');
    const pre = body.querySelector('.prompt-diff pre');
    return {
      selText: pre ? pre.textContent : '',
      extra: localStorage.getItem('ui.extra'),
      loras: localStorage.getItem('ui.loras')
    };
  });
  await cdp.eval(() => { const b = document.querySelector('#modalBody [data-sw="apply"]'); b.click(); return true; });
  await sleep(1200);
  const after = await cdp.eval(() => ({
    sel: localStorage.getItem('sel'),
    extra: localStorage.getItem('ui.extra'),
    loras: localStorage.getItem('ui.loras'),
    modalHidden: document.querySelector('#modal').hidden,
    toast: (document.querySelector('#toasts') || {}).textContent || ''
  }));
  report.steps.push({ step: 'apply', before, after });
  const selList = JSON.parse(after.sel || '[]');
  // 第一階段規則：作者詞不會自動套用、非角色標籤不刪除；套用結果＝原圖標籤＋確認的角色名稱。
  ok('⑧ 套用後把確認的角色名稱寫進 sel',
    selList.some(x => String(x.t).toLowerCase() === 'swprobe'), after.sel);
  ok('⑧ 套用後保留原本的標籤（不自動刪）',
    selList.some(x => x.t === 'school uniform') && selList.some(x => x.t === 'running') && selList.some(x => x.t === 'black hair'),
    after.sel);
  ok('⑧ 套用後 ui.extra 寫入預覽結果', after.extra === '目前的補充描述', String(after.extra));
  ok('⑧ 套用後目標 LoRA 已啟用', !!(JSON.parse(after.loras || '{}').items || []).find(i => i.name === LORA_NAME && i.enabled === true), after.loras);
  ok('⑧ 套用成功後視窗關閉', after.modalHidden === true, JSON.stringify(after));
  ok('⑧ 套用成功後有成功訊息', /已套用/.test(after.toast), after.toast);

  await cdp.shot('smart_swap_stale_test.png', OUT);
  report.consoleErrors = cdp.consoleErrors.slice(0, 10);
  report.pageErrors = cdp.pageErrors.slice(0, 10);
  ok('⑨ 全程沒有 JS 例外', report.pageErrors.length === 0, JSON.stringify(report.pageErrors));
} catch (e) {
  fail++;
  failures.push('例外：' + String((e && e.stack) || e));
  console.log('  FAIL 例外：' + String((e && e.stack) || e));
} finally {
  try { chrome.kill(); } catch (e) {}
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'smart_swap_stale_test.json'), JSON.stringify(report, null, 2));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) { failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
