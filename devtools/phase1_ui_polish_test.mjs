// phase1_ui_polish_test.mjs — 介面修補（①徽章／②底列密度／③計數／④LoRA 作者建議／長標籤）驗收
// 隔離執行：獨立 headless Chrome profile（自己的 localStorage），連本機 7860，不碰使用者資料、不生成圖片。
// 執行：node devtools/phase1_ui_polish_test.mjs
import assert from "node:assert/strict";
import { launch, sleep } from "./cdp_lib.mjs";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOT_DIR = path.join(ROOT, "devtools", "phase1_final_review");
const UI = process.env.PHASE1_UI || "http://127.0.0.1:7860";

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

const { cdp, chrome } = await launch({ width: 1600, height: 900, port: 9455 });
try {
  await cdp.send("Page.navigate", { url: UI + "/?v=40" });
  await sleep(2500);

  // ── 準備：在這個隔離 profile 放一份測試 LoRA（含服裝／配件類作者建議）──
  const loraName = await cdp.eval(async () => {
    const j = await (await fetch("/api/loras", { cache: "no-store" })).json();
    return j && j.loras && j.loras.length ? j.loras[0].name : "";
  });
  assert.ok(loraName, "本機要有一支 LoRA 才能測作者建議");
  await cdp.eval((n) => {
    // 隔離 profile 的初始狀態：18+ 開啟、已選幾個標籤、有一個已學習分類
    localStorage.setItem("adult", "1");
    localStorage.setItem("showEn", "0");
    localStorage.setItem("combos", "[]");
    localStorage.setItem("sel", JSON.stringify([
      { t: "1girl", w: 1 }, { t: "long hair", w: 1.2 }, { t: "red eyes", w: 1 }, { t: "dress", w: 1 }
    ]));
    localStorage.setItem("ui.learnedTags", JSON.stringify({ general: ["my learned tag"], positive: [], negative: [] }));
    localStorage.setItem("ui.moreCats", "1");   // 展開「更多分類」，已學習分類才會渲染出來
    localStorage.setItem("ui.loras", JSON.stringify({
      v: 2,
      items: [{
        name: n, display: "TestRole", strength: 0.8,
        personalTriggers: ["biboo"], adoptionRecords: [],
        autoTrigger: true, enabled: true, noTriggerNeeded: false,
        authorSuggestions: {
          local: { groups: [["dress", "kimono", "hair ornament"]] },
          civitai: { versionId: 12345, groups: [["white dress", "sash"]], fetchedAt: 1700000000000, fingerprint: "abc123" }
        }
      }]
    }));
  }, loraName);
  await cdp.send("Page.reload");
  await sleep(3000);

  // ── ① 分類首字徽章與名稱不得黏字 ──────────────────────────────
  const cats = await cdp.eval(() => [...document.querySelectorAll("#cats .cat")]
    .filter(c => c.querySelector(".cat-initial"))
    .map(c => {
      const b = c.querySelector(".cat-initial");
      const n = [...c.children].find(x => x !== b && x.tagName === "SPAN");
      const br = b.getBoundingClientRect(), nr = n ? n.getBoundingClientRect() : null;
      return { text: c.textContent.trim(), cls: b.className, gap: nr ? Math.round(nr.x - br.right) : 0 };
    }));
  test("① 成人／已學習分類都有首字徽章", () => {
    assert.ok(cats.length > 0, "找不到帶徽章的分類");
    assert.ok(cats.some(c => c.cls.includes("adult")), "成人分類的徽章要能辨識");
    assert.ok(cats.some(c => c.cls.includes("learned")), "已學習分類的徽章要能辨識");
  });
  test("① 徽章與分類名稱之間有可見間距（不會黏成「成成人向」）", () => {
    cats.forEach(c => assert.ok(c.gap >= 6, "間距不足：" + c.text + " gap=" + c.gap));
  });

  // ── ② 底列已選標籤：權重調解不再四個控制項常駐 ────────────────
  const bar = await cdp.eval(() => {
    const sb = document.querySelector(".sel-bar");
    const pill = sb.querySelector(".pill");
    const ctl = pill ? pill.querySelector(".pill-ctl") : null;
    return {
      count: sb.querySelectorAll(".pill").length,
      clientH: sb.clientHeight, scrollH: sb.scrollHeight,
      ctlDisplay: ctl ? getComputedStyle(ctl).display : null,
      moreCount: sb.querySelectorAll(".pill-more").length
    };
  });
  test("② 每個標籤只留一個「⋯」開關，權重調解預設收起", () => {
    assert.ok(bar.count > 0, "沒有已選標籤可測");
    assert.equal(bar.ctlDisplay, "none", "權重調解應預設收起");
    assert.equal(bar.moreCount, bar.count, "每個標籤都要有展開開關");
  });
  const opened = await cdp.eval(() => {
    document.querySelector(".sel-bar .pill .pill-more").click();
    const pills = [...document.querySelectorAll(".sel-bar .pill")];
    return {
      openCount: pills.filter(p => p.classList.contains("open")).length,
      ctlVisible: [...pills].filter(p => getComputedStyle(p.querySelector(".pill-ctl")).display !== "none").length
    };
  });
  test("② 點開只展開一個標籤的權重調解", () => {
    assert.equal(opened.openCount, 1, "同時只應展開一個");
    assert.equal(opened.ctlVisible, 1, "只應有一組控制項可見");
  });

  // ── ②b 點晶片本體即可展開／收起（補充需求）───────────────────
  // 先收合上一段留下的展開狀態，讓每個情境獨立；每次點擊後都要重新查 DOM（重繪會換掉元素）
  await cdp.eval(() => {
    const open = document.querySelector(".sel-bar .pill.open .pill-body");
    if (open) open.click();
  });
  const bodyOpen = await cdp.eval(() => {
    const before = document.querySelectorAll(".sel-bar .pill").length;
    document.querySelector(".sel-bar .pill .pill-body").click();
    const pills = [...document.querySelectorAll(".sel-bar .pill")];
    const open = pills.filter(p => p.classList.contains("open"));
    return {
      before,
      after: pills.length,
      openCount: open.length,
      ariaExpanded: open.length ? open[0].querySelector(".pill-body").getAttribute("aria-expanded") : null,
      ctlVisible: open.length ? getComputedStyle(open[0].querySelector(".pill-ctl")).display : null,
      moreBox: (() => { const m = document.querySelector(".sel-bar .pill .pill-more").getBoundingClientRect(); return { w: Math.round(m.width), h: Math.round(m.height) }; })(),
      bodyCursor: getComputedStyle(document.querySelector(".sel-bar .pill .pill-body")).cursor
    };
  });
  test("②b 點晶片本體就能展開權重調解（不必瞄準「⋯」）", () => {
    assert.equal(bodyOpen.openCount, 1, "點晶片本體沒有展開");
    assert.notEqual(bodyOpen.ctlVisible, "none", "展開了但控制項沒出現");
    assert.equal(bodyOpen.ariaExpanded, "true", "aria-expanded 沒有反映展開狀態");
    assert.equal(bodyOpen.bodyCursor, "pointer", "晶片本體看起來不可點");
  });
  test("②b 點晶片本體不會刪標籤、也不會改變選取", () => {
    assert.equal(bodyOpen.after, bodyOpen.before, "展開時標籤數量變了");
  });
  test("②b 「⋯」是可點的備用入口，目標至少 24×24", () => {
    assert.ok(bodyOpen.moreBox.w >= 24 && bodyOpen.moreBox.h >= 24,
      "「⋯」太小：" + JSON.stringify(bodyOpen.moreBox));
  });
  const bodyToggle = await cdp.eval(() => {
    document.querySelector(".sel-bar .pill .pill-body").click();   // 再點一次 → 收起
    const pills = [...document.querySelectorAll(".sel-bar .pill")];
    return {
      openCount: pills.filter(p => p.classList.contains("open")).length,
      aria: pills[0].querySelector(".pill-body").getAttribute("aria-expanded")
    };
  });
  test("②b 再點一次晶片本體會收起", () => {
    assert.equal(bodyToggle.openCount, 0, "再點一次沒有收起");
    assert.equal(bodyToggle.aria, "false", "收起後 aria-expanded 沒有更新");
  });
  const twoOpen = await cdp.eval(() => {
    document.querySelector(".sel-bar .pill .pill-body").click();          // 展開第 1 顆
    const bodies = [...document.querySelectorAll(".sel-bar .pill .pill-body")];
    bodies[1].click();                                                    // 再展開第 2 顆
    const pills = [...document.querySelectorAll(".sel-bar .pill")];
    return {
      openCount: pills.filter(p => p.classList.contains("open")).length,
      openIndex: pills.findIndex(p => p.classList.contains("open")),
      barOverflow: (() => { const sb = document.querySelector(".sel-bar"); return sb.scrollHeight > sb.clientHeight + 1; })()
    };
  });
  test("②b 同時只展開一顆（展開第二顆時第一顆自動收起）", () => {
    assert.equal(twoOpen.openCount, 1, "同時展開了多顆");
    assert.equal(twoOpen.openIndex, 1, "展開的不是剛點的那顆");
  });
  test("②b 展開不會讓底列溢出容器高度", () => {
    assert.equal(twoOpen.barOverflow, false, "展開後底列內容溢出");
  });
  const openLook = await cdp.eval(() => {
    const pills = [...document.querySelectorAll(".sel-bar .pill")];
    const open = pills.find(p => p.classList.contains("open"));
    const closed = pills.find(p => !p.classList.contains("open"));
    if (!open || !closed) return { border: false, bg: false };
    const os = getComputedStyle(open), cs = getComputedStyle(closed);
    return {
      border: os.borderColor !== cs.borderColor,
      bg: os.backgroundColor !== cs.backgroundColor
    };
  });
  test("②b 展開中的那一顆看得出來（邊框或底色不同）", () => {
    assert.ok(openLook.border || openLook.bg, "展開中的標籤跟收起的長得一樣");
  });
  const removeStill = await cdp.eval(() => {
    const before = document.querySelectorAll(".sel-bar .pill").length;
    const del = document.querySelector(".sel-bar .pill.open .pill-ctl button[data-a=\"d\"]")
      || document.querySelector(".sel-bar .pill .pill-ctl button[data-a=\"d\"]");
    if (del) del.click();
    return { before, after: document.querySelectorAll(".sel-bar .pill").length };
  });
  test("②b 展開後仍可移除標籤（× 鈕沒壞）", () => {
    assert.equal(removeStill.after, removeStill.before - 1, "移除鈕沒有作用");
  });

  // 鍵盤：Enter／Space 都要能展開（原生 button 行為）
  await cdp.eval(() => { document.querySelector(".sel-bar .pill .pill-body").focus(); });
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(400);
  const afterEnter = await cdp.eval(() => document.querySelectorAll(".sel-bar .pill.open").length);
  test("④ 鍵盤 Enter 可展開／收起權重調解", () => {
    assert.equal(afterEnter, 1, "按 Enter 沒有展開");
  });
  await cdp.eval(() => { document.querySelector(".sel-bar .pill.open .pill-body").focus(); });
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  await cdp.send("Input.dispatchKeyEvent", { type: "char", text: " ", key: " " });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  await sleep(400);
  const afterSpace = await cdp.eval(() => document.querySelectorAll(".sel-bar .pill.open").length);
  test("④ 鍵盤 Space 可收起權重調解", () => {
    assert.equal(afterSpace, 0, "按 Space 沒有收起");
  });

  // 拖曳排序仍可從晶片本體開始（拖曳手勢不被按鈕吃掉）
  const dragInfo = await cdp.eval(() => {
    const pills = [...document.querySelectorAll(".sel-bar .pill")];
    const el = pills[0].querySelector(".pill-body");
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2),
      order: pills.map(p => p.querySelector(".pill-t").textContent.trim()),
      count: pills.length
    };
  });
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: dragInfo.x, y: dragInfo.y, button: "left", buttons: 1, clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: dragInfo.x + 70, y: dragInfo.y + 6, button: "left", buttons: 1 });
  await sleep(200);
  const dragState = await cdp.eval(() => ({
    dragging: document.querySelectorAll(".sel-bar .pill.dragging").length,
    open: document.querySelectorAll(".sel-bar .pill.open").length
  }));
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: dragInfo.x + 70, y: dragInfo.y + 6, button: "left", buttons: 0, clickCount: 1 });
  await sleep(400);
  const afterDrag = await cdp.eval(() => {
    const pills = [...document.querySelectorAll(".sel-bar .pill")];
    return { count: pills.length, order: pills.map(p => p.querySelector(".pill-t").textContent.trim()) };
  });
  test("②b 從晶片本體開始拖曳仍可排序，且不會刪掉標籤", () => {
    assert.equal(afterDrag.count, dragInfo.count, "拖曳後標籤數量變了");
    const moved = dragInfo.order.join("|") !== afterDrag.order.join("|");
    assert.ok(dragState.dragging > 0 || moved,
      "拖曳手勢沒有生效（既沒有 dragging 狀態，順序也沒變）");
  });

  // ── ③ 計數口徑 ────────────────────────────────────────────────
  const counts = await cdp.eval(() => ({
    bottom: document.querySelector("#selCount").textContent.trim(),
    nav: [...document.querySelectorAll("#cats .cat b")].map(b => b.textContent.trim()),
    group: [...document.querySelectorAll(".tag-group-head")].slice(0, 4)
      .map(h => h.textContent.replace(/\s+/g, " ").trim())
  }));
  test("③ 底列寫明是「已選 N 個標籤」", () => {
    assert.match(counts.bottom, /已選\s*\d+\s*個標籤/, "底列文字：" + counts.bottom);
  });
  test("③ 左側分類有「已選 N」且分類群組寫明「共 N 個」", () => {
    assert.ok(counts.nav.some(x => /已選\s*\d+/.test(x)), "分類旁沒有已選數");
    assert.ok(counts.group.length > 0 && counts.group.every(g => /共\s*\d+\s*個/.test(g)),
      "群組標題沒有標明總數：" + JSON.stringify(counts.group));
  });

  // ── 長標籤：省略號 + 可看見完整內容 ───────────────────────────
  await cdp.eval(() => {
    const b = document.querySelector('#cats .cat[data-c="成人·R18"]');
    if (b) b.click();
  });
  await sleep(800);
  const longs = await cdp.eval(() => [...document.querySelectorAll(".tags .tag")].map(t => {
    const zh = t.querySelector(".tag-zh");
    return { zh: zh.textContent, clipped: zh.scrollWidth > zh.clientWidth + 1, title: t.getAttribute("title"), zhTitle: zh.getAttribute("title") };
  }).filter(x => x.clipped));
  test("長標籤有省略號（不會被直接裁掉）", () => {
    assert.ok(longs.length > 0, "找不到被截斷的長標籤");
  });
  test("長標籤有 tooltip 可看完整內容", () => {
    longs.forEach(x => {
      assert.ok(x.title && x.title.length > 0, "標籤缺少 title：" + x.zh);
      assert.ok(x.zhTitle && x.zhTitle.length > 0, "文字缺少 title：" + x.zh);
    });
  });

  // ── ④ LoRA 作者建議觸發詞：逐詞勾選、與自訂詞區分、服裝類標示 ──
  const sug = await cdp.eval(() => {
    const row = document.querySelector(".lora-row");
    if (!row) return null;
    const items = [...row.querySelectorAll(".lora-sug-item:not(.static)")];
    return {
      mine: [...row.querySelectorAll(".lora-sug-item.static")].map(c => c.textContent.replace(/\s+/g, " ").trim()),
      heads: [...row.querySelectorAll(".lora-sug-head")].map(h => h.textContent.trim()),
      words: items.map(i => ({
        w: i.querySelector(".lora-sug-w").textContent,
        tag: i.querySelector(".lora-sug-tag").textContent,
        cloth: i.querySelector(".lora-sug-tag").className.includes("cloth"),
        checked: i.querySelector("input").checked
      }))
    };
  });
  test("④ 作者建議觸發詞逐詞列出，可勾選", () => {
    assert.ok(sug && sug.words.length >= 5, "作者建議沒有逐詞列出");
    assert.ok(sug.words.every(w => typeof w.checked === "boolean"), "每個建議詞都要有勾選狀態");
  });
  test("④ 我的觸發詞與作者建議分成兩個區塊", () => {
    assert.ok(sug.heads.some(h => h.includes("我的觸發詞")), "缺少我的觸發詞區塊");
    assert.ok(sug.heads.some(h => h.includes("作者建議觸發詞")), "缺少作者建議區塊");
    assert.ok(sug.mine.every(m => m.includes("我的")), "我的觸發詞要標明來源");
  });
  test("④ 服裝／配件類建議詞有可辨識標示", () => {
    const cloth = sug.words.filter(w => w.cloth);
    assert.ok(cloth.length > 0, "沒有服裝／配件類標示");
    assert.ok(cloth.every(w => /服裝|配件/.test(w.tag)), "服裝標示不明：" + JSON.stringify(cloth));
  });

  const adopted = await cdp.eval(() => {
    const items = [...document.querySelectorAll(".lora-sug-item:not(.static)")];
    const it = items.find(x => x.querySelector(".lora-sug-w").textContent === "dress");
    it.querySelector("input").click();
    return true;
  });
  await sleep(900);
  const afterAdopt = await cdp.eval(() => {
    const raw = JSON.parse(localStorage.getItem("ui.loras"));
    const item = raw.items[0];
    const items = [...document.querySelectorAll(".lora-sug-item:not(.static)")];
    const it = items.find(x => x.querySelector(".lora-sug-w").textContent === "dress");
    return { triggers: item.personalTriggers, records: item.adoptionRecords, checked: it ? it.querySelector("input").checked : null };
  });
  test("④ 勾選後作者建議詞會進入「我的觸發詞」並記下來源", () => {
    assert.ok(afterAdopt.triggers.includes("dress"), "dress 沒有進個人觸發詞：" + JSON.stringify(afterAdopt.triggers));
    assert.ok(afterAdopt.records.length === 1, "沒有寫入 adoption 紀錄");
    const rec = afterAdopt.records[0];
    assert.equal(rec.word, "dress");
    assert.equal(rec.wordKey, "dress");
    assert.equal(rec.via, "word");
    assert.ok(["author-local", "author-civitai"].includes(rec.source.kind));
    assert.match(rec.sourceGroupId, /^g_[0-9a-f]{8}$/);
    assert.equal(afterAdopt.checked, true, "勾選狀態沒有同步");
  });

  // 重新載入後仍要讀得回來（v2 adoptionRecords 的存檔／解析來回相容）
  await cdp.send("Page.reload");
  await sleep(2500);
  const afterReload = await cdp.eval(() => {
    const raw = JSON.parse(localStorage.getItem("ui.loras"));
    const item = raw.items[0];
    const items = [...document.querySelectorAll(".lora-sug-item:not(.static)")];
    const it = items.find(x => x.querySelector(".lora-sug-w").textContent === "dress");
    const notice = document.querySelector("#loraBackupNotice");
    return {
      triggers: item.personalTriggers,
      records: item.adoptionRecords.length,
      checked: it ? it.querySelector("input").checked : null,
      backupNotice: notice ? notice.hidden : true
    };
  });
  test("④ 重新載入後觸發詞與來源紀錄都讀得回來", () => {
    assert.ok(afterReload.triggers.includes("dress"), "重新載入後觸發詞不見了");
    assert.equal(afterReload.records, 1, "重新載入後 adoption 紀錄不見了");
    assert.equal(afterReload.checked, true, "重新載入後勾選狀態不同步");
    assert.ok(afterReload.backupNotice, "不該出現遷移／隔離警告");
  });

  await cdp.eval(() => {
    const items = [...document.querySelectorAll(".lora-sug-item:not(.static)")];
    const it = items.find(x => x.querySelector(".lora-sug-w").textContent === "dress");
    it.querySelector("input").click();
  });
  await sleep(900);
  const afterUndo = await cdp.eval(() => {
    const raw = JSON.parse(localStorage.getItem("ui.loras"));
    return { triggers: raw.items[0].personalTriggers, records: raw.items[0].adoptionRecords.length };
  });
  test("④ 取消勾選會移除該詞與它的來源紀錄", () => {
    assert.ok(!afterUndo.triggers.includes("dress"), "dress 還留在個人觸發詞：" + JSON.stringify(afterUndo.triggers));
    assert.equal(afterUndo.records, 0, "adoption 紀錄沒有清掉");
  });

  // ── 版面：一屏不捲動 + 沒有主控台錯誤 ─────────────────────────
  const layout = await cdp.eval(() => {
    const de = document.documentElement;
    return {
      scrollH: de.scrollHeight, innerH: window.innerHeight,
      bodyOverflow: getComputedStyle(document.body).overflow,
      setBody: (() => { const e = document.querySelector(".set-body"); return e ? { sh: e.scrollHeight, ch: e.clientHeight } : null; })()
    };
  });
  test("版面：整頁不捲動（設定欄自己捲）", () => {
    assert.ok(layout.bodyOverflow === "hidden" || layout.scrollH <= layout.innerH + 1,
      "整頁出現捲動：" + JSON.stringify(layout));
    assert.ok(layout.setBody.sh > layout.setBody.ch, "右欄應該自己捲動，否則內容被裁掉");
  });
  test("沒有 JS 例外錯誤", () => {
    assert.equal(cdp.pageErrors.length, 0, cdp.pageErrors.join("\n"));
  });

  mkdirSync(SHOT_DIR, { recursive: true });
  await cdp.shot("phase1_ui_polish.png", SHOT_DIR);
  console.log("  截圖：" + path.join(SHOT_DIR, "phase1_ui_polish.png"));
} finally {
  chrome.kill();
}

console.log(passed + " tests passed" + (process.exitCode ? "（有失敗）" : ""));
