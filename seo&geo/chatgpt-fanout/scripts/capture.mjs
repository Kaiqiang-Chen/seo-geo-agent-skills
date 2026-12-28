// ChatGPT fan-out 采集脚本（支持标准 Playwright 或自定义注入的浏览器自动化运行时）
// 用法（标准 Node + Playwright）：
//   CHROME_PROFILE_DIR=/path/to/logged-in-profile \
//   FANOUT_JOBS='[{"handle":"topic-a","query":"best project management tool"}]' \
//   node capture.mjs
// 环境变量：
//   FANOUT_JOBS        JSON 字符串，[{"handle":"<短名>","query":"<查询>"}, ...]（也可作为最后一个 argv 传入）
//   FANOUT_RUNS        每个 query 跑几轮，默认 3（多轮无个性化采集标准）
//   FANOUT_OUT         输出目录，默认 ./fanout-<YYYY-MM-DD>/
//   CHROME_PROFILE_DIR 标准 Playwright 模式下已登录 ChatGPT 的用户数据目录路径
// 产出：每轮 <handle>-<query>-<hash8>-r<n>.sse.txt 原始流、progress.log（断点续跑）、fanout-results.json
// 退出登录或个性化无法关闭时：整批中止，避免无效空跑
import { makeSseFilename, parseSseText } from "./parse-sse.mjs";

const fs = await import("node:fs/promises");

const cliArgs = process.argv.slice(2);
const cfgRaw = process.env.FANOUT_JOBS || cliArgs.at(-1) || "[]";
const JOBS = JSON.parse(cfgRaw);
const RUNS = Number(process.env.FANOUT_RUNS || 3);
const OUT = process.env.FANOUT_OUT || `fanout-${new Date().toISOString().slice(0, 10)}`;
if (!JOBS.length) {
  console.log("no jobs: set FANOUT_JOBS or pass JSON array as CLI argument");
}
await fs.mkdir(OUT, { recursive: true });

let ownedContext = null;
async function initPage() {
  if (typeof globalThis.taskSpace === "function") {
    const task = await globalThis.taskSpace("fanout-capture");
    return task.page("p1");
  }
  const profileDir = process.env.CHROME_PROFILE_DIR;
  if (!profileDir) {
    throw new Error(
      "未检测到注入的浏览器会话。请安装 playwright 并设置 CHROME_PROFILE_DIR=<已登录ChatGPT的浏览器profile目录> 后重试。" +
      " (No injected taskSpace found; install playwright and set CHROME_PROFILE_DIR to a logged-in browser profile.)"
    );
  }
  let playwright;
  try {
    playwright = await import("playwright");
  } catch {
    throw new Error("未找到 playwright 依赖，请先运行 npm install playwright && npx playwright install chromium。");
  }
  ownedContext = await playwright.chromium.launchPersistentContext(profileDir, { headless: false });
  return ownedContext.pages()[0] || (await ownedContext.newPage());
}

const page = await initPage();

let results = [];
try {
  const rawExisting = await fs.readFile(`${OUT}/fanout-results.json`, "utf8");
  const existing = JSON.parse(rawExisting);
  if (!Array.isArray(existing)) throw new Error("fanout-results.json is not an array");
  results = existing;
} catch (e) {
  if (e?.code !== "ENOENT") {
    throw new Error(`现有 ${OUT}/fanout-results.json 已损坏，已中止续跑避免丢失历史记录：${e.message}`);
  }
}

const doneKeys = new Set(
  (await fs.readFile(`${OUT}/progress.log`, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      try {
        const x = JSON.parse(l);
        const doneByStatus = x.status === "ok" || x.status === "zero_search";
        return doneByStatus ? `${x.h}|${x.q}|${x.i}` : null;
      } catch {
        return null;
      }
    })
    .filter(Boolean)
);

const save = async () => {
  const tmp = `${OUT}/fanout-results.json.tmp`;
  await fs.writeFile(tmp, JSON.stringify(results, null, 2));
  await fs.rename(tmp, `${OUT}/fanout-results.json`);
};

