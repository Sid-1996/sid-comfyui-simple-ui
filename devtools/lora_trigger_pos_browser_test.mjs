// lora_trigger_pos_browser_test.mjs — 用隔離的 headless Chrome 實測 LoRA 觸發詞位置
// 獨立 temp profile，不碰使用者 Chrome、不碰正式 localStorage、不真的生成圖。
// 前置：正式 server.py（7860）已啟動。執行：node devtools/lora_trigger_pos_browser_test.mjs
import { launch, sleep } from './cdp_lib.mjs';

const URL = 'http://127.0.0.1:7860/?v=lora-pos-check';

const LORAS = {
  v: 2,
  items: [
    { name: 'Amora.safetensors', display: 'Amora', strength: 0.8,
      personalTriggers: ['amora', 'blonde hair'], adoptionRecords: [],
      autoTrigger: true, enabled: true,
      authorSuggestions: { local: { groups: [] }, civitai: { versionId: null, groups: [] } },
      noTriggerNeeded: false },
    { name: 'Rin.safetensors', display: 'Rin', strength: 0.8,
      personalTriggers: ['rin'], adoptionRecords: [],
      autoTrigger: true, enabled: true,
      authorSuggestions: { local: { groups: [] }, civitai: { versionId: null, groups: [] } },
      noTriggerNeeded: false }
  ]
};
const SEL = [
  { t: '1girl', w: 1 }, { t: 'long hair', w: 1 },
  { t: 'blue eyes', w: 1 }, { t: 'school uniform', w: 1 }
];

let passed = 0;
function check(cond, msg) {
  if (!cond) { console.error('  FAIL ' + msg); process.exitCode = 1; return; }
  passed++; console.log('  PASS ' + msg);
}

(async () => {
  const { cdp, chrome } = await launch({ port: 9455 });
  try {
    await cdp.send('Page.navigate', { url: URL });
    await sleep(1200);
    // 先寫入測試用資料，再重新載入讓 app 讀到（temp profile，不影響使用者資料）
    await cdp.eval((data) => {
      localStorage.setItem('ui.loras', data.loras);
      localStorage.setItem('sel', data.sel);
      localStorage.setItem('ui.extra', data.extra);
      localStorage.setItem('ui.settings', data.settings);
    }, { loras: JSON.stringify(LORAS), sel: JSON.stringify(SEL),
         extra: '明亮的教室，午後陽光', settings: JSON.stringify({ size: '1024x1024', n: 1, quality: true }) });
    await cdp.send('Page.reload', { ignoreCache: true });
    await sleep(2500);

    // ① 設定控件存在且預設是「前面」
    const seg = await cdp.eval(() => {
      const box = document.querySelector('#loraTriggerPos');
      if (!box) return null;
      return [...box.querySelectorAll('button')].map(b => b.dataset.pos + (b.classList.contains('on') ? ':on' : ':off'));
    });
    check(!!seg, '設定控件 #loraTriggerPos 存在');
    check(seg && seg.indexOf('front:on') >= 0, '預設是「前面」（front:on） · ' + JSON.stringify(seg));

    // ② 完整提示詞：觸發詞在前面、每個詞標得出屬哪支 LoRA
    await cdp.eval(() => { const b = document.querySelector('#btnPreview'); if (b) b.click(); });
    await sleep(900);
    const view = await cdp.eval(() => {
      const body = document.querySelector('#modalBody');
      if (!body) return null;
      const box = body.querySelector('.prompt-final');
      const toks = [...body.querySelectorAll('.ptok')].map(t => {
        const src = t.querySelector('.ptok-src');
        return { text: t.childNodes[0] ? t.childNodes[0].textContent.trim() : t.textContent.trim(),
                 src: src ? src.textContent.trim() : '', isLora: t.classList.contains('ptok-lora') };
      });
      return { prompt: box ? box.textContent.trim() : '', toks: toks, text: body.innerText };
    });
    check(!!view, '完整提示詞視窗已開啟');
    if (view) {
      console.log('    正面提示詞：' + view.prompt);
      const trig = view.toks.filter(t => t.isLora);
      console.log('    觸發詞：' + trig.map(t => t.text + ' ← ' + t.src).join(' | '));
      const pos = view.prompt.split(', ').map(x => x.trim());
      const trigIdx = pos.findIndex(x => x === 'amora');
      check(trigIdx >= 0, '提示詞裡找得到 LoRA 觸發詞 amora');
      check(trigIdx >= 0 && trigIdx <= 3, '觸發詞緊接在品質詞後面（位置 ' + trigIdx + '）');
      check(pos.indexOf('1girl') > trigIdx, '觸發詞在 1girl 等標籤之前');
      check(trig.length === 3, '三個觸發詞都標了來源');
      check(trig[0] && trig[0].src === 'Amora', '第一個觸發詞標示屬於 Amora · ' + (trig[0] ? trig[0].text + '/' + trig[0].src : ''));
      check(trig[2] && trig[2].src === 'Rin', '第三個觸發詞標示屬於 Rin · ' + (trig[2] ? trig[2].text + '/' + trig[2].src : ''));
      await cdp.shot('lora_trigger_pos_front.png', 'C:\\ComfyUI\\simple_ui\\devtools\\reports');
    }

    // ③ 切到「最後」＝舊版順序
    await cdp.eval(() => { const b = document.querySelector('#modalBody [data-close]'); if (b) b.click(); });
    await sleep(400);
    await cdp.eval(() => { const b = document.querySelector('#loraTriggerPos button[data-pos="end"]'); if (b) b.click(); });
    await sleep(600);
    await cdp.eval(() => { const b = document.querySelector('#btnPreview'); if (b) b.click(); });
    await sleep(900);
    const endPos = await cdp.eval(() => {
      const body = document.querySelector('#modalBody');
      const box = body && body.querySelector('.prompt-final');
      return box ? box.textContent.trim() : '';
    });
    console.log('    切到「最後」：' + endPos);
    const endArr = endPos.split(', ').map(x => x.trim());
    check(endArr.indexOf('amora') > endArr.indexOf('1girl'), '切到「最後」後觸發詞排在標籤之後');
    check(endArr.indexOf('amora') > endArr.length - 4, '切到「最後」後觸發詞在尾端');

    // ④ 設定真的寫進 ui.settings
    const saved = await cdp.eval(() => JSON.parse(localStorage.getItem('ui.settings') || '{}').loraTriggerPos);
    check(saved === 'end', '設定已寫進既有的 ui.settings（' + saved + '）');

    // ⑤ Console 無錯誤、版面不捲動
    check(cdp.consoleErrors.length === 0, 'Console 0 錯誤 · ' + JSON.stringify(cdp.consoleErrors).slice(0, 300));
    const layout = await cdp.eval(() => ({
      sh: document.documentElement.scrollHeight, ih: innerHeight,
      sw: document.documentElement.scrollWidth, iw: innerWidth
    }));
    check(layout.sh <= layout.ih, '頁面不垂直捲動 (' + layout.sh + '<=' + layout.ih + ')');
    check(layout.sw <= layout.iw, '頁面不水平捲動 (' + layout.sw + '<=' + layout.iw + ')');
  } finally {
    chrome.kill();
  }
  console.log('\n' + passed + ' lora trigger position browser checks passed');
})();
