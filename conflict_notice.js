/* conflict_notice.js — 生成前衝突提示的呈現層（輸出字串 HTML；不碰 live DOM、localStorage、網路）
 *
 * 把衝突清單排成「看得懂、讀得完、點得動」的卡片內容：
 *   - hard 置頂、soft 摺疊成展開區塊、info 收成一行
 *   - 每個標籤只出現一次（晶片）、每個來源只出現一次（來源群組）
 *   - 每列的措辭各自不同，不重複同一句結論
 *   - 晶片可點：展開後由呼叫端提供該側可做的動作（自選標籤可移除、LoRA 觸發詞只能本次不帶入）
 *   - 沒有衝突、但還有可復原的動作時，收成一列復原列（buildUndoModel），不讓整張卡連同復原入口一起消失
 *
 * 本模組不決定「有哪些動作」：動作由 conflict_action_core.js 判定，
 * app.js 算好後以 state 帶進來（actions / keptSides / pendingSides）。
 *
 * 定位說明：本模組是「純渲染層」——renderHTML()／chipHTML() 產生的 HTML 字串與
 * hard／soft 標題、按鈕文案都寫死在這裡；要改措辭或卡片結構就是改這個檔。
 * 它不是像 prompt_core.js 那種不含 UI 文案的純資料層。
 *
 * 設計約束（依 simple_ui/AGENTS.md）：原生 JS、IIFE、掛 window.ConflictNotice；
 * 無框架、無 build step、不碰 localStorage／網路／DOM。
 */