const gotoTempChat = async () => {
  for (let a = 0; ; a++) {
    try {
      await page.goto("https://chatgpt.com/?temporary-chat=true", { timeout: 45000 });
      break;
    } catch (e) {
      if (a >= 3) throw e;
      await page.waitForTimeout(5000);
    }
  }
  await page.waitForSelector(".ProseMirror", { timeout: 20000 }).catch(() => {});
  // 横幅渲染通常晚于 .ProseMirror，先等待中英文横幅文字出现后再判断登录与个性化状态
  await page
    .waitForFunction(
      () => {
        const t = document.body?.innerText || "";
        return (
          t.includes("不会使用记忆") ||
          t.includes("可使用记忆") ||
          t.includes("不个性化") ||
          t.includes("登录 / 免费注册") ||
          /temporary chat/i.test(t) ||
          /won['’]t use memory/i.test(t) ||
          /log in/i.test(t)
        );
      },
      undefined,
      { timeout: 15000 }
    )
    .catch(() => {});
};

const isUnpersonalizedText = (t) =>
  t.includes("不会使用记忆") ||
  /won['’]t use memory|not personalized|without memory|personalization\s+off/i.test(t);

const isTempChatBanner = (t) =>
  t.includes("不个性化") ||
  t.includes("不会使用记忆") ||
  t.includes("可使用记忆") ||
  /temporary chat/i.test(t);

// 批量前登录态硬检查：掉线直接中止，不跑空批
await gotoTempChat();
const hasPM = await page.evaluate(() => document.querySelectorAll(".ProseMirror").length);
const body0 = await page.evaluate(() => document.body.innerText);
const loggedOut = body0.includes("登录 / 免费注册") || /\bSign up for free\b/i.test(body0);
if (!hasPM || !isTempChatBanner(body0) || loggedOut) {
  console.log("ABORT: ChatGPT 退出登录或非临时对话（没有 .ProseMirror / Temporary Chat 横幅）。请重新登录后重跑整批。");
  await save();
  throw new Error("chatgpt-logged-out");
}
console.log("✓ 已登录且为临时对话");

for (const job of JOBS) {
  for (let i = 1; i <= RUNS; i++) {
    const key = `${job.handle}|${job.query}|${i}`;
    if (doneKeys.has(key)) continue;
    let r = {
      handle: job.handle,
      query: job.query,
      run: i,
      status: "invalid",
      unpersonalized: false,
      complete: false,
      fanout_queries: [],
      cited_domains: [],
      error: "",
    };
    try {
      await gotoTempChat();
      // 每轮重检登录态与临时对话横幅：中途掉线直接整批中止，不继续空跑
      const turnHasPM = await page.evaluate(() => document.querySelectorAll(".ProseMirror").length);
      const turnBody = await page.evaluate(() => document.body.innerText);
      const turnLoggedOut = turnBody.includes("登录 / 免费注册") || /\bSign up for free\b/i.test(turnBody);
      if (!turnHasPM || !isTempChatBanner(turnBody) || turnLoggedOut) {
        await save();
        throw Object.assign(new Error("chatgpt-logged-out-mid-batch"), { fatalAbort: true });
      }
      // 关闭个性化（临时对话默认仍可能使用记忆；兼容中英文界面并限定菜单作用域）
      for (let k = 0; k < 3 && !isUnpersonalizedText(await page.evaluate(() => document.body.innerText)); k++) {
        try {
          await page.click("text=个性化", { label: "打开个性化菜单" }).catch(() =>
            page.click("button:has-text('Personalization')", { label: "Open personalization menu" })
          );
          await page.waitForTimeout(1200);
          await page.click('button:has-text("不个性化")', { label: "切换不个性化" }).catch(() =>
            page.click('[role="menu"] >> text=/Turn off|Personalization off|Off/i', { label: "Disable personalization" })
          );
          await page.waitForTimeout(2000);
        } catch {
          await page.waitForTimeout(2000);
        }
      }
      const unpersonalized = isUnpersonalizedText(await page.evaluate(() => document.body.innerText));
      r.unpersonalized = unpersonalized;
      if (!unpersonalized) {
        r.error = "unpersonalized-not-confirmed";
        throw new Error(r.error);
      }

      // SSE 截流：克隆 /backend-api/f/conversation 响应流，容错末尾 AbortError
      await page.evaluate(() => {
        window.__fo = { chunks: [], done: false, aborted: false };
        const of = window.__ofetch || window.fetch;
        window.__ofetch = of;
        window.fetch = async function (...a) {
          const res = await of.apply(this, a);
          try {
            const u = (a[0] && a[0].url) || String(a[0]);
            if (/backend-api\/f\/conversation$/.test(u.split("?")[0])) {
              const c = res.clone();
              (async () => {
                const rd = c.body.getReader();
                const d = new TextDecoder();
                try {
                  for (;;) {
                    const { done, value } = await rd.read();
                    if (done) break;
                    if (value) window.__fo.chunks.push(d.decode(value, { stream: true }));
                  }
                } catch {
                  window.__fo.aborted = true;
                } finally {
                  const tail = d.decode();
                  if (tail) window.__fo.chunks.push(tail);
                  window.__fo.done = true;
                }
              })();
            }
          } catch {}
          return res;
        };
      });

      // 清空并核对输入框，防止上一轮残留文字拼接进本轮查询
      await page.click(".ProseMirror", { label: "聚焦输入框" });
      await page.keyboard.press("Meta+A").catch(() => {});
      await page.keyboard.press("Control+A").catch(() => {});
      await page.keyboard.press("Backspace").catch(() => {});
      await page.keyboard.insertText(job.query);
      const typed = await page.evaluate(() => document.querySelector(".ProseMirror")?.textContent || "");
      if (typed.trim() !== job.query.trim()) {
        r.error = `input-mismatch: ${typed.slice(0, 120)}`;
        throw new Error(r.error);
      }
      await page.click('button[aria-label="发送"]', { label: "发送问题" }).catch(() =>
        page.click('button[aria-label="Send prompt"], button[aria-label="Send"]', { label: "Send prompt" }).catch(() =>
          page.keyboard.press("Enter")
        )
      );

      let waited = true;
      await page
        .waitForFunction(
          () =>
            window.__fo &&
            (window.__fo.done ||
              window.__fo.chunks.join("").includes("[DONE]") ||
              window.__fo.chunks.join("").includes("message_stream_complete")),
          undefined,
          { timeout: 150000 }
        )
        .catch(() => {
          waited = false;
        });
      await page.waitForTimeout(6000);
      const { text, aborted } = await page.evaluate(() => ({
        text: window.__fo.chunks.join(""),
        aborted: Boolean(window.__fo.aborted),
      }));
      const hasEndMarker =
        text.includes("[DONE]") ||
        text.includes("message_stream_complete") ||
        text.includes('"is_complete":true');
      // 前端在回答完整结束后仍可能触发 AbortError，因此以真实结束标记为准；仅缺结束标记时才视为中断无效
      const complete = waited && hasEndMarker;

      const sseFile = makeSseFilename(job.handle, job.query, i);
      await fs.writeFile(`${OUT}/${sseFile}`, text);
      const currentUrl = await page.url();
      r = parseSseText(text, {
        handle: job.handle,
        query: job.query,
        run: i,
        sse_file: sseFile,
        unpersonalized,
        complete,
        url: currentUrl,
        error: !complete ? (aborted ? "stream-aborted" : "stream-incomplete") : "",
      });
    } catch (e) {
      if (e?.fatalAbort) {
        if (ownedContext) await ownedContext.close().catch(() => {});
        throw e;
      }
      r.error = String(r.error || e).slice(0, 300);
      r.status = "invalid";
    }

    const idx = results.findIndex((x) => x.handle === r.handle && x.query === r.query && x.run === r.run);
    if (idx >= 0) results[idx] = r;
    else results.push(r);

    // 先落盘 results，再追加 progress.log，避免日志先落盘导致漏存续跑跳过
    await save();
    console.log(
      JSON.stringify({
        h: r.handle,
        q: r.query,
        i: r.run,
        status: r.status,
        n: (r.fanout_queries || []).length,
        cited: (r.cited_sources || []).length,
        err: r.error || "",
      })
    );
    await fs.appendFile(
      `${OUT}/progress.log`,
      JSON.stringify({
        h: r.handle,
        q: r.query,
        i: r.run,
        status: r.status,
        n: (r.fanout_queries || []).length,
        err: (r.error || "").slice(0, 120),
      }) + "\n"
    );
  }
}
if (ownedContext) {
  await ownedContext.close().catch(() => {});
}
console.log(`done → ${OUT}/fanout-results.json`);
