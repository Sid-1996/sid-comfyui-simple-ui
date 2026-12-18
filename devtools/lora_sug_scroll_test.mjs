// lora_sug_scroll_test.mjs — 實測「作者建議觸發詞」清單的捲動與焦點行為
// 獨立 temp profile（cdp_lib），不碰使用者 Chrome、不碰正式 localStorage、不真的生成圖。
// 前置：正式 server.py（7860）已啟動。執行：node devtools/lora_sug_scroll_test.mjs
import { launch, sleep } from './cdp_lib.mjs';

const URL = 'http://127.0.0.1:7860/?v=lora-sug-check';

const WORDS = [
  'amora', 'blonde hair', 'long hair', 'blue eyes', 'school uniform', 'ribbon',
  'pleated skirt', 'white gloves', 'black thighhighs', 'red bow', 'hime cut',
  'twintails', 'hairclip', 'hair bow', 'schoolbag', 'detached sleeves',
  'sailor collar', 'short sleeves', 'long sleeves', 'sailor uniform',
  'ribbon tie', 'loafers', 'ankle socks', 'shorts', 'sweater', 'hoodie',
  'gloves', 'detached collar', 'military uniform', 'open mouth', 'smile',
  'looking at viewer', 'solo', 'upper body'
];

const LORAS = {
  v: 2,
  items: [
    {
      name: 'Amora.safetensors', display: 'Amora', strength: 0.8,
      personalTriggers: ['amora'], adoptionRecords: [],
      autoTrigger: true, enabled: true,
      authorSuggestions: { local: { groups: [WORDS] }, civitai: { versionId: null, groups: [] } },
      noTriggerNeeded: false
    }
  ]
};

// 頁面內共用：作者建議清單＝有「顯示全部」按鈕的那一組；我的觸發詞清單＝前一個 .lora-sug
const HELPERS = `
  window.__sug = function () {
    const b = document.querySelector('#loraList [data-lora-act="toggle-sug"]');
    const box = b ? b.closest('.lora-sug') : null;
    return box ? box.querySelector('.lora-sug-list') : null;
  };
  window.__mine = function () {
    const b = document.querySelector('#loraList [data-lora-act="toggle-sug"]');
    const box = b ? b.closest('.lora-sug') : null;
    const prev = box ? box.previousElementSibling : null;
    return prev ? prev.querySelector('.lora-sug-list') : null;
  };
  window.__act = function (word) {
    const cb = document.querySelector('#loraList .lora-sug-list input[data-lora-act="adopt-word"][data-word="' + word + '"]');
    if (!cb) return null;
    const list = cb.closest('.lora-sug-list');
    cb.scrollIntoView({ block: 'center' });
    cb.focus();
    const top = list.scrollTop;
    cb.click();
    return { word: cb.dataset.word, top: top };
  };
  window.__focusInfo = function () {
    const ae = document.activeElement;
    return {
      act: ae && ae.dataset ? ae.dataset.loraAct : '',
      word: ae && ae.dataset ? ae.dataset.word : '',
      checked: ae && ae.type === 'checkbox' ? ae.checked : null
    };
  };
`;

let passed = 0;
function check(cond, msg) {
  if (!cond) { console.error('  FAIL ' + msg); process.exitCode = 1; return; }
  passed++; console.log('  PASS ' + msg);
}