(function (root) {
  "use strict";

  var CHR_QUOTE = String.fromCharCode(34);
  var CHR_APOS = String.fromCharCode(39);

  /* 自帶的 HTML 跳脫：刻意不依賴 window.Dict（避免載入順序耦合）。
   * 與 dict.js esc 的差異：這版多跳脫單引號（較嚴格）。
   * 兩份是刻意並存；修改任何一版的跳脫規則，都要同步檢查另一版差異是否有意。 */
  function esc(s) {
    var out = String(s == null ? "" : s)
      .split("&").join("&amp;")
      .split("<").join("&lt;")
      .split(">").join("&gt;")
      .split(CHR_QUOTE).join("&quot;")
      .split(CHR_APOS).join("&#39;");
    return out;
  }

  function txt(v) { return String(v == null ? "" : v).trim(); }

  /* 依來源把標籤分組：同一個來源只出現一次，標籤也只出現一次。 */
  function groupBySource(c) {
    const sides = Array.isArray(c.sides) ? c.sides : [];
    const groups = [];
    const index = Object.create(null);
    sides.forEach(function (s, si) {
      const tag = txt(s && s.tag);
      if (!tag) return;
      const src = txt(s && s.sourceLabel) || "來源未標記";
      let g = index[src];
      if (!g) { g = { source: src, tags: [], chips: [] }; index[src] = g; groups.push(g); }
      if (g.tags.indexOf(tag) < 0) g.tags.push(tag);
      g.chips.push({ text: tag, source: src, si: si });
    });
    /* 沒有 sides 的舊資料：退回 tags，至少不要漏掉標籤。 */
    const tags = Array.isArray(c.tags) ? c.tags : [];
    if (!groups.length && tags.length) {
      groups.push({ source: "來源未標記", tags: tags.map(txt).filter(Boolean), chips: [] });
    }
    return groups;
  }

  function distinctSources(c) {
    const sides = Array.isArray(c.sides) ? c.sides : [];
    const out = [];
    sides.forEach(function (s) {
      const src = txt(s && s.sourceLabel) || "來源未標記";
      if (out.indexOf(src) < 0) out.push(src);
    });
    return out;
  }

  function rowTitle(c) {
    if (txt(c.title)) return txt(c.title);
    if (txt(c.kind) === "exclusive_slot") return txt(c.slot);
    if (txt(c.kind) === "flag_exclusive") return txt(c.group);
    return txt(c.kind);
  }

  function levelOf(c) {
    if (c && c.level === "hard") return "hard";
    if (c && c.level === "info") return "info";
    return "soft";
  }

  /* 角色設定混用這一列不再重列標籤：只列互相衝突的屬性種類，來源列一行。 */
  function mixGroups(c) {
    const kinds = Array.isArray(c.kinds) ? c.kinds : [];
    const labels = [];
    kinds.forEach(function (k) {
      const label = txt(k && k.label);
      if (label && labels.indexOf(label) < 0) labels.push(label);
    });
    return { groups: [{ source: null, tags: labels, chips: [] }], sources: distinctSources(c) };
  }

  /* 建立可呈現的模型：hard／soft／info 分級 + 每列的來源群組 + 可點晶片。 */
  function buildModel(conflicts, state) {
    const st = state || {};
    const list = (Array.isArray(conflicts) ? conflicts : []).filter(function (c) { return c && typeof c === "object"; });
    if (!list.length) return null;
    const kept = st.keptSides || {};
    const pending = st.pendingSides || {};
    const rows = list.map(function (c, ci) {
      const isMix = txt(c.kind) === "character_settings_mix";
      const shaped = isMix ? mixGroups(c) : { groups: groupBySource(c), sources: [] };
      shaped.groups.forEach(function (g) {
        g.chips = (g.chips || []).map(function (chip) {
          const key = ci + ":" + chip.si;
          return {
            text: chip.text,
            source: chip.source,
            ci: ci,
            si: chip.si,
            kept: !!kept[key],
            pending: !!pending[key]
          };
        });
      });
      return {
        level: levelOf(c),
        kind: txt(c.kind),
        title: rowTitle(c),
        why: txt(c.why),
        variant: txt(c.variant),
        groups: shaped.groups,
        sources: shaped.sources,
        ci: ci
      };
    });
    const hard = rows.filter(function (r) { return r.level === "hard"; });
    const soft = rows.filter(function (r) { return r.level === "soft"; });
    const info = rows.filter(function (r) { return r.level === "info"; });
    return {
      rows: rows, hard: hard, soft: soft, info: info,
      counts: { hard: hard.length, soft: soft.length, info: info.length },
      active: st.active || null,
      actions: st.actions || {},
      undoLabel: st.undoLabel || null,
      log: Array.isArray(st.log) ? st.log : [],
      note: st.note || null,
      /* 摺疊狀態由呼叫端帶進來：重畫時必須照它畫，否則使用者的收合／展開會被翻掉 */
      collapsed: !!st.collapsed,
      softOpen: !!st.softOpen
    };
  }

  /* 沒有衝突、但還有可復原的動作：只留一列「復原列」。
   * 最後一個衝突被解除時，整張卡若跟著消失，按錯的人就沒有入口復原（堆疊還在記憶體裡）。
   * 沒有可復原的動作時回 null，呼叫端照舊把卡片藏起來。 */
  function buildUndoModel(state) {
    const st = state || {};
    if (!txt(st.undoLabel)) return null;
    return {
      undoOnly: true,
      undoLabel: txt(st.undoLabel),
      last: txt(st.last),
      log: Array.isArray(st.log) ? st.log : []
    };
  }

  function chipHTML(chip) {
    const badge = chip.kept ? "<span class=\"cn-badge\">已保留</span>"
      : (chip.pending ? "<span class=\"cn-badge cn-badge-pending\">待處理</span>" : "");
    return "<button type=\"button\" class=\"cn-chip cn-chip-act\" data-ci=\"" + chip.ci + "\" data-si=\"" +
      chip.si + "\">" + esc(chip.text) + badge + "</button>";
  }

  function actsHTML(model, r) {
    const a = model.active;
    if (!a || a.ci !== r.ci) return "";
    const list = model.actions[r.ci + ":" + a.si] || [];
    if (!list.length) return "";
    const btns = list.map(function (act) {
      return "<button type=\"button\" class=\"cn-act cn-act-" + txt(act.tone || "soft") + "\" data-act=\"" +
        txt(act.id) + "\" data-ci=\"" + r.ci + "\" data-si=\"" + a.si + "\" title=\"" + esc(act.hint || "") + "\">" +
        esc(act.label) + "</button>";
    }).join("");
    const hint = list.map(function (act) { return act.hint; }).filter(Boolean).join(" ");
    return "<div class=\"cn-acts\">" + btns + "<span class=\"cn-act-hint\">" + esc(hint) + "</span></div>";
  }

  function rowHTML(model, r) {
    const groups = r.groups.map(function (g) {
      const chips = g.chips.map(chipHTML).join("");
      const plain = g.tags.map(function (t) { return "<span class=\"cn-chip\">" + esc(t) + "</span>"; }).join("");
      const body = chips || plain;
      const src = g.source ? "<span class=\"cn-src\">" + esc(g.source) + "</span>" : "";
      return "<div class=\"cn-group\">" + src + "<span class=\"cn-chips\">" + body + "</span></div>";
    }).join("");
    const srcLine = (r.sources && r.sources.length)
      ? "<div class=\"cn-src-line\">來源：" + r.sources.map(esc).join("、") + "</div>"
      : "";
    return "<div class=\"cn-row cn-row-" + r.level + "\">" +
      "<div class=\"cn-row-title\">" + esc(r.title) + "</div>" +
      "<div class=\"cn-why\">" + esc(r.why) + "</div>" +
      groups + srcLine + actsHTML(model, r) + "</div>";
  }

  /* 別名提醒收成一行：標籤用晶片，來源只出現一次。 */
  function infoHTML(info) {
    if (!info.length) return "";
    const items = info.map(function (r) {
      const chips = r.groups.map(function (g) {
        return g.tags.map(function (t) {
          return "<span class=\"cn-chip\">" + esc(t) + "</span>";
        }).join("");
      }).join("");
      const srcs = [];
      r.groups.forEach(function (g) {
        if (g.source && srcs.indexOf(g.source) < 0) srcs.push(g.source);
      });
      const src = srcs.length ? "<span class=\"cn-src\">" + esc(srcs.join("、")) + "</span>" : "";
      return "<span class=\"cn-info-item\"><span class=\"cn-chip-title\">" + esc(r.title) +
        "</span>" + src + chips + "</span>";
    }).join("");
    return "<div class=\"cn-info\"><span class=\"cn-info-lead\">小提醒：這些標籤會一起送出，不影響生成</span>" +
      items + "</div>";
  }

  function summaryLine(counts) {
    const bits = [];
    if (counts.hard) bits.push(counts.hard + " 處直接打架");
    if (counts.soft) bits.push(counts.soft + " 項可能重複");
    if (counts.info) bits.push(counts.info + " 則小提醒");
    return bits.join("・");
  }

  /* 復原列：只有標題、一句說明、復原鈕與關閉鈕；沒有內文，也就沒有可摺疊的東西。 */
  function undoHTML(model) {
    // 說明拆成兩行：第一行是剛才的動作，第二行固定告訴使用者按哪裡（長標籤不會把提示拆斷）
    const last = model.last ? "<span class=\"cn-sub\">上一個動作：" + esc(model.last) + "。</span>" : "";
    return "<div class=\"cn-head cn-head-undo\">" +
      "<div class=\"cn-head-text\"><b>目前沒有衝突了</b>" + last +
      "<span class=\"cn-sub\">不是故意的話，按「復原」就能還原</span></div>" +
      "<div class=\"cn-actions\">" +
      "<button type=\"button\" class=\"btn btn-ghost btn-sm\" data-cn-undo title=\"回到上一個動作之前的狀態\">↺ " +
      esc(model.undoLabel) + "</button>" +
      "<button type=\"button\" class=\"btn btn-ghost btn-icon\" data-cn-close aria-label=\"關閉\">✕</button></div></div>";
  }

  function renderHTML(model) {
    if (!model) return "";
    if (model.undoOnly) return undoHTML(model);
    const counts = model.counts;
    let body = "";
    if (model.hard.length) {
      body += "<section class=\"cn-sec cn-sec-hard\"><div class=\"cn-sec-head\">有 " +
        counts.hard + " 處直接打架</div>" + model.hard.map(function (r) { return rowHTML(model, r); }).join("") + "</section>";
    }
    if (model.soft.length) {
      body += "<details class=\"cn-details\" data-cn-soft=\"1\"" + (model.softOpen ? " open" : "") +
        "><summary class=\"cn-summary\">還有 " +
        counts.soft + " 項可能重複，可能不是你想要的</summary>" +
        model.soft.map(function (r) { return rowHTML(model, r); }).join("") + "</details>";
    }
    if (model.info.length) {
      body += infoHTML(model.info);
    }
    if (model.note) {
      body += "<div class=\"cn-note\"><span class=\"cn-note-title\">" + esc(model.note.title || "") + "</span>" +
        (model.note.lines || []).map(function (line) { return "<span class=\"cn-note-line\">" + esc(line) + "</span>"; }).join("") +
        "</div>";
    }
    if (model.log && model.log.length) {
      body += "<div class=\"cn-log\">" + model.log.map(function (line) {
        return "<span class=\"cn-log-line\">" + esc(line) + "</span>";
      }).join("") + "</div>";
    }
    const undo = model.undoLabel
      ? "<button type=\"button\" class=\"btn btn-ghost btn-sm\" data-cn-undo title=\"回到上一個動作之前的狀態\">↺ " +
        esc(model.undoLabel) + "</button>"
      : "<button type=\"button\" class=\"btn btn-ghost btn-sm\" data-cn-undo disabled title=\"沒有可復原的動作\">↺ 沒有可復原的動作</button>";
    return "<div class=\"cn-head\"><div class=\"cn-head-text\"><b>生成前提醒</b>" +
      "<span class=\"cn-sub\">" + esc(summaryLine(counts)) +
      "；只是提醒，不會擋生成，也不會自動刪標籤</span></div>" +
      "<div class=\"cn-actions\">" + undo +
      "<button type=\"button\" class=\"btn btn-ghost btn-sm\" data-cn-toggle aria-expanded=\"" +
      (model.collapsed ? "false" : "true") + "\">" + (model.collapsed ? "展開" : "收合") + "</button>" +
      "<button type=\"button\" class=\"btn btn-ghost btn-icon\" data-cn-close aria-label=\"關閉\">✕</button></div></div>" +
      "<div class=\"cn-body\">" + body + "</div>";
  }

  root.ConflictNotice = Object.freeze({
    esc: esc,
    buildModel: buildModel,
    buildUndoModel: buildUndoModel,
    renderHTML: renderHTML,
    infoHTML: infoHTML
  });
})(typeof window !== "undefined" ? window : globalThis);