(async () => {
  const { cdp, chrome } = await launch({ port: 9457 });
  try {
    await cdp.send('Page.navigate', { url: URL });
    await sleep(1200);
    await cdp.eval((data) => {
      localStorage.setItem('ui.loras', data.loras);
      localStorage.setItem('sel', JSON.stringify([{ t: '1girl', w: 1 }]));
    }, { loras: JSON.stringify(LORAS) });
    await cdp.send('Page.reload', { ignoreCache: true });
    await sleep(2500);
    await cdp.eval((code) => { (0, eval)(code); }, HELPERS);

    // ① 作者建議清單有溢出（需要捲動）才測得到捲動位置有沒有被重設
    const base = await cdp.eval(() => {
      const list = window.__sug();
      const items = document.querySelectorAll('#loraList .lora-sug-item');
      return {
        has: !!list, count: items.length,
        sh: list ? list.scrollHeight : 0, ch: list ? list.clientHeight : 0,
        toggle: !!document.querySelector('#loraList [data-lora-act="toggle-sug"]')
      };
    });
    check(base.has, '作者建議觸發詞清單存在');
    check(base.count > 20, '清單列出全部作者建議詞（' + base.count + ' 個）');
    check(base.sh > base.ch + 20, '作者建議清單高度超出上限（會捲動） ' + base.sh + '>' + base.ch);
    check(base.toggle, '有「顯示全部／收起」切換按鈕');

    // ② 勾選一個詞：捲動位置不跳、焦點留在同一顆、勾選狀態正確
    const clicked = await cdp.eval(() => window.__act('blue eyes'));
    check(!!clicked, '找到要勾選的詞');
    await sleep(500);
    const afterCheck = await cdp.eval(() => ({
      top: window.__sug() ? window.__sug().scrollTop : -1,
      focus: window.__focusInfo()
    }));
    check(afterCheck.top === clicked.top, '勾選後捲動位置沒跳（' + afterCheck.top + ' = ' + clicked.top + '）');
    check(afterCheck.focus.act === 'adopt-word' && afterCheck.focus.word === 'blue eyes',
      '勾選後焦點留在同一顆詞（' + afterCheck.focus.word + '）');
    check(afterCheck.focus.checked === true, '焦點那顆維持勾選狀態');
    const loras1 = await cdp.eval(() => JSON.parse(localStorage.getItem('ui.loras') || '{}'));
    const item1 = (loras1.items || [])[0] || {};
    check((item1.personalTriggers || []).indexOf('blue eyes') >= 0, '勾選有寫入 personalTriggers');
    check((item1.adoptionRecords || []).some(r => r && r.wordKey === 'blue eyes'), '勾選有寫入 adoptionRecords');

    // ③ 取消勾選：捲動位置同樣不跳、焦點還在原處
    const unchecked = await cdp.eval(() => window.__act('blue eyes'));
    await sleep(500);
    const afterUncheck = await cdp.eval(() => ({
      top: window.__sug() ? window.__sug().scrollTop : -1,
      focus: window.__focusInfo()
    }));
    check(afterUncheck.top === unchecked.top, '取消勾選後捲動位置沒跳（' + afterUncheck.top + ' = ' + unchecked.top + '）');
    check(afterUncheck.focus.act === 'adopt-word' && afterUncheck.focus.word === 'blue eyes',
      '取消勾選後焦點留在同一顆詞（' + afterUncheck.focus.word + '）');
    check(afterUncheck.focus.checked === false, '取消勾選後那顆變成未勾選');
    const loras2 = await cdp.eval(() => JSON.parse(localStorage.getItem('ui.loras') || '{}'));
    const item2 = (loras2.items || [])[0] || {};
    check((item2.personalTriggers || []).indexOf('blue eyes') < 0, '取消勾選後 personalTriggers 移除該詞');
    check(!(item2.adoptionRecords || []).some(r => r && r.wordKey === 'blue eyes'), '取消勾選後 adoptionRecords 移除該筆');

    // ④ 「顯示全部」：不限制高度、全部可見、狀態只放 sessionStorage
    const keysBefore = await cdp.eval(() => Object.keys(localStorage).sort());
    const loraJsonBefore = await cdp.eval(() => localStorage.getItem('ui.loras'));
    await cdp.eval(() => {
      const b = document.querySelector('#loraList [data-lora-act="toggle-sug"]');
      if (b) b.click();
    });
    await sleep(400);
    const expanded = await cdp.eval(() => {
      const list = window.__sug();
      const b = document.querySelector('#loraList [data-lora-act="toggle-sug"]');
      return {
        cls: list ? list.className : '',
        sh: list ? list.scrollHeight : 0, ch: list ? list.clientHeight : 0,
        maxH: list ? getComputedStyle(list).maxHeight : '',
        label: b ? b.textContent.trim() : '',
        ss: sessionStorage.getItem('loraSugExpanded')
      };
    });
    check(/expanded/.test(expanded.cls), '展開後清單帶 expanded 樣式');
    check(expanded.ch >= expanded.sh - 1, '展開後沒有高度限制，全部詞可見（' + expanded.ch + '>=' + expanded.sh + '）');
    check(expanded.maxH === 'none', '展開後 max-height 為 none（' + expanded.maxH + '）');
    check(expanded.label === '收起', '按鈕文字變成「收起」');
    check(expanded.ss === '1', '展開狀態放在 sessionStorage');
    const keysAfter = await cdp.eval(() => Object.keys(localStorage).sort());
    check(JSON.stringify(keysBefore) === JSON.stringify(keysAfter), '展開沒有新增任何 localStorage 資料鍵');
    const loraJsonAfter = await cdp.eval(() => localStorage.getItem('ui.loras'));
    check(loraJsonBefore === loraJsonAfter, '展開沒有改動 LoRA 資料');
    await cdp.shot('lora_sug_expanded.png', 'C:\\ComfyUI\\simple_ui\\devtools\\reports');

    // ⑤ 收起：回到精簡模式
    await cdp.eval(() => {
      const b = document.querySelector('#loraList [data-lora-act="toggle-sug"]');
      if (b) b.click();
    });
    await sleep(400);
    const collapsed = await cdp.eval(() => {
      const list = window.__sug();
      const b = document.querySelector('#loraList [data-lora-act="toggle-sug"]');
      return {
        cls: list ? list.className : '',
        sh: list ? list.scrollHeight : 0, ch: list ? list.clientHeight : 0,
        label: b ? b.textContent.trim() : '',
        ss: sessionStorage.getItem('loraSugExpanded')
      };
    });
    check(!/expanded/.test(collapsed.cls), '收起後 expanded 樣式拿掉');
    check(collapsed.sh > collapsed.ch, '收起後回到需要捲動的精簡模式');
    check(collapsed.label === '顯示全部', '按鈕文字變回「顯示全部」');
    check(collapsed.ss === null, '收起後 sessionStorage 狀態清掉');

    // ⑥ Console 無錯誤、版面不捲動
    check(cdp.consoleErrors.length === 0, 'Console 0 錯誤 · ' + JSON.stringify(cdp.consoleErrors).slice(0, 300));
    check(cdp.pageErrors.length === 0, '沒有未捕捉例外 · ' + JSON.stringify(cdp.pageErrors).slice(0, 300));
    const layout = await cdp.eval(() => ({
      sh: document.documentElement.scrollHeight, ih: innerHeight,
      sw: document.documentElement.scrollWidth, iw: innerWidth
    }));
    check(layout.sh <= layout.ih, '頁面不垂直捲動 (' + layout.sh + '<=' + layout.ih + ')');
    check(layout.sw <= layout.iw, '頁面不水平捲動 (' + layout.sw + '<=' + layout.iw + ')');
  } finally {
    chrome.kill();
  }
  console.log('\n' + passed + ' lora sug scroll checks passed');
})();
