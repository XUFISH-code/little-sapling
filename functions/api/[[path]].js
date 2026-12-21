// 小樹苗學堂大冒險 + 小小創客魔法島 — Cloudflare Pages Function 雲端帳戶同步後端
// app 欄位：sapling（預設，兼容已上線小樹苗 client）/ magic；2026-12-18 起帳戶合併：
// 同名同密碼一個帳戶登入兩個 App（進度 snapshot 仍然分表分開存，唔刪唔混），
// session token 跨 App 通用；排名/community 仍然只回該 App 嘅進度。
// 需要 D1 binding：DB；管理員（衰魚）首次註冊需要環境變數 ADMIN_CLAIM_CODE。
// 只接受同源請求（不輸出 CORS 標頭）。切勿記錄密碼或 session token。

const MAX_SNAPSHOT_BYTES = 3 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_SNAPSHOT_BYTES + 64 * 1024;
const PBKDF2_ITERATIONS = 100000;
const SESSION_MS = 180 * 24 * 60 * 60 * 1000;
const ADMIN_NAME_KEY = "衰魚";
// app 白名單 -> 帳戶表（表名只可來自呢個常數表，唔可以用用戶輸入拼 SQL）
const APP_TABLES = { sapling: "accounts", magic: "accounts_magic" };
function appOf(body, url) {
  const raw = body && body.app != null ? body.app
    : (url ? url.searchParams.get("app") : null);
  if (raw == null || raw === "") return "sapling";
  return Object.prototype.hasOwnProperty.call(APP_TABLES, raw) ? raw : null;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
function err(message, status = 400, extra = {}) {
  return json({ ok: false, error: message, ...extra }, status);
}

// 與前端 userNameKey()/normalizeUserName() 保持一致
export function nameKey(name) {
  let s = String(name == null ? "" : name).replace(/[\u200B-\u200D\uFEFF]/g, "");
  if (s.normalize) s = s.normalize("NFKC");
  s = s.replace(/\s+/g, " ").trim()
    .replace(/([\u3400-\u9FFF]) (?=[\u3400-\u9FFF0-9])/g, "$1")
    .replace(/([0-9]) (?=[\u3400-\u9FFF])/g, "$1");
  return s.replace(/\s+/g, "").toLowerCase();
}
function displayName(name) {
  let s = String(name == null ? "" : name).replace(/[\u200B-\u200D\uFEFF]/g, "");
  if (s.normalize) s = s.normalize("NFKC");
  return s.replace(/\s+/g, " ").trim()
    .replace(/([\u3400-\u9FFF]) (?=[\u3400-\u9FFF0-9])/g, "$1")
    .replace(/([0-9]) (?=[\u3400-\u9FFF])/g, "$1")
    .slice(0, 12).trim();
}

// 新註冊角色名用字檢查（只限新帳戶；登入同既有帳戶唔受影響）
const SIMPLIFIED_ONLY_CHARS = new Set("爱碍罢摆败颁办帮宝报贝备笔毕边变标别宾补参蚕残仓产长尝肠厂畅车彻尘陈称惩迟冲虫础触传创辞从聪达带贷单担胆当党导岛祷盗灯邓敌递点垫电调东动独读赌断对队钝夺鹅恶饿儿尔发罚饭飞费废坟奋愤风凤妇复负盖赶个巩沟构购够顾挂关观馆广归龟国过还汉号贺轰壶护华画话怀坏欢环缓换黄谎汇会浑伙获击机积极际继纪记价驾坚间监简减见荐将奖讲酱浇骄脚搅阶节洁结杰尽进劲经惊竞旧举惧剧据觉军开凯壳课垦恳块宽矿亏扩阔来赖兰拦栏览懒烂劳乐泪类离礼历厉丽连联怜练炼恋凉两辆谅疗辽邻临灵岭领刘龙楼卢陆录驴吕铝绿乱伦轮论罗逻锣马买卖迈脉满猫贸么霉门闷们梦弥觅绵庙灭闽恼脑拟鸟宁农诺欧盘庞赔喷贫频凭苹泼谱栖启气弃迁牵铅谦钱潜浅枪强墙抢乔桥窍窃亲轻倾请庆穷驱权劝却确让饶扰热认韧荣绒软锐洒伞丧骚扫涩杀纱晒伤赏烧绍摄审渗声圣胜湿诗时识实驶势饰试视适释寿兽书枢输术树竖数帅双谁税顺说丝饲耸诉肃岁孙损缩锁滩贪摊谈坛叹汤涛讨腾体屉条贴铁厅听铜统头图团颓洼袜弯万网违围伟伪卫温纹稳问瓮乌无吴务误雾牺习袭戏细峡侠狭辖吓纤贤衔闲显险献县线宪乡详响协胁泻谢锌兴须虚许绪续轩悬选学寻逊压鸦哑亚严盐颜厌砚验阳扬杨养痒样谣药钥叶页业医仪遗译议异忆艺义阴银饮隐应婴鹰营赢拥佣咏涌优忧邮犹诱鱼娱与语御预园圆远愿约跃阅运晕杂灾载脏凿枣责择则贼赠债斩盏战张帐账胀侦针诊镇争证郑织职纸质滞钟终种众昼皱骤诸猪铸专砖转庄装壮准浊资综总纵钻这为没给韩冯萧蒋贾阎邹谭苏龚谌谏谕谚谤谥谧谨谩谪谫谬谮谯谰谲谳谴谵谶锭锲锵锷锸锹锺锼锽锾锿镀镁镂镃镄镅镆镈镉镊镋镌镍镎镏镐镑镒镓镔镕镖镗镘镙镚镛镜镝镞镟镠镡镢镣镤镥镦镧镨镩镪镫镬镭镮镯镰镱镲镳镴镵镶阈阉阊阋阌阍阏阐阑阒阓阕阖阗阘阙阚韦韬韪韫饥饨饩饪饫饬饯饱饴饵饷饺饼饹馀馁馂馃馄馅馇馈馊馋馌馍馎馏馐馑馒馓馔馕驮驯驰驳驵驷驸驹驺驻驼驽驿骀骁骂骃骅骆骇骈骉骊骋骍骎骏骐骑骒骓骔骕骖骗骘骙骛骜骝骞骟骠骡骢骣骥骦骧鸠鸡鸢鸣鸥鸧鸨鸩鸪鸫鸬鸭鸮鸯鸰鸱鸲鸳鸴鸵鸶鸷鸸鸹鸺鸻鸼鸽鸾鸿鹀鹁鹂鹃鹄鹆鹇鹈鹉鹊鹋鹌鹍鹎鹏鹐鹑鹒鹓鹔鹕鹖鹗鹘鹙鹚鹛鹜鹝鹞鹟鹠鹡鹢鹣鹤鹥鹦鹧鹨鹩鹪鹫鹬鹭鹮鹯鹱鹲鹳鱿鱻鱽鱾鳀鳁鳂鳃鳄鳅鳆鳇鳈鳉鳊鳋鳌鳍鳎鳏鳐鳑鳒鳓鳔鳕鳖鳗鳘鳙鳚鳛鳜鳝鳞鳟鳠鳡鳢鳣鳤鳦鳧鳨鳩鳪鳫鳬鳭鳮鳯鳰鳱鳲鳵鳶鳷鳸鳹鳺鳻鳼鳽鳾鳿");
export function hasSimplifiedOnlyChar(name) {
  for (const ch of String(name == null ? "" : name)) {
    if (SIMPLIFIED_ONLY_CHARS.has(ch)) return true;
  }
  return false;
}

function normalizePassword(pw) { return String(pw == null ? "" : pw).trim(); }

function bytesToB64(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64ToBytes(b64) {
  const bin = atob(String(b64 || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64Url(bytes) {
  return bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function randomBytes(n) {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hashPassword(password, saltBytes) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: PBKDF2_ITERATIONS },
    key, 256);
  return new Uint8Array(bits);
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
function timingSafeEqualText(a, b) {
  const ea = new TextEncoder().encode(String(a || ""));
  const eb = new TextEncoder().encode(String(b || ""));
  // 長度不同也要跑完整比較，避免太明顯的時序差異
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length, 1);
  for (let i = 0; i < n; i++) diff |= (ea[i % Math.max(ea.length, 1)] || 0) ^ (eb[i % Math.max(eb.length, 1)] || 0);
  return diff === 0;
}

// 驗證並清理 snapshot：移除裝置密碼、提示與舊存檔碼副本，永遠不存入雲端
const PLAINTEXT_PW_KEYS = new Set([
  "pw", "password", "pass", "plaintextpassword", "plainpassword",
  "hint", "lastsave", "adminrecords", "tester", "pretester",
]);
function stripSensitive(value) {
  if (Array.isArray(value)) { value.forEach(stripSensitive); return; }
  if (!value || typeof value !== "object") return;
  for (const k of Object.keys(value)) {
    if (PLAINTEXT_PW_KEYS.has(k.toLowerCase())) delete value[k];
    else stripSensitive(value[k]);
  }
}
export function cleanSnapshot(snapshot, app = "sapling") {
  if (typeof snapshot !== "string") return null;
  if (new TextEncoder().encode(snapshot).length > MAX_SNAPSHOT_BYTES) return null;
  let data;
  try { data = JSON.parse(snapshot); } catch { return null; }
  if (!data || data.v !== 1) return null;
  if (app === "magic") {
    // 魔法島 snapshot：{v:1, app:"magic", at, account: profilePayload}
    // account 只含 salt+hash（同 MAKER1. 碼一樣），唔含明文密碼；
    // 遞迴清走任何明文密碼／管理員記錄／測試員欄位先存入雲端。
    if (data.app !== "magic" || !data.account || typeof data.account !== "object" ||
        typeof data.account.n !== "string" || !data.account.n.trim()) return null;
    stripSensitive(data);
    return JSON.stringify(data);
  }
  if (typeof data.state !== "string" || !data.state) return null;
  delete data.pw;
  delete data.hint;
  delete data.lastSave;
  return JSON.stringify(data);
}

async function ensureTablesOnce(db) {
  for (const table of Object.values(APP_TABLES)) {
    await db.prepare(
      "CREATE TABLE IF NOT EXISTS " + table + " (" +
      "name_key TEXT PRIMARY KEY, name TEXT NOT NULL, pass_salt TEXT NOT NULL, " +
      "pass_hash TEXT NOT NULL, snapshot TEXT NOT NULL, version INTEGER NOT NULL, " +
      "created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();
  }
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS sessions (" +
    "token_hash TEXT PRIMARY KEY, name_key TEXT NOT NULL, expires_at INTEGER NOT NULL, " +
    "app TEXT NOT NULL DEFAULT 'sapling')").run();
  // 舊版 sessions 表未有 app 欄：補欄，舊 session 預設 sapling，唔影響已登入小樹苗用戶
  try {
    await db.prepare(
      "ALTER TABLE sessions ADD COLUMN app TEXT NOT NULL DEFAULT 'sapling'").run();
  } catch (e) { /* 欄位已存在 */ }
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_sessions_name_key ON sessions(name_key)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS artworks (" +
    "id TEXT PRIMARY KEY, owner TEXT NOT NULL, owner_name TEXT NOT NULL DEFAULT '', " +
    "title TEXT NOT NULL, descr TEXT NOT NULL DEFAULT '', materials TEXT NOT NULL DEFAULT '', " +
    "img TEXT NOT NULL DEFAULT '', hash TEXT NOT NULL, " +
    "status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, reviewed_at INTEGER)").run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_artworks_owner_status ON artworks(owner, status)").run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_artworks_status_created ON artworks(status, created_at)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS wallets (" +
    "name_key TEXT PRIMARY KEY, coins INTEGER NOT NULL, " +
    "sapling_derived INTEGER, magic_coins INTEGER, " +
    "sapling_version INTEGER NOT NULL DEFAULT 0, " +
    "magic_version INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS wallet_tx (" +
    "id TEXT PRIMARY KEY, name_key TEXT NOT NULL, kind TEXT NOT NULL, " +
    "delta INTEGER NOT NULL, qty INTEGER NOT NULL DEFAULT 0, " +
    "result_coins INTEGER NOT NULL, result_stardust INTEGER, " +
    "created_at INTEGER NOT NULL)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS new_players (" +
    "name_key TEXT PRIMARY KEY, name TEXT NOT NULL, app TEXT NOT NULL, " +
    "created_at INTEGER NOT NULL, seen_at INTEGER)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS limited_sticker_grants (" +
    "name_key TEXT PRIMARY KEY, name TEXT NOT NULL, " +
    "granted_at INTEGER NOT NULL, source TEXT NOT NULL DEFAULT '')").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS group_rooms (" +
    "code TEXT PRIMARY KEY, host_key TEXT NOT NULL, state TEXT NOT NULL, " +
    "created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS challenge_results (" +
    "week TEXT NOT NULL, name_key TEXT NOT NULL, name TEXT NOT NULL, " +
    "score INTEGER NOT NULL, duration INTEGER NOT NULL, updated_at INTEGER NOT NULL, " +
    "PRIMARY KEY (week, name_key))").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS chat_messages (" +
    "id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, " +
    "sender_key TEXT NOT NULL, sender_name TEXT NOT NULL, app TEXT NOT NULL, " +
    "body TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_chat_room_id ON chat_messages(room, id)").run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_chat_room_created ON chat_messages(room, created_at)").run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_chat_sender_id ON chat_messages(sender_key, id)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS chat_reads (" +
    "name_key TEXT NOT NULL, room TEXT NOT NULL, last_id INTEGER NOT NULL DEFAULT 0, " +
    "updated_at INTEGER NOT NULL, PRIMARY KEY (name_key, room))").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS chat_presence (" +
    "name_key TEXT PRIMARY KEY, name TEXT NOT NULL, app TEXT NOT NULL, " +
    "last_seen INTEGER NOT NULL)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS chat_friendships (" +
    "user_a TEXT NOT NULL, user_b TEXT NOT NULL, requester TEXT NOT NULL, " +
    "status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, " +
    "updated_at INTEGER NOT NULL, PRIMARY KEY (user_a, user_b))").run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_chat_friendships_a ON chat_friendships(user_a, status)").run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_chat_friendships_b ON chat_friendships(user_b, status)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS chat_reports (" +
    "id INTEGER PRIMARY KEY AUTOINCREMENT, message_id INTEGER NOT NULL, room TEXT NOT NULL, " +
    "reporter_key TEXT NOT NULL, reporter_name TEXT NOT NULL, " +
    "reported_key TEXT NOT NULL, reported_name TEXT NOT NULL, body TEXT NOT NULL, " +
    "reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', " +
    "created_at INTEGER NOT NULL, reviewed_at INTEGER)").run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_chat_reports_status ON chat_reports(status, created_at)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS chat_mutes (" +
    "name_key TEXT PRIMARY KEY, muted_until INTEGER NOT NULL, " +
    "level INTEGER NOT NULL DEFAULT 1, report_id INTEGER, updated_at INTEGER NOT NULL)").run();
  for (const col of ["mute_level INTEGER NOT NULL DEFAULT 0", "muted_until INTEGER",
    "auto_action TEXT NOT NULL DEFAULT ''",
    "appeal_text TEXT NOT NULL DEFAULT ''",
    "appeal_status TEXT NOT NULL DEFAULT 'none'",
    "appeal_at INTEGER", "appeal_reviewed_at INTEGER"]) {
    try { await db.prepare("ALTER TABLE chat_reports ADD COLUMN " + col).run(); }
    catch (e) { /* 欄位已存在 */ }
  }
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS invite_codes (" +
    "name_key TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, " +
    "created_at INTEGER NOT NULL)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS invite_redemptions (" +
    "invitee_key TEXT PRIMARY KEY, invitee_name TEXT NOT NULL, " +
    "inviter_key TEXT NOT NULL, inviter_name TEXT NOT NULL, app TEXT NOT NULL, " +
    "inviter_coins INTEGER NOT NULL DEFAULT 0, " +
    "inviter_stardust INTEGER NOT NULL DEFAULT 0, " +
    "invitee_coins INTEGER NOT NULL DEFAULT 0, " +
    "invitee_stardust INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)").run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_invite_redemptions_inviter " +
    "ON invite_redemptions(inviter_key, created_at)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS pending_rewards (" +
    "name_key TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0, " +
    "stardust INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS visits (" +
    "app TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, " +
    "PRIMARY KEY (app, day))").run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS page_views (" +
    "app TEXT NOT NULL, page TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, " +
    "PRIMARY KEY (app, page, day))").run();
}
let ensureTablesPromise = null;
async function ensureTables(db) {
  // 以前每個 API 請求都重跑幾十句 CREATE TABLE/INDEX，通訊輪詢尤其慢。
  // 同一個 Cloudflare isolate 只需要確保一次；新部署會用新 isolate 重新檢查。
  if (!ensureTablesPromise) {
    ensureTablesPromise = ensureTablesOnce(db).catch((e) => {
      ensureTablesPromise = null;
      throw e;
    });
  }
  return ensureTablesPromise;
}

async function readJsonBody(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return null;
  try { return JSON.parse(text || "{}"); } catch { return null; }
}

async function createSession(db, key, app) {
  const token = bytesToB64Url(randomBytes(32));
  const tokenHash = await sha256Hex(token);
  await db.prepare("INSERT INTO sessions (token_hash, name_key, expires_at, app) VALUES (?, ?, ?, ?)")
    .bind(tokenHash, key, Date.now() + SESSION_MS, app).run();
  return token;
}

async function authenticate(request, db, app, options = {}) {
  const header = request.headers.get("authorization") || "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const tokenHash = await sha256Hex(m[1].trim());
  const session = await db.prepare(
    "SELECT token_hash, name_key, expires_at, app FROM sessions WHERE token_hash = ?")
    .bind(tokenHash).first();
  if (!session) return null;
  if (session.expires_at <= Date.now()) {
    await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }
  // 合併帳戶：token 跨 App 通用（身份以 name_key 為準）。
  // 呢個 App 未有進度行、但另一邊有：回 pseudo account（version 0），
  // 之後第一次 save/import 會建立呢邊嘅進度行，唔會掂另一邊進度。
  const account = await db.prepare(
    "SELECT name_key, name, " + (options.light ? "" : "snapshot, ") +
    "version, updated_at FROM " + APP_TABLES[app] + " WHERE name_key = ?")
    .bind(session.name_key).first();
  if (account) return account;
  const otherApp = app === "magic" ? "sapling" : "magic";
  const other = await db.prepare(
    "SELECT name_key, name, version, updated_at FROM " + APP_TABLES[otherApp] +
    " WHERE name_key = ?")
    .bind(session.name_key).first();
  if (!other) return null;
  return { name_key: other.name_key, name: other.name, snapshot: null,
           version: 0, updated_at: 0, needsSnapshot: true };
}


/* ---------- 合併帳戶 helpers ---------- */
function otherAppOf(app) { return app === "magic" ? "sapling" : "magic"; }
async function getAccountRow(db, app, key) {
  return db.prepare(
    "SELECT name_key, name, pass_salt, pass_hash, snapshot, version, created_at, updated_at " +
    "FROM " + APP_TABLES[app] + " WHERE name_key = ?").bind(key).first();
}
async function passwordMatches(row, password) {
  if (!row || password.length < 4) return false;
  const candidate = await hashPassword(password, b64ToBytes(row.pass_salt));
  return timingSafeEqual(candidate, b64ToBytes(row.pass_hash));
}
// 將 entered password 設為兩邊統一密碼（只改有行嗰邊嘅 salt/hash，進度唔郁）
async function unifyPassword(db, key, password) {
  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt);
  for (const table of Object.values(APP_TABLES)) {
    await db.prepare(
      "UPDATE " + table + " SET pass_salt = ?, pass_hash = ? WHERE name_key = ?")
      .bind(bytesToB64(salt), bytesToB64(hash), key).run();
  }
  return { saltB64: bytesToB64(salt), hashB64: bytesToB64(hash) };
}
function snapshotSavedAt(snapshotText) {
  try {
    const d = JSON.parse(snapshotText);
    const at = Number(d.at) || Number(d.account && d.account.savedAt) || 0;
    return at > 0 ? at : 0;
  } catch (e) { return 0; }
}

async function recordNewPlayer(db, key, name, app, now) {
  if (key === ADMIN_NAME_KEY) return false;
  try {
    await db.prepare(
      "INSERT INTO new_players (name_key, name, app, created_at, seen_at) " +
      "VALUES (?, ?, ?, ?, NULL) ON CONFLICT(name_key) DO NOTHING")
      .bind(key, name, app, now).run();
    return true;
  } catch (e) { return false; }
}

async function handleRegister(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const app = appOf(body);
  if (!app) return err("唔支援呢個 App。", 400);
  const table = APP_TABLES[app];
  const name = displayName(body.name);
  const key = nameKey(body.name);
  const password = normalizePassword(body.password);
  if (!key || !name) return err("請輸入角色名。", 400);
  if (password.length < 4) return err("密碼至少要 4 個字。", 400);
  if (password.length > 128) return err("密碼太長。", 400);
  const snapshot = cleanSnapshot(body.snapshot, app);
  if (!snapshot) return err("進度資料唔正確或者太大，註冊唔到。", 400);
  const existing = await getAccountRow(env.DB, app, key);
  if (existing) return err("呢個角色名已經啟用咗雲端帳戶，請直接登入。", 409);
  // 合併：另一邊已有同名帳戶 -> 用返同一密碼即可喺呢邊啟用，唔使認領碼、唔刪另一邊進度
  const otherRow = await getAccountRow(env.DB, otherAppOf(app), key);
  if (!otherRow && hasSimplifiedOnlyChar(name)) return err("有未識別用字，請更改角色名再試。", 400);
  if (otherRow) {
    if (!(await passwordMatches(otherRow, password))) {
      return err("呢個角色名已經喺另一個 App 啟用咗合併帳戶，請輸入返同一個密碼。", 401);
    }
  } else if (key === ADMIN_NAME_KEY) {
    const expected = env.ADMIN_CLAIM_CODE;
    if (!expected || !timingSafeEqualText(body.adminCode, expected)) {
      return err("呢個係管理員帳戶，註冊需要正確嘅管理員認領碼。", 403);
    }
  }

  const salt = otherRow ? b64ToBytes(otherRow.pass_salt) : randomBytes(16);
  const hash = otherRow ? b64ToBytes(otherRow.pass_hash)
    : await hashPassword(password, salt);
  const now = Date.now();
  try {
    await env.DB.prepare(
      "INSERT INTO " + table + " (name_key, name, pass_salt, pass_hash, snapshot, version, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, 1, ?, ?)")
      .bind(key, name, bytesToB64(salt), bytesToB64(hash), snapshot, now, now).run();
  } catch (e) {
    // 併發註冊同名時以資料庫主鍵為準
    if (String(e && e.message || e).match(/unique|constraint/i)) {
      return err("呢個角色名已經啟用咗雲端帳戶，請直接登入。", 409);
    }
    throw e;
  }
  const isNewPlayer = !otherRow && key !== ADMIN_NAME_KEY;
  if (isNewPlayer) await recordNewPlayer(env.DB, key, name, app, now);
  let invite = null;
  if (isNewPlayer && body.inviteCode) {
    try {
      invite = await redeemInvite(env.DB, body.inviteCode, key, name, app, now);
    } catch (e) {
      // 一時性資料庫錯誤自動再試一次，唔好令朋友白白冇咗邀請獎勵
      try {
        invite = await redeemInvite(env.DB, body.inviteCode, key, name, app, now);
      } catch (e2) {
        invite = { status: "error" };
      }
    }
  }
  const token = await createSession(env.DB, key, app);
  return json({ ok: true, app, token, name, version: 1, updatedAt: now, merged: !!otherRow, unified: true, isNewPlayer, invite });
}

async function handleLogin(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const app = appOf(body);
  if (!app) return err("唔支援呢個 App。", 400);
  const key = nameKey(body.name);
  const password = normalizePassword(body.password);
  const account = key ? await getAccountRow(env.DB, app, key) : null;
  const otherRow = key ? await getAccountRow(env.DB, otherAppOf(app), key) : null;
  // 帳戶不存在時也做一次同等成本的雜湊，回覆不洩露帳戶是否存在
  if (!account && !otherRow) await hashPassword(password || " ", new Uint8Array(16));
  const matchHere = await passwordMatches(account, password);
  const matchOther = matchHere ? false : await passwordMatches(otherRow, password);
  if (!matchHere && !matchOther) {
    return err("角色名或密碼唔正確，或者呢個角色未啟用雲端帳戶。", 401);
  }
  // 合併：兩邊舊密碼唔同時，今次入啱嗰個密碼成為統一密碼（進度兩邊都唔郁）
  let merged = false;
  if (account && otherRow &&
      (account.pass_salt !== otherRow.pass_salt || account.pass_hash !== otherRow.pass_hash)) {
    await unifyPassword(env.DB, key, password);
    merged = true;
  }
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?")
    .bind(Date.now()).run();
  const token = await createSession(env.DB, key, app);
  const display = (account || otherRow).name;
  if (!account) {
    // 只喺另一邊有帳戶：登入成功，呢邊未有進度，client 用目前進度首次同步/import 建立
    return json({ ok: true, app, token, name: display, snapshot: null,
      version: 0, updatedAt: 0, needsSnapshot: true, merged: true, unified: true });
  }
  return json({
    ok: true, app, token, name: display, snapshot: account.snapshot,
    version: account.version, updatedAt: account.updated_at,
    merged, unified: true,
  });
}

async function handleSave(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const app = appOf(body);
  if (!app) return err("唔支援呢個 App。", 400);
  const table = APP_TABLES[app];
  const account = await authenticate(request, env.DB, app);
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const snapshot = cleanSnapshot(body.snapshot, app);
  if (!snapshot) return err("進度資料唔正確或者太大，未能同步。", 400);
  const baseVersion = Math.floor(Number(body.baseVersion));
  if (!Number.isFinite(baseVersion) || baseVersion < 0) {
    return err("同步版本唔正確，請重新登入下載最新進度。", 400);
  }
  const now = Date.now();
  if (account.needsSnapshot || account.version === 0) {
    // 合併帳戶喺呢邊第一次同步：用另一邊憑證建立呢邊進度行
    const otherRow = await getAccountRow(env.DB, otherAppOf(app), account.name_key);
    if (!otherRow) return err("登入已過期，請重新登入雲端帳戶。", 401);
    try {
      await env.DB.prepare(
        "INSERT INTO " + table + " (name_key, name, pass_salt, pass_hash, snapshot, version, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, 1, ?, ?)")
        .bind(account.name_key, account.name, otherRow.pass_salt, otherRow.pass_hash,
              snapshot, now, now).run();
    } catch (e) {
      if (!String(e && e.message || e).match(/unique|constraint/i)) throw e;
      const current = await getAccountRow(env.DB, app, account.name_key);
      return err("另一部裝置已經更新咗雲端進度，為免覆蓋，請揀用邊一份。", 409, {
        conflict: true, name: current.name, snapshot: current.snapshot,
        version: current.version, updatedAt: current.updated_at });
    }
    return json({ ok: true, version: 1, updatedAt: now, merged: true });
  }
  const result = await env.DB.prepare(
    "UPDATE " + table + " SET snapshot = ?, version = version + 1, updated_at = ? " +
    "WHERE name_key = ? AND version = ?")
    .bind(snapshot, now, account.name_key, baseVersion).run();
  const changes = result && result.meta ? Number(result.meta.changes || 0) : 0;
  if (!changes) {
    const current = await env.DB.prepare(
      "SELECT name, snapshot, version, updated_at FROM " + table + " WHERE name_key = ?")
      .bind(account.name_key).first();
    return err("另一部裝置已經更新咗雲端進度，為免覆蓋，請揀用邊一份。", 409, {
      conflict: true,
      name: current.name, snapshot: current.snapshot,
      version: current.version, updatedAt: current.updated_at,
    });
  }
  return json({ ok: true, version: baseVersion + 1, updatedAt: now });
}


async function handleMe(request, env, url) {
  const app = appOf(null, url);
  if (!app) return err("唔支援呢個 App。", 400);
  const account = await authenticate(request, env.DB, app);
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const otherRow = await getAccountRow(env.DB, otherAppOf(app), account.name_key);
  const wantSnapshot = url.searchParams.get("snapshot") === "1";
  return json({ ok: true, app, name: account.name, version: account.version,
    updatedAt: account.updated_at, needsSnapshot: !!account.needsSnapshot,
    otherApp: otherAppOf(app), otherExists: !!otherRow,
    otherVersion: otherRow ? otherRow.version : 0,
    otherUpdatedAt: otherRow ? otherRow.updated_at : 0, unified: true,
    ...(wantSnapshot && account.snapshot ? { snapshot: account.snapshot } : {}) });
}

/* 舊存檔碼上雲端：貼 HK3./MAKER1. 解碼後由 client 傳 snapshot+savedAt。
   新碼覆蓋舊碼：savedAt 舊過雲端 updated_at 就拒絕，唔倒退進度。
   未有帳戶就註冊（衰魚要認領碼）；已有合併帳戶就驗同一密碼後更新呢邊進度。 */
async function handleImport(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const app = appOf(body);
  if (!app) return err("唔支援呢個 App。", 400);
  const table = APP_TABLES[app];
  const name = displayName(body.name);
  const key = nameKey(body.name);
  const password = normalizePassword(body.password);
  if (!key || !name) return err("請輸入角色名。", 400);
  if (password.length < 4) return err("密碼至少要 4 個字。", 400);
  if (password.length > 128) return err("密碼太長。", 400);
  const snapshot = cleanSnapshot(body.snapshot, app);
  if (!snapshot) return err("進度資料唔正確或者太大，未能載入雲端。", 400);
  const savedAt = Math.floor(Number(body.savedAt)) ||
    snapshotSavedAt(snapshot) || 0;
  const existing = await getAccountRow(env.DB, app, key);
  const otherRow = await getAccountRow(env.DB, otherAppOf(app), key);
  const now = Date.now();
  if (existing || otherRow) {
    const matchHere = await passwordMatches(existing, password);
    const matchOther = matchHere ? false : await passwordMatches(otherRow, password);
    if (!matchHere && !matchOther) {
      return err("角色名或密碼唔正確，冇載入任何資料。", 401);
    }
    if (existing && savedAt && existing.updated_at > savedAt + 60000) {
      return err("呢串係較舊嘅存檔碼，雲端已經有更新嘅進度，為免倒退，冇覆蓋。請用最新嘅碼。", 409, {
        oldCode: true, updatedAt: existing.updated_at, savedAt });
    }
    const cred = await unifyPassword(env.DB, key, password);
    if (existing) {
      await env.DB.prepare(
        "UPDATE " + table + " SET snapshot = ?, version = version + 1, updated_at = ? WHERE name_key = ?")
        .bind(snapshot, now, key).run();
      const token = await createSession(env.DB, key, app);
      return json({ ok: true, app, token, name: existing.name,
        version: existing.version + 1, updatedAt: now, merged: true, unified: true });
    }
    await env.DB.prepare(
      "INSERT INTO " + table + " (name_key, name, pass_salt, pass_hash, snapshot, version, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, 1, ?, ?)")
      .bind(key, otherRow.name, cred.saltB64, cred.hashB64, snapshot, now, now).run();
    const token = await createSession(env.DB, key, app);
    return json({ ok: true, app, token, name: otherRow.name, version: 1,
      updatedAt: now, merged: true, unified: true });
  }
  if (key === ADMIN_NAME_KEY) {
    const expected = env.ADMIN_CLAIM_CODE;
    if (!expected || !timingSafeEqualText(body.adminCode, expected)) {
      return err("呢個係管理員帳戶，首次啟用需要正確嘅管理員認領碼。", 403);
    }
  }
  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt);
  await env.DB.prepare(
    "INSERT INTO " + table + " (name_key, name, pass_salt, pass_hash, snapshot, version, created_at, updated_at) " +
    "VALUES (?, ?, ?, ?, ?, 1, ?, ?)")
    .bind(key, name, bytesToB64(salt), bytesToB64(hash), snapshot, now, now).run();
  const isNewPlayer = key !== ADMIN_NAME_KEY;
  if (isNewPlayer) await recordNewPlayer(env.DB, key, name, app, now);
  const token = await createSession(env.DB, key, app);
  return json({ ok: true, app, token, name, version: 1, updatedAt: now, unified: true, isNewPlayer });
}


/* ---------- 共用錢包：小樹苗金幣同魔法島金幣同一個餘額 ----------
   小樹苗金幣係由成績／兌換記錄推算（derived），魔法島金幣係帳戶欄位；
   兩邊 client 先上載自己 snapshot，再報目前推算／欄位值同 snapshot version，
   後端用差額入帳（賺正數、使負數），requestId 防重試重複入帳，
   同一 snapshot version 只入一次差額。首次由小樹苗建立錢包嗰陣，
   將小樹苗餘額加魔法島 snapshot 入面嘅金幣合埋做共用餘額，兩邊錢都保留。
   500 金幣買 1 星塵：由共用錢包扣，入魔法島 nutrients（唔計每日賺星塵上限）。 */
const STARDUST_COIN_PRICE = 500;
function magicSnapshotCoins(row) {
  if (!row || !row.snapshot) return 0;
  try {
    const d = JSON.parse(row.snapshot);
    return Math.max(0, Math.floor(Number(d && d.account && d.account.coins) || 0));
  } catch (e) { return 0; }
}
async function getWallet(db, key) {
  return db.prepare(
    "SELECT name_key, coins, sapling_derived, magic_coins, sapling_version, " +
    "magic_version, updated_at FROM wallets WHERE name_key = ?").bind(key).first();
}
function walletJson(wallet, extra = {}) {
  return json({ ok: true, exists: !!wallet,
    coins: wallet ? wallet.coins : null,
    price: STARDUST_COIN_PRICE, ...extra });
}
async function handleWalletGet(request, env) {
  const account = await authenticate(request, env.DB, "sapling");
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  return walletJson(await getWallet(env.DB, account.name_key));
}
async function handleWalletSync(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const app = appOf(body);
  if (!app) return err("唔支援呢個 App。", 400);
  const account = await authenticate(request, env.DB, app);
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const requestId = String(body.requestId || "").trim().slice(0, 80);
  const reported = Math.floor(Number(body.coins));
  const baseVersion = Math.floor(Number(body.baseVersion));
  if (!requestId || !Number.isFinite(reported) || Math.abs(reported) > 10000000 ||
      !Number.isFinite(baseVersion) || baseVersion < 0) {
    return err("錢包同步資料唔正確。", 400);
  }
  const key = account.name_key;
  const prior = await env.DB.prepare(
    "SELECT id, name_key, kind, result_coins FROM wallet_tx WHERE id = ?")
    .bind(requestId).first();
  if (prior) {
    if (prior.name_key !== key) return err("錢包同步編號唔正確。", 409);
    const inviteApplied = await flushPendingRewards(env.DB, key);
    return walletJson(await getWallet(env.DB, key), { duplicate: true, inviteApplied });
  }
  const saplingRow = await getAccountRow(env.DB, "sapling", key);
  const magicRow = await getAccountRow(env.DB, "magic", key);
  const thisRow = app === "sapling" ? saplingRow : magicRow;
  if (!thisRow) return err("呢邊未有雲端進度，請先同步一次再用共用錢包。", 409);
  if (thisRow.version !== baseVersion) {
    return err("雲端進度已經更新，請先下載最新進度再同步錢包。", 409,
      { conflict: true, version: thisRow.version });
  }
  let wallet = await getWallet(env.DB, key);
  const now = Date.now();
  if (!wallet) {
    if (app === "magic" && saplingRow) {
      // 後端讀唔到小樹苗推算餘額，要小樹苗 client 報一次先合併到兩邊錢
      return json({ ok: true, exists: false, needsSapling: true,
        price: STARDUST_COIN_PRICE });
    }
    const magicCoins = app === "magic" ? Math.max(0, reported)
      : magicSnapshotCoins(magicRow);
    const saplingDerived = app === "sapling" ? reported : null;
    const coins = (app === "sapling" ? reported : 0) + magicCoins;
    try {
      await env.DB.prepare(
        "INSERT INTO wallets (name_key, coins, sapling_derived, magic_coins, " +
        "sapling_version, magic_version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(key, coins, saplingDerived, magicCoins,
          app === "sapling" ? baseVersion : 0,
          app === "magic" ? baseVersion : (magicRow ? magicRow.version : 0),
          now).run();
    } catch (e) {
      if (!String(e && e.message || e).match(/unique|constraint/i)) throw e;
      wallet = await getWallet(env.DB, key);
      return walletJson(wallet, { seeded: false });
    }
    await env.DB.prepare(
      "INSERT INTO wallet_tx (id, name_key, kind, delta, qty, result_coins, " +
      "result_stardust, created_at) VALUES (?, ?, ?, ?, 0, ?, NULL, ?)")
      .bind(requestId, key, "seed-" + app, coins, coins, now).run();
    const inviteApplied = await flushPendingRewards(env.DB, key);
    return walletJson(await getWallet(env.DB, key), { seeded: true, inviteApplied });
  }
  const versionField = app === "sapling" ? "sapling_version" : "magic_version";
  if (wallet[versionField] === baseVersion) {
    if (app === "magic" && wallet.magic_coins !== wallet.coins) {
      // client 拎到共用餘額後會寫入 a.coins 再上載；baseline 跟住共用餘額，
      // 下一次差額先唔會將小樹苗嗰份錢重複入帳
      await env.DB.prepare(
        "UPDATE wallets SET magic_coins = ? WHERE name_key = ?")
        .bind(wallet.coins, key).run();
    }
    const inviteApplied = await flushPendingRewards(env.DB, key);
    return walletJson(await getWallet(env.DB, key),
      { alreadySynced: true, inviteApplied });
  }
  const baseline = app === "sapling" ? wallet.sapling_derived : wallet.magic_coins;
  // baseline 未有（例如錢包喺魔法島建立、小樹苗第一次報數）：
  // 小樹苗推算餘額係新錢，直接加；魔法島欄位同理。
  const delta = baseline == null ? reported : reported - baseline;
  const coins = wallet.coins + delta;
  const result = await env.DB.prepare(
    "UPDATE wallets SET coins = ?, " +
    (app === "sapling" ? "sapling_derived = ?, sapling_version = ?"
                       : "magic_coins = ?, magic_version = ?") +
    ", updated_at = ? WHERE name_key = ? AND coins = ?")
    .bind(coins, app === "magic" ? coins : reported, baseVersion, now, key,
      wallet.coins).run();
  const changes = result && result.meta ? Number(result.meta.changes || 0) : 0;
  if (!changes) return err("錢包啱啱俾另一邊更新咗，請再同步一次。", 409,
    { walletConflict: true });
  await env.DB.prepare(
    "INSERT INTO wallet_tx (id, name_key, kind, delta, qty, result_coins, " +
    "result_stardust, created_at) VALUES (?, ?, ?, ?, 0, ?, NULL, ?)")
    .bind(requestId, key, "sync-" + app, delta, coins, now).run();
  const inviteApplied = await flushPendingRewards(env.DB, key);
  return walletJson(await getWallet(env.DB, key), { delta, inviteApplied });
}
async function handleExchangeStardust(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const account = await authenticate(request, env.DB, "sapling");
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const qty = Math.floor(Number(body.qty));
  const requestId = String(body.requestId || "").trim().slice(0, 80);
  if (!requestId || !Number.isFinite(qty) || qty < 1 || qty > 100) {
    return err("兌換數量要係 1 至 100 粒星塵。", 400);
  }
  const key = account.name_key;
  const prior = await env.DB.prepare(
    "SELECT id, name_key, kind, qty, result_coins, result_stardust " +
    "FROM wallet_tx WHERE id = ?").bind(requestId).first();
  if (prior) {
    if (prior.name_key !== key || prior.kind !== "stardust") {
      return err("兌換編號唔正確。", 409);
    }
    return json({ ok: true, duplicate: true, qty: prior.qty,
      coins: prior.result_coins, stardust: prior.result_stardust,
      price: STARDUST_COIN_PRICE });
  }
  await flushPendingRewards(env.DB, key);
  const wallet = await getWallet(env.DB, key);
  if (!wallet) {
    return err("共用錢包未合併：請先喺小樹苗登入合併帳戶同步一次。", 409,
      { needsWallet: true });
  }
  const cost = qty * STARDUST_COIN_PRICE;
  if (wallet.coins < cost) {
    return err("共用金幣不足：買 " + qty + " 粒星塵要 " + cost +
      " 金幣，而家有 " + wallet.coins + " 金幣。", 409,
      { coins: wallet.coins, cost });
  }
  const magicRow = await getAccountRow(env.DB, "magic", key);
  if (!magicRow) {
    return err("魔法島嗰邊未有進度，請先去魔法島用同一帳戶玩一次，星塵先有地方入。", 409,
      { needsMagic: true });
  }
  let magicData;
  try { magicData = JSON.parse(magicRow.snapshot); } catch (e) { magicData = null; }
  if (!magicData || !magicData.account) return err("讀唔到魔法島進度，未扣金幣。", 500);
  const now = Date.now();
  const coinsAfter = wallet.coins - cost;
  const stardustAfter = Math.max(0,
    Math.floor(Number(magicData.account.nut) || 0)) + qty;
  magicData.account.nut = stardustAfter;
  magicData.account.coins = coinsAfter;
  magicData.account.savedAt = now;
  magicData.at = now;
  const magicSnapshot = cleanSnapshot(JSON.stringify(magicData), "magic");
  if (!magicSnapshot) return err("魔法島進度唔正確，未扣金幣。", 500);
  // 先條件扣錢包，再入星塵；入唔到就補返錢包，唔會齋扣唔俾
  const debit = await env.DB.prepare(
    "UPDATE wallets SET coins = ?, updated_at = ? WHERE name_key = ? AND coins = ?")
    .bind(coinsAfter, now, key, wallet.coins).run();
  if (!(debit && debit.meta && Number(debit.meta.changes || 0))) {
    return err("錢包啱啱俾另一邊更新咗，請再試一次。", 409,
      { walletConflict: true });
  }
  const credit = await env.DB.prepare(
    "UPDATE accounts_magic SET snapshot = ?, version = version + 1, updated_at = ? " +
    "WHERE name_key = ? AND version = ?")
    .bind(magicSnapshot, now, key, magicRow.version).run();
  if (!(credit && credit.meta && Number(credit.meta.changes || 0))) {
    await env.DB.prepare(
      "UPDATE wallets SET coins = ?, updated_at = ? WHERE name_key = ? AND coins = ?")
      .bind(wallet.coins, Date.now(), key, coinsAfter).run();
    return err("魔法島進度啱啱俾另一部裝置更新咗，未扣金幣，請再試一次。", 409,
      { conflict: true });
  }
  await env.DB.prepare(
    "INSERT INTO wallet_tx (id, name_key, kind, delta, qty, result_coins, " +
    "result_stardust, created_at) VALUES (?, ?, 'stardust', ?, ?, ?, ?, ?)")
    .bind(requestId, key, -cost, qty, coinsAfter, stardustAfter, now).run();
  // 魔法島 client 之後上載新 snapshot 嗰陣，金幣欄位會變成共用餘額；
  // magic_coins baseline 要跟住入星塵後嘅錢包，差額先唔會重複計
  await env.DB.prepare(
    "UPDATE wallets SET magic_coins = ?, magic_version = ? WHERE name_key = ?")
    .bind(coinsAfter, magicRow.version + 1, key).run();
  return json({ ok: true, qty, cost, coins: coinsAfter,
    stardust: stardustAfter, magicVersion: magicRow.version + 1,
    price: STARDUST_COIN_PRICE });
}


async function handleSpendStardust(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const account = await authenticate(request, env.DB, "sapling");
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const qty = Math.floor(Number(body.qty));
  const itemId = String(body.itemId || "").trim().slice(0, 80);
  const requestId = String(body.requestId || "").trim().slice(0, 80);
  if (!requestId || !itemId || !Number.isFinite(qty) || qty < 1 || qty > 50) {
    return err("星塵兌換資料唔正確。", 400);
  }
  const key = account.name_key;
  const prior = await env.DB.prepare(
    "SELECT id, name_key, kind, qty, result_coins, result_stardust " +
    "FROM wallet_tx WHERE id = ?").bind(requestId).first();
  if (prior) {
    if (prior.name_key !== key || prior.kind !== "spend-stardust" ||
        prior.qty !== qty) {
      return err("星塵兌換編號唔正確。", 409);
    }
    return json({ ok: true, duplicate: true, itemId, qty: prior.qty,
      coins: prior.result_coins, stardust: prior.result_stardust });
  }
  await flushPendingRewards(env.DB, key);
  const magicRow = await getAccountRow(env.DB, "magic", key);
  if (!magicRow) {
    return err("魔法島嗰邊未有進度，星塵未有記錄，請先去魔法島用同一帳戶玩一次再兌換，未扣星塵。", 409,
      { needsMagic: true });
  }
  let magicData;
  try { magicData = JSON.parse(magicRow.snapshot); } catch (e) { magicData = null; }
  if (!magicData || !magicData.account) return err("讀唔到魔法島進度，未扣星塵。", 500);
  const stardustBefore = Math.max(0,
    Math.floor(Number(magicData.account.nut) || 0));
  if (stardustBefore < qty) {
    return err("星塵不足：兌換要 ✨ " + qty + " 粒，而家有 ✨ " +
      stardustBefore + " 粒，未扣星塵。", 409,
      { stardust: stardustBefore, qty });
  }
  const now = Date.now();
  const stardustAfter = stardustBefore - qty;
  magicData.account.nut = stardustAfter;
  magicData.account.savedAt = now;
  magicData.at = now;
  const magicSnapshot = cleanSnapshot(JSON.stringify(magicData), "magic");
  if (!magicSnapshot) return err("魔法島進度唔正確，未扣星塵。", 500);
  const debit = await env.DB.prepare(
    "UPDATE accounts_magic SET snapshot = ?, version = version + 1, updated_at = ? " +
    "WHERE name_key = ? AND version = ?")
    .bind(magicSnapshot, now, key, magicRow.version).run();
  if (!(debit && debit.meta && Number(debit.meta.changes || 0))) {
    return err("魔法島進度啱啱俾另一部裝置更新咗，未扣星塵，請再試一次。", 409,
      { conflict: true });
  }
  const wallet = await getWallet(env.DB, key);
  await env.DB.prepare(
    "INSERT INTO wallet_tx (id, name_key, kind, delta, qty, result_coins, " +
    "result_stardust, created_at) VALUES (?, ?, 'spend-stardust', 0, ?, ?, ?, ?)")
    .bind(requestId, key, qty, wallet ? wallet.coins : 0, stardustAfter, now).run();
  if (wallet) {
    await env.DB.prepare(
      "UPDATE wallets SET magic_coins = ?, magic_version = ? WHERE name_key = ?")
      .bind(wallet.coins, magicRow.version + 1, key).run();
  }
  return json({ ok: true, itemId, qty, stardust: stardustAfter,
    coins: wallet ? wallet.coins : null,
    magicVersion: magicRow.version + 1 });
}

async function handleWalletAdminSet(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const account = await authenticate(request, env.DB, "sapling");
  if (!account || account.name_key !== ADMIN_NAME_KEY) {
    return err("只有衰魚可以改金幣數量。", 403);
  }
  const coins = Math.floor(Number(body.coins));
  const requestId = String(body.requestId || "").trim().slice(0, 80);
  if (!requestId || !Number.isFinite(coins) || coins < 0 || coins > 10000000) {
    return err("金幣數量要係 0 至 10000000。", 400);
  }
  const key = account.name_key;
  const prior = await env.DB.prepare(
    "SELECT id, name_key, kind, result_coins FROM wallet_tx WHERE id = ?")
    .bind(requestId).first();
  if (prior) {
    if (prior.name_key !== key || prior.kind !== "admin-set") {
      return err("改金幣編號唔正確。", 409);
    }
    return walletJson(await getWallet(env.DB, key), { duplicate: true });
  }
  await flushPendingRewards(env.DB, key);
  const wallet = await getWallet(env.DB, key);
  if (!wallet) {
    return err("共用錢包未合併：請先同步一次共用錢包再改。", 409,
      { needsWallet: true });
  }
  const now = Date.now();
  const delta = coins - wallet.coins;
  // magic_coins baseline 跟新餘額，魔法島差額同步唔會將改動重複計；
  // sapling_derived baseline 不變，小樹苗之後賺／使照差額入帳。
  const upd = await env.DB.prepare(
    "UPDATE wallets SET coins = ?, magic_coins = ?, updated_at = ? " +
    "WHERE name_key = ? AND coins = ?")
    .bind(coins, coins, now, key, wallet.coins).run();
  if (!(upd && upd.meta && Number(upd.meta.changes || 0))) {
    return err("錢包啱啱俾另一邊更新咗，請再試一次。", 409,
      { walletConflict: true });
  }
  let magicVersion = wallet.magic_version;
  const magicRow = await getAccountRow(env.DB, "magic", key);
  if (magicRow) {
    let magicData;
    try { magicData = JSON.parse(magicRow.snapshot); } catch (e) { magicData = null; }
    if (magicData && magicData.account) {
      magicData.account.coins = coins;
      magicData.account.savedAt = now;
      magicData.at = now;
      const snap = cleanSnapshot(JSON.stringify(magicData), "magic");
      if (snap) {
        const credit = await env.DB.prepare(
          "UPDATE accounts_magic SET snapshot = ?, version = version + 1, updated_at = ? " +
          "WHERE name_key = ? AND version = ?")
          .bind(snap, now, key, magicRow.version).run();
        if (credit && credit.meta && Number(credit.meta.changes || 0)) {
          magicVersion = magicRow.version + 1;
          await env.DB.prepare(
            "UPDATE wallets SET magic_version = ? WHERE name_key = ?")
            .bind(magicVersion, key).run();
        }
      }
    }
  }
  await env.DB.prepare(
    "INSERT INTO wallet_tx (id, name_key, kind, delta, qty, result_coins, " +
    "result_stardust, created_at) VALUES (?, ?, 'admin-set', ?, 0, ?, NULL, ?)")
    .bind(requestId, key, delta, coins, now).run();
  return walletJson(await getWallet(env.DB, key), { delta, magicVersion });
}

/* ---------- 名片邀請 QR：新玩家註冊成功，邀請者同新玩家都有獎勵 ----------
   邀請者 +200 共用金幣 +2 星塵；新玩家 +100 金幣 +1 星塵。
   每位邀請者最多 30 次有獎邀請，防刷帳戶；已登入／合併舊帳戶唔計。
   獎勵先入 pending_rewards，等共用錢包／魔法島進度齊全先一次過入帳，
   避免錢包未合併或者魔法島未有進度嗰陣唔見獎勵。 */
const INVITE_REWARD_CAP = 30;
const INVITE_REWARDS = {
  inviterCoins: 200, inviterStardust: 2,
  inviteeCoins: 100, inviteeStardust: 1,
};
function normalizeInviteCode(raw) {
  return String(raw == null ? "" : raw).toUpperCase()
    .replace(/[^A-Z0-9]/g, "").slice(0, 16);
}
async function getOrCreateInviteCode(db, key, now) {
  const existing = await db.prepare(
    "SELECT code FROM invite_codes WHERE name_key = ?").bind(key).first();
  if (existing) return existing.code;
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 12; attempt++) {
    let code = "";
    for (const b of randomBytes(8)) code += alphabet[b % alphabet.length];
    try {
      await db.prepare(
        "INSERT INTO invite_codes (name_key, code, created_at) VALUES (?, ?, ?)")
        .bind(key, code, now).run();
      return code;
    } catch (e) {
      const row = await db.prepare(
        "SELECT code FROM invite_codes WHERE name_key = ?").bind(key).first();
      if (row) return row.code;
      if (!String(e && e.message || e).match(/unique|constraint/i)) throw e;
    }
  }
  throw new Error("invite code generation failed");
}
async function addPendingReward(db, key, coins, stardust, now) {
  if (!coins && !stardust) return;
  await db.prepare(
    "INSERT INTO pending_rewards (name_key, coins, stardust, updated_at) " +
    "VALUES (?, ?, ?, ?) ON CONFLICT(name_key) DO UPDATE SET " +
    "coins = coins + excluded.coins, " +
    "stardust = stardust + excluded.stardust, updated_at = excluded.updated_at")
    .bind(key, coins, stardust, now).run();
}
async function flushPendingRewards(db, key, now = Date.now()) {
  const empty = { coinsApplied: 0, stardustApplied: 0,
    pendingCoins: 0, pendingStardust: 0, magicVersion: null, stardust: null };
  const pending = await db.prepare(
    "SELECT coins, stardust FROM pending_rewards WHERE name_key = ?")
    .bind(key).first();
  if (!pending) return empty;
  const wantCoins = Math.max(0, Math.floor(Number(pending.coins) || 0));
  const wantStardust = Math.max(0, Math.floor(Number(pending.stardust) || 0));
  if (!wantCoins && !wantStardust) return empty;
  // 先 claim 成份 pending，兩個請求同時 flush 都唔會重複入帳；
  // 入唔到嘅部分之後加返 pending。
  const claim = await db.prepare(
    "UPDATE pending_rewards SET coins = 0, stardust = 0, updated_at = ? " +
    "WHERE name_key = ? AND coins = ? AND stardust = ?")
    .bind(now, key, wantCoins, wantStardust).run();
  if (!(claim && claim.meta && Number(claim.meta.changes || 0))) return empty;

  let coinsApplied = 0;
  let stardustApplied = 0;
  let magicVersion = null;
  let stardustAfter = null;
  const wallet = await getWallet(db, key);
  const magicRow = await getAccountRow(db, "magic", key);
  const newCoins = wallet ? wallet.coins + wantCoins : null;
  let magicUpdated = false;

  if (magicRow && (wantStardust > 0 || (wallet && wantCoins > 0))) {
    let magicData = null;
    try { magicData = JSON.parse(magicRow.snapshot); } catch (e) { magicData = null; }
    if (magicData && magicData.account) {
      stardustAfter = Math.max(0,
        Math.floor(Number(magicData.account.nut) || 0)) + wantStardust;
      magicData.account.nut = stardustAfter;
      if (wallet && wantCoins > 0) magicData.account.coins = newCoins;
      magicData.account.savedAt = now;
      magicData.at = now;
      const snap = cleanSnapshot(JSON.stringify(magicData), "magic");
      if (snap) {
        const upd = await db.prepare(
          "UPDATE accounts_magic SET snapshot = ?, version = version + 1, updated_at = ? " +
          "WHERE name_key = ? AND version = ?")
          .bind(snap, now, key, magicRow.version).run();
        if (upd && upd.meta && Number(upd.meta.changes || 0)) {
          magicUpdated = true;
          stardustApplied = wantStardust;
          magicVersion = magicRow.version + 1;
        } else {
          stardustAfter = null;
        }
      } else {
        stardustAfter = null;
      }
    }
  }

  if (wallet && wantCoins > 0 && (!magicRow || magicUpdated)) {
    const upd = await db.prepare(
      "UPDATE wallets SET coins = ?, magic_coins = ?, magic_version = ?, updated_at = ? " +
      "WHERE name_key = ? AND coins = ?")
      .bind(newCoins,
        magicRow ? newCoins : wallet.magic_coins,
        magicVersion == null ? wallet.magic_version : magicVersion,
        now, key, wallet.coins).run();
    if (upd && upd.meta && Number(upd.meta.changes || 0)) {
      coinsApplied = wantCoins;
    } else if (magicUpdated) {
      // 錢包入唔到就還原魔法島 snapshot，成份獎勵留返 pending
      await db.prepare(
        "UPDATE accounts_magic SET snapshot = ?, version = version + 1, updated_at = ? " +
        "WHERE name_key = ? AND version = ?")
        .bind(magicRow.snapshot, Date.now(), key, magicVersion).run();
      magicUpdated = false;
      stardustApplied = 0;
      stardustAfter = null;
      magicVersion = null;
    }
  } else if (wallet && wantCoins === 0 && magicUpdated) {
    await db.prepare(
      "UPDATE wallets SET magic_version = ?, updated_at = ? WHERE name_key = ?")
      .bind(magicVersion, now, key).run();
  }

  const remainCoins = wantCoins - coinsApplied;
  const remainStardust = wantStardust - stardustApplied;
  if (remainCoins || remainStardust) {
    await addPendingReward(db, key, remainCoins, remainStardust, now);
  }
  if (coinsApplied || stardustApplied) {
    const txId = "invite-" + key + "-" + now + "-" +
      bytesToB64Url(randomBytes(6));
    await db.prepare(
      "INSERT INTO wallet_tx (id, name_key, kind, delta, qty, result_coins, " +
      "result_stardust, created_at) VALUES (?, ?, 'invite-reward', ?, ?, ?, ?, ?)")
      .bind(txId, key, coinsApplied, stardustApplied,
        wallet ? wallet.coins + coinsApplied : 0,
        stardustAfter, now).run();
  }
  return { coinsApplied, stardustApplied,
    pendingCoins: remainCoins, pendingStardust: remainStardust,
    magicVersion, stardust: stardustAfter };
}
async function redeemInvite(db, rawCode, inviteeKey, inviteeName, app, now) {
  const code = normalizeInviteCode(rawCode);
  if (!code) return { status: "invalid" };
  const inviteRow = await db.prepare(
    "SELECT name_key, code FROM invite_codes WHERE code = ?")
    .bind(code).first();
  if (!inviteRow) return { status: "invalid" };
  const inviterKey = inviteRow.name_key;
  if (inviterKey === inviteeKey) return { status: "self" };
  const existing = await db.prepare(
    "SELECT invitee_key FROM invite_redemptions WHERE invitee_key = ?")
    .bind(inviteeKey).first();
  if (existing) return { status: "already" };
  const inviterRow = await getAccountRow(db, "sapling", inviterKey) ||
    await getAccountRow(db, "magic", inviterKey);
  if (!inviterRow) return { status: "invalid" };
  const countRow = await db.prepare(
    "SELECT COUNT(*) AS n FROM invite_redemptions WHERE inviter_key = ?")
    .bind(inviterKey).first();
  const rewarded = Number(countRow && countRow.n || 0) < INVITE_REWARD_CAP;
  const amounts = rewarded ? INVITE_REWARDS : {
    inviterCoins: 0, inviterStardust: 0, inviteeCoins: 0, inviteeStardust: 0 };
  const inserted = await db.prepare(
    "INSERT INTO invite_redemptions (invitee_key, invitee_name, inviter_key, " +
    "inviter_name, app, inviter_coins, inviter_stardust, invitee_coins, " +
    "invitee_stardust, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(invitee_key) DO NOTHING")
    .bind(inviteeKey, inviteeName, inviterKey, inviterRow.name, app,
      amounts.inviterCoins, amounts.inviterStardust,
      amounts.inviteeCoins, amounts.inviteeStardust, now).run();
  if (!(inserted && inserted.meta && Number(inserted.meta.changes || 0))) {
    return { status: "already" };
  }
  if (rewarded) {
    await addPendingReward(db, inviterKey,
      amounts.inviterCoins, amounts.inviterStardust, now);
    await addPendingReward(db, inviteeKey,
      amounts.inviteeCoins, amounts.inviteeStardust, now);
  }
  return { status: rewarded ? "rewarded" : "capped",
    inviterName: inviterRow.name, ...amounts };
}
async function handleInviteMe(request, env, url) {
  const app = appOf(null, url) || "sapling";
  const account = await authenticate(request, env.DB, app);
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const now = Date.now();
  // 獎勵入帳一時失敗唔可以令成個邀請 QR 出錯：照回邀請碼，獎勵留返 pending 下次再入
  let applied = { coinsApplied: 0, stardustApplied: 0, magicVersion: null, stardust: null };
  try { applied = await flushPendingRewards(env.DB, account.name_key, now); }
  catch (e) { /* 下次開邀請區會再試 */ }
  const code = await getOrCreateInviteCode(env.DB, account.name_key, now);
  const stats = await env.DB.prepare(
    "SELECT COUNT(*) AS n, COALESCE(SUM(inviter_coins), 0) AS coins, " +
    "COALESCE(SUM(inviter_stardust), 0) AS stardust " +
    "FROM invite_redemptions WHERE inviter_key = ?")
    .bind(account.name_key).first();
  const recentRows = await env.DB.prepare(
    "SELECT invitee_name, app, inviter_coins, created_at " +
    "FROM invite_redemptions WHERE inviter_key = ? " +
    "ORDER BY created_at DESC LIMIT 10")
    .bind(account.name_key).all();
  const pending = await env.DB.prepare(
    "SELECT coins, stardust FROM pending_rewards WHERE name_key = ?")
    .bind(account.name_key).first();
  const wallet = await getWallet(env.DB, account.name_key);
  const magicRow = await getAccountRow(env.DB, "magic", account.name_key);
  let stardust = applied.stardust;
  if (stardust == null && magicRow) {
    try {
      const d = JSON.parse(magicRow.snapshot);
      stardust = Math.max(0, Math.floor(Number(d.account.nut) || 0));
    } catch (e) { stardust = null; }
  }
  return json({ ok: true, code, name: account.name,
    inviteCount: Number(stats && stats.n || 0), cap: INVITE_REWARD_CAP,
    earnedCoins: Number(stats && stats.coins || 0),
    earnedStardust: Number(stats && stats.stardust || 0),
    rewards: INVITE_REWARDS,
    applied,
    pendingCoins: Math.max(0, Math.floor(Number(pending && pending.coins) || 0)),
    pendingStardust: Math.max(0,
      Math.floor(Number(pending && pending.stardust) || 0)),
    coins: wallet ? wallet.coins : null, stardust,
    magicVersion: applied.magicVersion,
    recent: (recentRows && recentRows.results ? recentRows.results : [])
      .map((r) => ({ name: r.invitee_name, app: r.app,
        rewarded: Number(r.inviter_coins || 0) > 0,
        createdAt: r.created_at })) });
}

async function handleAdminNewPlayers(request, env) {
  const account = await authenticate(request, env.DB, "sapling");
  if (!account || account.name_key !== ADMIN_NAME_KEY) {
    return err("只有衰魚可以睇新玩家通知。", 403);
  }
  const rows = await env.DB.prepare(
    "SELECT name_key, name, app, created_at FROM new_players " +
    "WHERE seen_at IS NULL ORDER BY created_at ASC LIMIT 50").all();
  const players = (rows && rows.results ? rows.results : []).map((r) => ({
    id: r.name_key, name: r.name, app: r.app, createdAt: r.created_at,
  }));
  return json({ ok: true, players });
}
async function handleAdminNewPlayersSeen(request, env) {
  const account = await authenticate(request, env.DB, "sapling");
  if (!account || account.name_key !== ADMIN_NAME_KEY) {
    return err("只有衰魚可以確認新玩家通知。", 403);
  }
  const body = await readJsonBody(request);
  const ids = body && Array.isArray(body.ids) ? body.ids.slice(0, 50) : [];
  const now = Date.now();
  for (const id of ids) {
    await env.DB.prepare(
      "UPDATE new_players SET seen_at = ? WHERE name_key = ? AND seen_at IS NULL")
      .bind(now, String(id)).run();
  }
  return json({ ok: true, seen: ids.length });
}

async function handleCommunity(request, env, url) {
  const app = appOf(null, url);
  if (!app) return err("唔支援呢個 App。", 400);
  const account = await authenticate(request, env.DB, app);
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const rows = await env.DB.prepare(
    "SELECT name, snapshot, version, updated_at FROM " + APP_TABLES[app] + " " +
    "WHERE name_key != ? ORDER BY updated_at DESC LIMIT 200")
    .bind(account.name_key).all();
  const users = (rows && rows.results ? rows.results : []).map((r) => ({
    name: r.name, snapshot: r.snapshot, version: r.version, updatedAt: r.updated_at,
  }));
  return json({ ok: true, users });
}

async function handleVisit(request, env) {
  const body = await readJsonBody(request);
  const app = appOf(body, null);
  if (!app) return err("app 唔正確。", 400);
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  await env.DB.prepare(
    "INSERT INTO visits (app, day, count) VALUES (?, ?, 1) " +
    "ON CONFLICT(app, day) DO UPDATE SET count = count + 1")
    .bind(app, day).run();
  return json({ ok: true });
}

const PAGE_VIEW_PAGES = {
  sapling: ["home","growth","explorers","forest","dictation","rankings","rewards","more","kindergarten","essay","shop","announcements","tutorial","messages"],
  magic: ["home","draw","code","sci","gallery","publish","rank","reward","sky","profile","lessons","ann","save","messages"],
};
async function handlePageView(request, env) {
  const body = await readJsonBody(request);
  const app = appOf(body, null);
  if (!app || !PAGE_VIEW_PAGES[app]) return err("app 唔正確。", 400);
  const pages = body && body.pages && typeof body.pages === "object" ? body.pages : {};
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  let total = 0;
  for (const page of PAGE_VIEW_PAGES[app]) {
    const n = Math.min(200, Math.max(0, Math.floor(Number(pages[page]) || 0)));
    if (!n) continue;
    total += n;
    await env.DB.prepare(
      "INSERT INTO page_views (app, page, day, count) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(app, page, day) DO UPDATE SET count = count + excluded.count")
      .bind(app, page, day, n).run();
  }
  return json({ ok: true, counted: total });
}

async function handleAdminStats(request, env) {
  const account = await authenticate(request, env.DB, "sapling");
  if (!account || account.name_key !== ADMIN_NAME_KEY) {
    return err("只有管理員可以睇使用量。", 403);
  }
  const now = Date.now();
  const out = { ok: true, now, apps: {} };
  for (const [app, table] of Object.entries(APP_TABLES)) {
    const rows = await env.DB.prepare(
      "SELECT name, version, created_at, updated_at, LENGTH(snapshot) AS bytes FROM " +
      table + " ORDER BY updated_at DESC LIMIT 500").all();
    const users = (rows && rows.results ? rows.results : []).map((r) => ({
      name: r.name, version: r.version, createdAt: r.created_at,
      updatedAt: r.updated_at, bytes: r.bytes,
    }));
    const visits = await env.DB.prepare(
      "SELECT day, count FROM visits WHERE app = ? ORDER BY day DESC LIMIT 14")
      .bind(app).all();
    const visitRows = visits && visits.results ? visits.results : [];
    const pv = await env.DB.prepare(
      "SELECT page, day, count FROM page_views WHERE app = ? AND day >= date('now', '+8 hours', '-13 days') ORDER BY count DESC")
      .bind(app).all();
    const pvRows = pv && pv.results ? pv.results : [];
    const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const pvMap = {};
    for (const r of pvRows) {
      if (!pvMap[r.page]) pvMap[r.page] = { page: r.page, today: 0, last14: 0 };
      pvMap[r.page].last14 += r.count;
      if (r.day === today) pvMap[r.page].today += r.count;
    }
    const pageViews = Object.values(pvMap).sort((a, b) => b.last14 - a.last14);
    out.apps[app] = {
      accounts: users.length,
      active24h: users.filter((u) => now - u.updatedAt < 86400000).length,
      active7d: users.filter((u) => now - u.updatedAt < 7 * 86400000).length,
      totalBytes: users.reduce((a, u) => a + (u.bytes || 0), 0),
      users,
      visits: visitRows,
      visitsTotal: visitRows.reduce((a, v) => a + v.count, 0),
      pageViews,
    };
  }
  return json(out);
}

/* ---------- 限定貓貼紙（衰魚直接有；豆豆／玥希解鎖第一棵智慧古樹後登記） ---------- */
const LIMITED_CAT_NAME_KEYS = new Set(["衰魚", "豆豆", "玥希"].map(nameKey));
async function handleLimitedCatClaim(request, env) {
  const account = await authenticate(request, env.DB, "sapling", { light: true });
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  if (!LIMITED_CAT_NAME_KEYS.has(account.name_key))
    return err("呢張限定貼紙只限衰魚、豆豆、玥希。", 403);
  if (account.name_key === nameKey("衰魚"))
    return json({ ok: true, eligible: true, already: true });
  const body = await readJsonBody(request);
  const forestTrees = Math.floor(Number(body && body.forestTrees) || 0);
  const growth = Math.floor(Number(body && body.growth) || 0);
  if (forestTrees < 1 && growth < 2180)
    return err("未解鎖第一棵智慧古樹。", 403, { eligible: false });
  const existing = await env.DB.prepare(
    "SELECT name_key, granted_at FROM limited_sticker_grants WHERE name_key = ?")
    .bind(account.name_key).first();
  if (existing)
    return json({ ok: true, eligible: true, already: true,
      grantedAt: existing.granted_at });
  const now = Date.now();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO limited_sticker_grants " +
    "(name_key, name, granted_at, source) VALUES (?, ?, ?, ?)")
    .bind(account.name_key, account.name, now,
      forestTrees >= 1 ? "forest" : "growth").run();
  return json({ ok: true, eligible: true, already: false, grantedAt: now });
}
async function handleLimitedCatStatus(request, env) {
  const account = await authenticate(request, env.DB, "magic", { light: true });
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  if (!LIMITED_CAT_NAME_KEYS.has(account.name_key))
    return json({ ok: true, eligible: false, limited: false });
  if (account.name_key === nameKey("衰魚"))
    return json({ ok: true, eligible: true, limited: true });
  const row = await env.DB.prepare(
    "SELECT granted_at FROM limited_sticker_grants WHERE name_key = ?")
    .bind(account.name_key).first();
  return json({ ok: true, eligible: !!row, limited: true,
    grantedAt: row ? row.granted_at : null });
}

async function handleSaplingState(request, env) {
  const account = await authenticate(request, env.DB, "magic");
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const row = await env.DB.prepare(
    "SELECT snapshot, updated_at FROM accounts WHERE name_key = ?")
    .bind(account.name_key).first();
  if (!row) return err("小樹苗嗰邊未有進度，請先去小樹苗登入合併帳戶同步一次。", 404);
  let state = "";
  try { state = JSON.parse(row.snapshot).state || ""; } catch (e) {}
  if (!state) return err("讀唔到小樹苗進度。", 500);
  return json({ ok: true, state, updatedAt: row.updated_at });
}


/* ---------- 魔法島作品雲端覆核 ---------- */
const MAX_ARTWORK_IMG_CHARS = 2500000;
const MAX_PENDING_ARTWORKS = 5;

async function handleArtworkSubmit(request, env) {
  const account = await authenticate(request, env.DB, "magic");
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確或者作品太大。", 400);
  const title = String(body.title || "").trim().slice(0, 60);
  const descr = String(body.descr || "").trim().slice(0, 500);
  const materials = String(body.materials || "").trim().slice(0, 200);
  const img = typeof body.img === "string" ? body.img : "";
  const hash = String(body.hash || "").trim().slice(0, 128);
  if (!title || !descr || !materials) return err("請填好題目、創作說明同工具／材料。", 400);
  if (!hash) return err("作品資料唔完整，未能提交覆核。", 400);
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) {
    return err("只接受 JPEG／PNG／WebP 圖片。", 400);
  }
  if (img.length > MAX_ARTWORK_IMG_CHARS) return err("張相太大，請縮細之後再上傳。", 400);
  // 同一幅圖已經交咗覆核：當成功處理，唔好重複入清單
  const dup = await env.DB.prepare(
    "SELECT id, status FROM artworks WHERE owner = ? AND hash = ? AND status = 'pending'")
    .bind(account.name_key, hash).first();
  if (dup) return json({ ok: true, id: dup.id, status: dup.status, duplicate: true });
  const pending = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM artworks WHERE owner = ? AND status = 'pending'")
    .bind(account.name_key).first();
  if (pending && Number(pending.n) >= MAX_PENDING_ARTWORKS) {
    return err("你已經有 " + MAX_PENDING_ARTWORKS + " 幅作品等緊覆核，等管理員覆核完先再交新作啦。", 409);
  }
  const id = "AW" + [...randomBytes(12)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO artworks (id, owner, owner_name, title, descr, materials, img, hash, status, created_at, reviewed_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL)")
    .bind(id, account.name_key, account.name, title, descr, materials, img, hash, now).run();
  return json({ ok: true, id, status: "pending", createdAt: now });
}

async function handleArtworksMine(request, env) {
  const account = await authenticate(request, env.DB, "magic");
  if (!account) return err("登入已過期，請重新登入雲端帳戶。", 401);
  const rows = await env.DB.prepare(
    "SELECT id, title, hash, status, created_at, reviewed_at FROM artworks " +
    "WHERE owner = ? ORDER BY created_at DESC LIMIT 50")
    .bind(account.name_key).all();
  const artworks = (rows && rows.results ? rows.results : []).map((r) => ({
    id: r.id, title: r.title, hash: r.hash, status: r.status,
    createdAt: r.created_at, reviewedAt: r.reviewed_at,
  }));
  return json({ ok: true, artworks });
}

async function requireMagicAdmin(request, env) {
  const account = await authenticate(request, env.DB, "magic");
  if (!account || account.name_key !== ADMIN_NAME_KEY) return null;
  return account;
}

async function handleAdminArtworks(request, env) {
  const account = await requireMagicAdmin(request, env);
  if (!account) return err("只有管理員可以覆核作品。", 403);
  if (new URL(request.url).searchParams.get("count") === "1") {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM artworks WHERE status = 'pending'").first();
    return json({ ok: true, pending: Number((row && row.n) || 0) });
  }
  const rows = await env.DB.prepare(
    "SELECT id, owner, owner_name, title, descr, materials, img, hash, status, created_at " +
    "FROM artworks WHERE status = 'pending' ORDER BY created_at ASC LIMIT 20").all();
  const artworks = (rows && rows.results ? rows.results : []).map((r) => ({
    id: r.id, owner: r.owner_name || r.owner, title: r.title, descr: r.descr,
    materials: r.materials, img: r.img, hash: r.hash, status: r.status,
    createdAt: r.created_at,
  }));
  return json({ ok: true, artworks });
}

async function handleAdminArtworkReview(request, env) {
  const account = await requireMagicAdmin(request, env);
  if (!account) return err("只有管理員可以覆核作品。", 403);
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const id = String(body.id || "").trim();
  const decision = body.decision === "approved" ? "approved"
    : body.decision === "rejected" ? "rejected" : null;
  if (!id || !decision) return err("覆核資料唔正確。", 400);
  const now = Date.now();
  // 覆核完即刪原圖慳位，只留記錄
  const result = await env.DB.prepare(
    "UPDATE artworks SET status = ?, reviewed_at = ?, img = '' WHERE id = ? AND status = 'pending'")
    .bind(decision, now, id).run();
  const changes = result && result.meta ? Number(result.meta.changes || 0) : 0;
  if (!changes) return err("呢幅作品已經覆核咗或者搵唔到。", 409);
  return json({ ok: true, id, status: decision, reviewedAt: now });
}


/* ---------- 四人英語小組討論（衰魚先行；其他用戶 2027-01-01 香港時間起） ---------- */
const GROUP_PUBLIC_AT = Date.UTC(2026, 11, 31, 16, 0, 0); // 2027-01-01 00:00 HKT
const GROUP_ORDERS = [[1,0,2,3],[2,0,3,1],[3,0,1,2]];
const GROUP_AI_NAMES = ["豆豆","玥希","阿晴","小晴"];
function groupGate(account) {
  if (!account) return err("請先登入雲端帳戶。", 401);
  if (account.name_key !== ADMIN_NAME_KEY && Date.now() < GROUP_PUBLIC_AT)
    return err("四人英語小組討論會喺 1 月 1 日正式上線，敬請期待！", 403);
  return null;
}
function groupPublicState(st, account) {
  // 已結束房間每次都用最新規則重計，舊嘅錯分（例如冇發言都有分）重新整理即更正
  if (st.finished) { const r = groupComputeResults(st);
    st = Object.assign({}, st, { scores: r.scores, mvp: r.mvp, consensus: r.consensus }); }
  return { code: st.code, topic: st.topic, host: st.host,
    members: st.members.map(m => ({ name: m.name, ai: !!m.ai, me: m.key === account.name_key })),
    started: !!st.started, phase: st.phase, step: st.step,
    utterances: st.utterances, endVotes: st.endVotes,
    finished: !!st.finished, scores: st.scores || null,
    mvp: st.mvp || null, consensus: st.consensus || null,
    speaking: st.speaking || null, updatedAt: st.updatedAt };
}
async function groupLoad(db, code) {
  const row = await db.prepare("SELECT code, host_key, state FROM group_rooms WHERE code = ?")
    .bind(code).first();
  if (!row) return null;
  try { return JSON.parse(row.state); } catch { return null; }
}
async function groupSave(db, st) {
  st.updatedAt = Date.now();
  await db.prepare("UPDATE group_rooms SET state = ?, updated_at = ? WHERE code = ?")
    .bind(JSON.stringify(st), st.updatedAt, st.code).run();
}
function groupNormText(t) {
  return String(t || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ").trim();
}
function groupTextSimilar(a, b) {
  const na = groupNormText(a), nb = groupNormText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const wa = new Set(na.split(" ")), wb = new Set(nb.split(" "));
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  // 近乎成句一樣（例如咪高峰收到 AI 朗讀回音）先當重複，正常回應唔受影響
  return common / Math.max(wa.size, wb.size) >= 0.92 &&
    Math.abs(wa.size - wb.size) <= 2;
}
function groupIsHostEcho(t) {
  const n = groupNormText(t);
  return /phase (one|two|three) please/.test(n) ||
    /welcome to our group discussion/.test(n) ||
    /do you agree or disagree with your group members/.test(n) ||
    /please share your opinion/.test(n) ||
    /please sum up and say if we have reached a consensus/.test(n);
}
// 只計真正屬於本人嘅有效發言：冇發言、重複提交、AI 回音一律唔計分
function groupValidUtterances(st) {
  const valid = [], seenPhase = new Set();
  for (const u of (st.utterances || [])) {
    const text = String(u.text || "").trim();
    const words = groupNormText(text).split(" ").filter(Boolean);
    if (words.length < 2) continue;
    if (groupIsHostEcho(text)) continue;
    const phaseKey = u.who + ":" + u.phase;
    if (seenPhase.has(phaseKey)) continue;
    if (valid.some(v => groupTextSimilar(v.text, text))) continue;
    seenPhase.add(phaseKey);
    valid.push(u);
  }
  return valid;
}
function groupScoreMember(st, idx, valid) {
  const mine = (valid || groupValidUtterances(st)).filter(u => u.who === idx);
  if (!mine.length) return { name: st.members[idx].name, ai: !!st.members[idx].ai,
    score: 0, utterances: 0, phases: 0, words: 0,
    parts: { participation:0, content:0, reasons:0, interaction:0, grammar:0 },
    comment: "未有有效發言，所以係 0 分。下次試下講一句 I think ... because ..." };
  let words = 0, reasons = 0, interact = 0, grammarErrors = 0;
  const phases = new Set();
  for (const u of mine) {
    const t = String(u.text || "");
    phases.add(u.phase);
    words += groupNormText(t).split(" ").filter(Boolean).length;
    if (/\bbecause\b/i.test(t)) reasons++;
    // 互動要喺相互討論／總結階段真係回應組員先計，首輪自己講唔算互動
    if (u.phase >= 2 &&
        /\b(agree|disagree|good point|also|however|but)\b/i.test(t)) interact++;
    if (/\bI is\b|\bI very like\b|\bhow many money\b/i.test(t)) grammarErrors++;
  }
  const phaseCount = Math.min(3, phases.size);
  const phaseRatio = phaseCount / 3;
  // 每一項都按實際完成階段比例計：只講一階段唔會攞到接近滿分，
  // 文法亦唔再一開口就送滿分，要三階段都講先有機會接近 100。
  const participation = Math.round(25 * phaseRatio);
  const content = Math.min(25,
    Math.round(Math.min(25, (words / mine.length) * 1.6) * phaseRatio));
  const reasonScore = Math.round(20 * Math.min(3, reasons) / 3);
  const interaction = Math.round(15 * Math.min(2, interact) / 2);
  const grammarScore = Math.max(0,
    Math.round(Math.max(0, 15 - grammarErrors * 5) * phaseRatio));
  const score = Math.min(100,
    participation + content + reasonScore + interaction + grammarScore);
  return { name: st.members[idx].name, ai: !!st.members[idx].ai, score,
    utterances: mine.length, phases: phaseCount, words,
    parts: { participation, content, reasons: reasonScore, interaction, grammar: grammarScore },
    comment: reasons ? "有講原因，做得好！" : "下次加 because 講埋原因會更高分。" };
}
function groupComputeResults(st) {
  const valid = groupValidUtterances(st);
  const scores = st.members.map((m, i) => groupScoreMember(st, i, valid));
  // MVP 只可以係真正有發言而且有分嘅人；全員冇發言就冇 MVP
  const eligible = scores.filter(x => x.score > 0 && x.utterances > 0);
  let mvp = [];
  if (eligible.length) {
    const ranked = eligible.slice().sort((a, b) =>
      b.score - a.score || b.phases - a.phases || b.words - a.words ||
      b.parts.interaction - a.parts.interaction ||
      b.parts.reasons - a.parts.reasons);
    const top = ranked[0];
    mvp = ranked.filter(x => x.score === top.score && x.phases === top.phases &&
      x.words === top.words && x.parts.interaction === top.parts.interaction &&
      x.parts.reasons === top.parts.reasons).map(x => x.name);
  }
  const finals = valid.filter(u => u.phase === 3);
  let consensus;
  if (finals.length < 4) consensus = { reached: null, agree: 0,
    text: "未完成三階段，未判定共識" };
  else {
    let agree = 0;
    for (const u of finals) {
      const t = String(u.text || "");
      if (/do not fully agree|not fully agree|disagree/i.test(t)) continue;
      if (/agree|consensus/i.test(t)) agree++;
    }
    consensus = { reached: agree === 4, agree,
      text: agree === 4 ? "✅ 達成共識！四個人都同意" :
        "🤔 未完全達成共識（" + agree + "/4 同意）" };
  }
  return { scores, mvp, consensus };
}
function groupFinish(st) {
  st.finished = true;
  const r = groupComputeResults(st);
  st.scores = r.scores; st.mvp = r.mvp; st.consensus = r.consensus;
}
async function handleGroupCreate(request, env) {
  const account = await authenticate(request, env.DB, "sapling");
  const gate = groupGate(account); if (gate) return gate;
  const body = await readJsonBody(request); if (!body) return err("請求格式唔正確。");
  const topic = Math.max(0, Math.min(3, Math.floor(Number(body.topic) || 0)));
  await env.DB.prepare("DELETE FROM group_rooms WHERE updated_at < ?")
    .bind(Date.now() - 7 * 24 * 3600 * 1000).run();
  let code = "";
  for (let tries = 0; tries < 20 && !code; tries++) {
    const cand = String(Math.floor(100000 + Math.random() * 900000));
    if (!(await groupLoad(env.DB, cand))) code = cand;
  }
  if (!code) return err("開房失敗，請再試。", 500);
  const st = { code, topic, host: account.name,
    members: [{ key: account.name_key, name: account.name, ai: false }],
    started: false, phase: 1, step: 0, utterances: [], endVotes: [],
    finished: false, scores: null, mvp: null, consensus: null,
    speaking: null, updatedAt: Date.now() };
  await env.DB.prepare(
    "INSERT INTO group_rooms (code, host_key, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
    .bind(code, account.name_key, JSON.stringify(st), Date.now(), Date.now()).run();
  return json({ ok: true, room: groupPublicState(st, account) });
}
async function handleGroupJoin(request, env) {
  const account = await authenticate(request, env.DB, "sapling");
  const gate = groupGate(account); if (gate) return gate;
  const body = await readJsonBody(request); if (!body) return err("請求格式唔正確。");
  const code = String(body.code || "").replace(/\D/g, "").slice(0, 6);
  const st = await groupLoad(env.DB, code);
  if (!st) return err("搵唔到呢個房間碼，請核對再試。", 404);
  if (!st.members.some(m => m.key === account.name_key)) {
    if (st.started) return err("討論已經開始，唔可以中途加入。", 409);
    if (st.members.filter(m => !m.ai).length >= 4) return err("房間已經滿 4 人。", 409);
    st.members.push({ key: account.name_key, name: account.name, ai: false });
    await groupSave(env.DB, st);
  }
  return json({ ok: true, room: groupPublicState(st, account) });
}
async function handleGroupGet(request, env, url) {
  const account = await authenticate(request, env.DB, "sapling");
  const gate = groupGate(account); if (gate) return gate;
  const code = String(url.searchParams.get("code") || "").replace(/\D/g, "").slice(0, 6);
  const st = await groupLoad(env.DB, code);
  if (!st) return err("搵唔到呢個房間。", 404);
  if (!st.members.some(m => m.key === account.name_key))
    return err("你唔喺呢個房間入面。", 403);
  return json({ ok: true, room: groupPublicState(st, account) });
}
async function handleGroupAction(request, env) {
  const account = await authenticate(request, env.DB, "sapling");
  const gate = groupGate(account); if (gate) return gate;
  const body = await readJsonBody(request); if (!body) return err("請求格式唔正確。");
  const code = String(body.code || "").replace(/\D/g, "").slice(0, 6);
  const st = await groupLoad(env.DB, code);
  if (!st) return err("搵唔到呢個房間。", 404);
  const myIdx = st.members.findIndex(m => m.key === account.name_key);
  if (myIdx < 0) return err("你唔喺呢個房間入面。", 403);
  const action = String(body.action || "");
  if (action === "start") {
    if (st.members[0].key !== account.name_key) return err("只有房主可以開始討論。", 403);
    if (!st.started) {
      st.started = true; st.phase = 1; st.step = 0;
      for (const name of GROUP_AI_NAMES) {
        if (st.members.length >= 4) break;
        if (!st.members.some(m => m.name === name))
          st.members.push({ key: "ai:" + name, name, ai: true });
      }
    }
  } else if (action === "speaking") {
    st.speaking = { name: account.name, ts: Date.now() };
  } else if (action === "utterance") {
    if (!st.started || st.finished) return err("討論未開始或者已經結束。", 409);
    const order = GROUP_ORDERS[st.phase - 1];
    if (st.step >= order.length) return err("呢個階段已經完成。", 409);
    const who = order[st.step];
    const member = st.members[who];
    const isAiTurn = !!member.ai;
    if (!isAiTurn && member.key !== account.name_key)
      return err("未輪到你發言。", 409);
    if (isAiTurn && st.members[0].key !== account.name_key)
      return err("等房主推進 AI 發言。", 409);
    const text = String(body.text || "").trim().slice(0, 500);
    if (!/[A-Za-z]{2,}/.test(text)) return err("請用英文講一句完整句子。");
    // 防重複提交：前端要講明係邊個階段／邊一步／邊位，過期請求直接拒絕，
    // 避免 AI 同一句重複入賬、計咗落下一位真人度
    if (body.expected && (Number(body.expected.phase) !== st.phase ||
        Number(body.expected.step) !== st.step ||
        Number(body.expected.who) !== who))
      return err("呢句發言已經提交過，唔會重複計分。", 409);
    if (groupIsHostEcho(text) ||
        groupValidUtterances(st).some(v => groupTextSimilar(v.text, text)))
      return err("偵測到重複或者回音發言，唔會計分。請講返自己嘅意見。", 409);
    st.utterances.push({ who, name: member.name, ai: isAiTurn,
      phase: st.phase, text, ts: Date.now() });
    st.speaking = null;
    st.step++;
    if (st.step >= order.length && st.phase < 3) { st.phase++; st.step = 0; }
  } else if (action === "endvote") {
    if (!st.started || st.finished) return err("討論未開始或者已經結束。", 409);
    const i = st.endVotes.indexOf(account.name);
    if (i >= 0) st.endVotes.splice(i, 1); else st.endVotes.push(account.name);
    const humans = st.members.filter(m => !m.ai);
    const humanVoted = humans.every(m => st.endVotes.includes(m.name));
    if (humanVoted) {
      for (const m of st.members)
        if (!st.endVotes.includes(m.name)) st.endVotes.push(m.name);
      groupFinish(st);
    }
  } else return err("唔識呢個動作。");
  await groupSave(env.DB, st);
  return json({ ok: true, room: groupPublicState(st, account) });
}


/* ---------- 朋友挑戰週榜（衰魚先行；其他用戶 2026-12-27 香港時間起，衰魚唔入榜） ---------- */
const CHALLENGE_PUBLIC_AT = Date.UTC(2026, 11, 26, 16, 0, 0); // 2026-12-27 00:00 HKT
function challengeGate(account) {
  if (!account) return err("請先登入雲端帳戶。", 401);
  if (account.name_key !== ADMIN_NAME_KEY && Date.now() < CHALLENGE_PUBLIC_AT)
    return err("朋友挑戰週榜會喺 12 月 27 日正式上線，敬請期待！", 403);
  return null;
}
function challengeWeek(v) {
  const w = String(v || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : null;
}
async function handleChallengeGet(request, env, url) {
  const account = await authenticate(request, env.DB, "sapling");
  const gate = challengeGate(account); if (gate) return gate;
  const week = challengeWeek(url.searchParams.get("week"));
  if (!week) return err("週次格式唔正確。");
  const rows = await env.DB.prepare(
    "SELECT name, score, duration, updated_at FROM challenge_results " +
    "WHERE week = ? AND name_key != ? ORDER BY score DESC, duration ASC LIMIT 50")
    .bind(week, ADMIN_NAME_KEY).all();
  return json({ ok: true, week, results: (rows.results || []).map(r => ({
    name: r.name, score: r.score, duration: r.duration, updatedAt: r.updated_at })) });
}
async function handleChallengeResult(request, env) {
  const account = await authenticate(request, env.DB, "sapling");
  const gate = challengeGate(account); if (gate) return gate;
  const body = await readJsonBody(request); if (!body) return err("請求格式唔正確。");
  const week = challengeWeek(body.week);
  if (!week) return err("週次格式唔正確。");
  const score = Math.max(0, Math.min(100, Math.round(Number(body.score) || 0)));
  /* 練習模式：較低年班卷唔入週榜（客戶端已唔交，後端再擋一次）。
     舊週榜數據：週榜 12 月 27 日先開放俾普通用戶，之前只有衰魚
     先行測試而且唔入榜，所以冇舊嘅低年級週榜成績要追溯剔走。 */
  const paperGrade = Math.round(Number(body.paperGrade) || 0);
  const userGradeRaw = Math.round(Number(body.userGrade) || 0);
  const userGrade = userGradeRaw === 7 ? 8 : userGradeRaw;
  if (paperGrade > 0 && userGrade > 0 && paperGrade < userGrade)
    return json({ ok: true, counted: false, practice: true });
  const duration = Math.max(0, Math.min(7200, Math.round(Number(body.duration) || 0)));
  if (account.name_key !== ADMIN_NAME_KEY) {
    await env.DB.prepare(
      "INSERT INTO challenge_results (week, name_key, name, score, duration, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(week, name_key) DO UPDATE SET " +
      "name = excluded.name, score = excluded.score, duration = excluded.duration, " +
      "updated_at = excluded.updated_at WHERE excluded.score > challenge_results.score " +
      "OR (excluded.score = challenge_results.score AND excluded.duration < challenge_results.duration)")
      .bind(week, account.name_key, account.name, score, duration, Date.now()).run();
  }
  return json({ ok: true, counted: account.name_key !== ADMIN_NAME_KEY });
}


/* ---------- 即時通訊（大堂＋私訊，兩邊 App 共用同一批訊息） ---------- */
// 大堂內容只保留兩天（48 小時）：到期訊息由後端實際刪除，唔只係隱藏；
// 私訊不受影響。被舉報嘅大堂句子副本亦跟原訊息一齊到期刪除，避免內容變相長留。
const CHAT_LOBBY_RETENTION_MS = 2 * 24 * 60 * 60 * 1000;
let chatLobbyLastPrunedAt = 0;
function chatLobbyCutoff(now = Date.now()) {
  return now - CHAT_LOBBY_RETENTION_MS;
}
async function pruneExpiredLobbyMessages(db, now = Date.now()) {
  // 通訊會頻密輪詢；每個 isolate 最多每分鐘真正清理一次，查詢另有時間過濾兜底。
  if (now - chatLobbyLastPrunedAt < 60000) return;
  chatLobbyLastPrunedAt = now;
  const cutoff = chatLobbyCutoff(now);
  await db.prepare(
    "DELETE FROM chat_reports WHERE room = 'lobby' AND message_id IN " +
    "(SELECT id FROM chat_messages WHERE room = 'lobby' AND created_at < ?) " +
    "AND COALESCE(appeal_status, 'none') != 'pending' " +
    "AND (muted_until IS NULL OR muted_until < ?)")
    .bind(cutoff, now).run();
  await db.prepare(
    "DELETE FROM chat_messages WHERE room = 'lobby' AND created_at < ?")
    .bind(cutoff).run();
}

/* ---------- 通訊內容過濾：禁粗口、禁色情內容（大堂＋私訊，管理員都一樣） ---------- */
function chatNormalizeForFilter(text) {
  let s = String(text == null ? "" : text);
  if (s.normalize) s = s.normalize("NFKC");
  s = s.toLowerCase()
    .replace(/[​-‍﻿]/g, "")
    .replace(/[0０]/g, "o").replace(/[1１]/g, "i").replace(/[3３]/g, "e")
    .replace(/[4４@]/g, "a").replace(/[5５$]/g, "s").replace(/[7７]/g, "t")
    .replace(/[!！|]/g, "i");
  return s;
}
function chatCompactForFilter(text) {
  // 去走空格同標點，捉「f u c k」「屌 你 老 母」呢類拆字寫法；保留中英數字同少量符號。
  return chatNormalizeForFilter(text).replace(/[^a-z0-9\u3400-\u9fff🖕🍆🍑💦]/g, "");
}
const CHAT_SEXUAL_TERMS = [
  // 明確色情／性行為／招攬，唔封性教育、性別、性格等正常詞彙
  "色情", "淫蕩", "淫荡", "淫亂", "淫乱", "淫穢", "淫秽", "做愛", "做爱", "性交",
  "口交", "肛交", "自慰", "打飛機", "打飞机", "陰莖", "阴茎", "陰道", "阴道",
  "陰蒂", "阴蒂", "龜頭", "龟头", "射精", "勃起", "裸體", "裸体", "全裸", "露點", "露点",
  "春宮", "春宫", "黃片", "黄片", "a片", "av女優", "av女优", "援交", "約炮", "约炮",
  "一夜情", "嫖娼", "賣淫", "卖淫", "嫖客", "性愛", "性爱", "床戲", "床戏",
  "發裸照", "发裸照", "傳裸照", "传裸照", "裸照", "裸聊", "性聊天", "色情網站", "色情网站",
  "porn", "pornography", "porno", "pornhub", "xvideos", "xnxx", "xhamster", "onlyfans",
  "blowjob", "handjob", "masturbate", "masturbation", "orgasm", "ejaculate",
  "sendnudes", "sendnude", "nudephoto", "nakedphoto", "sexchat", "havesex", "sexvideo", "sexmovie",
  "horny", "erotic", "fetish", "bdsm", "prostitute", "clitoris", "erection",
];
const CHAT_PROFANITY_TERMS = [
  // 廣東話粗口／辱罵
  "屌你老母", "屌你老味", "屌你", "仆街", "冚家鏟", "冚家铲", "冚家拎", "冚家",
  "撚樣", "撚样", "柒頭", "柒头", "傻閪", "傻閪", "臭閪", "賤閪", "贱閪",
  "死撚樣", "死撚样", "𨳒", "𨳍", "閪", "dllm", "diuleilomo", "diunei",
  "pokgai", "hamgachan", "lanyeung", "chattau",
  // 普通話／中文粗口辱罵
  "操你媽", "操你妈", "草你媽", "草你妈", "他媽的", "他妈的", "你媽的", "你妈的",
  "媽的", "妈的", "傻逼", "傻b", "賤人", "贱人", "賤貨", "贱货", "婊子", "混蛋",
  "王八蛋", "狗東西", "狗东西", "滾蛋", "滚蛋", "雞巴", "鸡巴", "屌絲", "屌丝",
  "屁眼", "混賬", "混账", "去死啦", "去死吧",
  // 英文粗口（用 compact 形式捉拆字／符號變體）
  "fuck", "fck", "fuk", "phuck", "fucking", "fucker", "motherfucker", "shit", "bullshit", "bitch",
  "bastard", "asshole", "dickhead", "cunt", "whore", "slut",
];
function chatContentViolation(text) {
  const raw = String(text == null ? "" : text);
  const normalized = chatNormalizeForFilter(raw);
  const compact = chatCompactForFilter(raw);
  // 色情優先提示；英文 sex/nude/penis 等用完整詞邊界，避免封正常學習詞彙。
  if (CHAT_SEXUAL_TERMS.some((term) => compact.includes(term)) ||
      /\b(nude|nudes|naked|cum|cumming|xxx)\b/i.test(normalized) ||
      /(🍆|🍑).{0,4}💦|💦.{0,4}(🍆|🍑)/u.test(raw)) {
    return "sexual";
  }
  if (raw.includes("🖕") ||
      CHAT_PROFANITY_TERMS.some((term) => compact.includes(term)) ||
      /(^|[^a-z])diu([^a-z]|$)/i.test(normalized)) {
    return "profanity";
  }
  return null;
}
/* 舉報自動判斷：粗口／色情沿用上面過濾；另外言語人身攻擊都算違規。
   正常訊息（例如「？」「呢題好難」「我好蠢」講自己）唔刪、唔禁言。 */
const CHAT_PERSONAL_ATTACK_TERMS = [
  "廢物", "废物", "白痴", "低能兒", "低能儿", "智障", "弱智", "人渣", "畜生",
  "醜八怪", "丑八怪", "肥豬", "肥猪", "死肥仔", "死肥妹", "死肥佬",
  "冇人鍾意你", "没人喜欢你", "無人鍾意你", "冇人鍾意", "没人喜欢",
  "去死", "打死你", "殺咗你", "杀了你", "弄死你", "小心我打你", "我打死你",
  "你係垃圾", "你是垃圾", "你真係垃圾", "你真是垃圾",
];
function chatReportViolation(text) {
  const base = chatContentViolation(text);
  if (base) return base;
  const raw = String(text == null ? "" : text);
  const normalized = chatNormalizeForFilter(raw);
  const compact = chatCompactForFilter(raw);
  if (CHAT_PERSONAL_ATTACK_TERMS.some((term) => compact.includes(term))) {
    return "personal-attack";
  }
  // 針對人嘅辱罵：你／佢／他／她／你們 + 貶低詞（講自己「我好蠢」唔計）
  if (/(你|佢|他|她|你們|你们|你地|你哋).{0,6}(蠢|傻瓜|笨蛋|低能|白痴|弱智|智障|廢物|废物|冇用|没用|垃圾|醜|丑|肥豬|肥猪|討厭|讨厌|人渣)/.test(compact) ||
      /^(蠢|傻瓜|笨蛋|低能|白痴|弱智|智障|廢物|废物|人渣|畜生|醜八怪|丑八怪)$/.test(compact)) {
    return "personal-attack";
  }
  // SB = 傻逼縮寫；英文針對人嘅辱罵／叫人去死
  if (/(^|[^a-z])sb([^a-z]|$)/i.test(normalized) ||
      /\b(kill yourself|go die|nobody likes you|no one likes you)\b/i.test(normalized) ||
      /\b(you|youre|you're|he|she|they|him|her)\b[^.!?]{0,24}\b(idiot|moron|loser|stupid|dumb|ugly|fatty|retard|retarded|useless|worthless)\b/i.test(normalized) ||
      /^\s*(idiot|moron|loser|stupid|dumb|ugly|fatty|retard|retarded|useless|worthless)[!.。\s]*$/i.test(normalized)) {
    return "personal-attack";
  }
  return null;
}
function chatViolationLabel(violation) {
  return violation === "sexual" ? "色情內容"
    : violation === "profanity" ? "粗口"
    : violation === "personal-attack" ? "言語人身攻擊" : "";
}
function chatFilteredBody(body) {
  // 舊訊息如果含有而家禁止嘅內容，讀取時遮住，唔會再展示俾小朋友睇。
  return chatContentViolation(body)
    ? "🚫 此訊息包含不適當內容，已被過濾。"
    : body;
}
function chatRoomFor(meKey, toKey) {
  if (!toKey || toKey === "lobby") return "lobby";
  return "dm:" + [meKey, toKey].sort().join("|");
}
function chatRoomAllowed(room, meKey) {
  if (room === "lobby") return true;
  if (!room.startsWith("dm:")) return false;
  return room.slice(3).split("|").includes(meKey);
}
const chatPresenceTouchedAt = new Map();
async function chatTouchPresence(db, account, app) {
  const now = Date.now();
  const key = account.name_key + "|" + app;
  if (now - (chatPresenceTouchedAt.get(key) || 0) < 20000) return;
  chatPresenceTouchedAt.set(key, now);
  if (chatPresenceTouchedAt.size > 1000) {
    for (const [k, at] of chatPresenceTouchedAt) {
      if (now - at > 120000) chatPresenceTouchedAt.delete(k);
    }
  }
  await db.prepare(
    "INSERT INTO chat_presence (name_key, name, app, last_seen) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(name_key) DO UPDATE SET name = excluded.name, app = excluded.app, last_seen = excluded.last_seen")
    .bind(account.name_key, account.name, app, now).run();
}
async function chatAuth(request, env, body, url) {
  const app = appOf(body, url);
  if (!app) return { error: err("唔支援呢個 App。", 400) };
  const account = await authenticate(request, env.DB, app, { light: true });
  if (!account) return { error: err("請先登入雲端帳戶先用即時通訊。", 401) };
  await chatTouchPresence(env.DB, account, app);
  await pruneExpiredLobbyMessages(env.DB);
  return { app, account };
}
function chatPair(meKey, otherKey) {
  return [meKey, otherKey].sort();
}
async function chatAccountByKey(db, key) {
  return db.prepare(
    "SELECT name_key, name FROM accounts WHERE name_key = ? " +
    "UNION SELECT name_key, name FROM accounts_magic WHERE name_key = ?")
    .bind(key, key).first();
}
async function chatFriendship(db, meKey, otherKey) {
  const [a, b] = chatPair(meKey, otherKey);
  return db.prepare(
    "SELECT user_a, user_b, requester, status, created_at, updated_at " +
    "FROM chat_friendships WHERE user_a = ? AND user_b = ?").bind(a, b).first();
}
async function chatAreFriends(db, meKey, otherKey) {
  if (!otherKey || otherKey === meKey) return false;
  const row = await chatFriendship(db, meKey, otherKey);
  return !!(row && row.status === "accepted");
}
async function handleChatState(request, env, url) {
  const a = await chatAuth(request, env, null, url);
  if (a.error) return a.error;
  const db = env.DB, me = a.account;
  const now = Date.now();
  await autoProcessPendingReports(db, now);
  // 朋友、在線、待處理反駁、自己禁言／被舉報記錄互不依賴，並行查，唔逐樣等。
  const [relRes, presRes, reportCountRes, muteRes, myReportsRes] = await Promise.all([
    db.prepare(
      "SELECT user_a, user_b, requester, status, updated_at FROM chat_friendships " +
      "WHERE user_a = ? OR user_b = ?").bind(me.name_key, me.name_key).all(),
    db.prepare(
      "SELECT name_key, app, last_seen FROM chat_presence WHERE last_seen >= ? " +
      "OR EXISTS (SELECT 1 FROM chat_friendships f WHERE " +
      "(f.user_a = ? AND f.user_b = chat_presence.name_key) OR " +
      "(f.user_b = ? AND f.user_a = chat_presence.name_key))")
      .bind(now - 45000, me.name_key, me.name_key).all(),
    me.name_key === ADMIN_NAME_KEY
      ? db.prepare("SELECT COUNT(*) AS n FROM chat_reports WHERE appeal_status = 'pending'").first()
      : Promise.resolve(null),
    db.prepare("SELECT muted_until, level FROM chat_mutes WHERE name_key = ?")
      .bind(me.name_key).first(),
    db.prepare(
      "SELECT id, room, body, reason, status, created_at, reviewed_at, mute_level, muted_until, " +
      "auto_action, appeal_text, appeal_status, appeal_at, appeal_reviewed_at " +
      "FROM chat_reports WHERE reported_key = ? ORDER BY created_at DESC LIMIT 20")
      .bind(me.name_key).all(),
  ]);
  const rels = relRes.results || [];
  const otherKeys = [...new Set(rels.map((r) => r.user_a === me.name_key ? r.user_b : r.user_a))];
  const names = {};
  const pres = {};
  for (const r of presRes.results || []) pres[r.name_key] = r;
  const decorate = (r) => {
    const key = r.user_a === me.name_key ? r.user_b : r.user_a;
    const pr = pres[key];
    return { key, name: names[key] || key, app: pr ? pr.app : null,
             online: !!(pr && now - pr.last_seen < 45000),
             lastSeen: pr ? pr.last_seen : 0, updatedAt: r.updated_at };
  };
  const byPresence = (x, y) =>
    (y.online - x.online) || (y.lastSeen - x.lastSeen) || x.name.localeCompare(y.name);
  const friendKeys = new Set(rels.filter((r) => r.status === "accepted")
    .map((r) => r.user_a === me.name_key ? r.user_b : r.user_a));
  // 在線名單：所有最近 45 秒有開 App（通訊心跳）嘅玩家，唔限朋友，方便睇邊個上線同加好友。
  const onlineRows = (presRes.results || []).filter((r) => now - r.last_seen < 45000);
  const nameKeys = [...new Set([...otherKeys, ...onlineRows.map((r) => r.name_key)])];
  if (nameKeys.length) {
    const marks = nameKeys.map(() => "?").join(",");
    const usersRes = await db.prepare(
      "SELECT name_key, name FROM accounts WHERE name_key IN (" + marks + ") " +
      "UNION SELECT name_key, name FROM accounts_magic WHERE name_key IN (" + marks + ")")
      .bind(...nameKeys, ...nameKeys).all();
    for (const u of usersRes.results || []) names[u.name_key] = u.name;
  }
  const users = rels.filter((r) => r.status === "accepted").map(decorate).sort(byPresence);
  const incoming = rels.filter((r) => r.status === "pending" && r.requester !== me.name_key)
    .map(decorate).sort((x, y) => y.updatedAt - x.updatedAt);
  const outgoing = rels.filter((r) => r.status === "pending" && r.requester === me.name_key)
    .map(decorate).sort((x, y) => y.updatedAt - x.updatedAt);
  const relStatus = {};
  for (const r of rels) relStatus[r.user_a === me.name_key ? r.user_b : r.user_a] =
    r.status === "accepted" ? "friend" : (r.requester === me.name_key ? "outgoing" : "incoming");
  const online = onlineRows.map((r) => ({
    key: r.name_key, name: names[r.name_key] || r.name_key, app: r.app,
    lastSeen: r.last_seen, isMe: r.name_key === me.name_key,
    relation: r.name_key === me.name_key ? "me" : (relStatus[r.name_key] || "none"),
  })).sort((x, y) => (y.isMe - x.isMe) || x.name.localeCompare(y.name));
  const unreadRooms = ["lobby", ...[...friendKeys].map((k) => chatRoomFor(me.name_key, k))];
  const roomMarks = unreadRooms.map(() => "?").join(",");
  const unreadRes = await db.prepare(
    "SELECT m.room AS room, COUNT(*) AS n FROM chat_messages m " +
    "LEFT JOIN chat_reads r ON r.name_key = ? AND r.room = m.room " +
    "WHERE m.sender_key != ? AND m.id > COALESCE(r.last_id, 0) " +
    "AND m.room IN (" + roomMarks + ") " +
    "AND (m.room != 'lobby' OR m.created_at >= ?) GROUP BY m.room")
    .bind(me.name_key, me.name_key, ...unreadRooms, chatLobbyCutoff(now)).all();
  const unread = {};
  let total = 0;
  for (const r of unreadRes.results || []) {
    if (!chatRoomAllowed(r.room, me.name_key)) continue;
    if (r.room.startsWith("dm:")) {
      const other = r.room.slice(3).split("|").find((k) => k !== me.name_key);
      if (!friendKeys.has(other)) continue;
    }
    unread[r.room] = r.n; total += r.n;
  }
  const pendingReports = reportCountRes ? Number(reportCountRes.n || 0) : 0;
  const mutedUntil = muteRes && muteRes.muted_until > now ? muteRes.muted_until : 0;
  const myReports = (myReportsRes.results || []).map((r) => {
    const appealStatus = r.appeal_status || "none";
    const canAppeal = r.status === "resolved" && Number(r.mute_level || 0) > 0 &&
      appealStatus === "none" &&
      (Number(r.muted_until || 0) > now || now - Number(r.created_at || 0) < 14 * 24 * 60 * 60 * 1000);
    return { id: r.id, roomType: r.room === "lobby" ? "lobby" : "dm",
      body: r.body, status: r.status, createdAt: r.created_at,
      muteLevel: Number(r.mute_level || 0), mutedUntil: r.muted_until || 0,
      autoAction: r.auto_action || "", appealText: r.appeal_text || "",
      appealStatus, appealAt: r.appeal_at || 0,
      appealReviewedAt: r.appeal_reviewed_at || 0, canAppeal };
  });
  const appealable = myReports.filter((r) => r.canAppeal && r.mutedUntil > now).length;
  return json({ ok: true, me: { key: me.name_key, name: me.name,
                isAdmin: me.name_key === ADMIN_NAME_KEY }, users,
                friends: users, incoming, outgoing,
                pendingRequests: incoming.length, pendingReports,
                pendingAppeals: pendingReports, myReports, appealable,
                online, onlineCount: online.length,
                mutedUntil, muteLevel: mutedUntil ? Number(muteRes.level || 1) : 0,
                unread, totalUnread: total });
}
async function handleChatFriendRequest(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const a = await chatAuth(request, env, body, null);
  if (a.error) return a.error;
  const db = env.DB, me = a.account;
  const toKey = nameKey(body.to || body.name || "");
  if (!toKey) return err("請輸入朋友嘅角色名。", 400);
  if (toKey === me.name_key) return err("唔可以加自己做朋友。", 400);
  const target = await chatAccountByKey(db, toKey);
  if (!target) return err("搵唔到呢位朋友，請核對角色名係咪打啱。", 404);
  const now = Date.now();
  const existing = await chatFriendship(db, me.name_key, toKey);
  if (existing && existing.status === "accepted")
    return json({ ok: true, status: "accepted", alreadyFriends: true,
                  friend: { key: target.name_key, name: target.name } });
  if (existing && existing.status === "pending") {
    if (existing.requester === me.name_key)
      return json({ ok: true, status: "pending", alreadyRequested: true,
                    friend: { key: target.name_key, name: target.name } });
    // 對方已經申請咗：我再申請即係接受，唔使兩邊重覆等。
    const [ua, ub] = chatPair(me.name_key, toKey);
    await db.prepare(
      "UPDATE chat_friendships SET status = 'accepted', updated_at = ? " +
      "WHERE user_a = ? AND user_b = ?").bind(now, ua, ub).run();
    return json({ ok: true, status: "accepted", acceptedIncoming: true,
                  friend: { key: target.name_key, name: target.name } });
  }
  const [ua, ub] = chatPair(me.name_key, toKey);
  await db.prepare(
    "INSERT INTO chat_friendships (user_a, user_b, requester, status, created_at, updated_at) " +
    "VALUES (?, ?, ?, 'pending', ?, ?)").bind(ua, ub, me.name_key, now, now).run();
  return json({ ok: true, status: "pending",
                friend: { key: target.name_key, name: target.name } });
}
async function handleChatFriendRespond(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const a = await chatAuth(request, env, body, null);
  if (a.error) return a.error;
  const db = env.DB, me = a.account;
  const toKey = nameKey(body.to || body.name || "");
  const action = String(body.action || "");
  if (!toKey || toKey === me.name_key) return err("朋友資料唔正確。", 400);
  if (!["accept", "reject", "cancel", "remove"].includes(action))
    return err("操作唔正確。", 400);
  const existing = await chatFriendship(db, me.name_key, toKey);
  if (!existing) return err("搵唔到呢段朋友關係。", 404);
  const [ua, ub] = chatPair(me.name_key, toKey);
  if (action === "accept") {
    if (existing.status === "accepted") return json({ ok: true, status: "accepted" });
    if (existing.requester === me.name_key)
      return err("要等對方接受你嘅申請，唔可以自己接受自己。", 403);
    await db.prepare(
      "UPDATE chat_friendships SET status = 'accepted', updated_at = ? " +
      "WHERE user_a = ? AND user_b = ?").bind(Date.now(), ua, ub).run();
    return json({ ok: true, status: "accepted" });
  }
  if (action === "reject" && existing.status === "pending" && existing.requester === me.name_key)
    return err("呢個係你送出嘅申請，請用取消申請。", 403);
  if (action === "cancel" && !(existing.status === "pending" && existing.requester === me.name_key))
    return err("只有送出申請嘅人先可以取消申請。", 403);
  await db.prepare("DELETE FROM chat_friendships WHERE user_a = ? AND user_b = ?")
    .bind(ua, ub).run();
  return json({ ok: true, status: action === "remove" ? "removed" : "rejected" });
}
async function handleChatMessages(request, env, url) {
  const a = await chatAuth(request, env, null, url);
  if (a.error) return a.error;
  const db = env.DB, me = a.account;
  const room = String(url.searchParams.get("room") || "lobby");
  if (!chatRoomAllowed(room, me.name_key)) return err("唔可以睇呢個對話。", 403);
  if (room.startsWith("dm:")) {
    const other = room.slice(3).split("|").find((k) => k !== me.name_key);
    if (!(await chatAreFriends(db, me.name_key, other)))
      return err("要先加好友、對方接受咗，先可以私訊。", 403);
  }
  const after = Math.max(0, parseInt(url.searchParams.get("after") || "0", 10) || 0);
  // 大堂只回最近兩天；私訊唔加時間限制。
  const cutoff = room === "lobby" ? chatLobbyCutoff() : 0;
  const res = after > 0
    ? await db.prepare(
        "SELECT id, sender_key, sender_name, app, body, created_at FROM chat_messages " +
        "WHERE room = ? AND id > ? AND created_at >= ? ORDER BY id ASC LIMIT 100")
        .bind(room, after, cutoff).all()
    : await db.prepare(
        "SELECT * FROM (SELECT id, sender_key, sender_name, app, body, created_at FROM chat_messages " +
        "WHERE room = ? AND created_at >= ? ORDER BY id DESC LIMIT 60) ORDER BY id ASC")
        .bind(room, cutoff).all();
  const messages = (res.results || []).map((m) => ({
    id: m.id, fromKey: m.sender_key, fromName: m.sender_name, app: m.app,
    body: chatFilteredBody(m.body), at: m.created_at, mine: m.sender_key === me.name_key,
  }));
  const peek = url.searchParams.get("peek") === "1";
  if (messages.length && !peek) {
    const lastId = messages[messages.length - 1].id;
    await db.prepare(
      "INSERT INTO chat_reads (name_key, room, last_id, updated_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(name_key, room) DO UPDATE SET last_id = MAX(last_id, excluded.last_id), updated_at = excluded.updated_at")
      .bind(me.name_key, room, lastId, Date.now()).run();
  }
  return json({ ok: true, room, messages });
}
async function handleChatSend(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const a = await chatAuth(request, env, body, null);
  if (a.error) return a.error;
  const db = env.DB, me = a.account;
  const text = String(body.body == null ? "" : body.body)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, 500);
  if (!text) return err("訊息唔可以空白。", 400);
  const violation = chatContentViolation(text);
  if (violation === "sexual")
    return err("🚫 訊息包含色情內容，唔可以傳送。", 400, { violation });
  if (violation === "profanity")
    return err("🚫 訊息包含粗口，唔可以傳送。請用禮貌用語再試。", 400, { violation });
  const toKey = body.to ? nameKey(body.to) : "lobby";
  if (toKey !== "lobby" && toKey === me.name_key) return err("唔可以傳訊息俾自己。", 400);
  const room = chatRoomFor(me.name_key, toKey);
  const now = Date.now();
  const [mute, target, areFriends, last] = await Promise.all([
    db.prepare("SELECT muted_until, level FROM chat_mutes WHERE name_key = ?")
      .bind(me.name_key).first(),
    toKey === "lobby" ? Promise.resolve(true) : chatAccountByKey(db, toKey),
    toKey === "lobby" ? Promise.resolve(true) : chatAreFriends(db, me.name_key, toKey),
    db.prepare(
      "SELECT created_at FROM chat_messages WHERE sender_key = ? ORDER BY id DESC LIMIT 1")
      .bind(me.name_key).first(),
  ]);
  if (mute && mute.muted_until > now) {
    return err("🔇 你而家被禁言，暫時唔可以傳訊息。禁言至 " +
      new Date(mute.muted_until).toLocaleString("zh-HK", { timeZone: "Asia/Hong_Kong" }) + "。",
      403, { mutedUntil: mute.muted_until, muteLevel: Number(mute.level || 1) });
  }
  if (toKey !== "lobby" && !target) return err("搵唔到呢位朋友。", 404);
  if (toKey !== "lobby" && !areFriends)
    return err("要先加好友、對方接受咗，先可以私訊。", 403);
  if (last && now - last.created_at < 250) return err("傳得太快，停一停再傳。", 429);
  const ins = await db.prepare(
    "INSERT INTO chat_messages (room, sender_key, sender_name, app, body, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(room, me.name_key, me.name, a.app, text, now).run();
  const id = ins && ins.meta ? ins.meta.last_row_id : null;
  if (id) {
    await db.prepare(
      "INSERT INTO chat_reads (name_key, room, last_id, updated_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(name_key, room) DO UPDATE SET last_id = MAX(last_id, excluded.last_id), updated_at = excluded.updated_at")
      .bind(me.name_key, room, id, now).run();
  }
  return json({ ok: true, room, message: { id, fromKey: me.name_key, fromName: me.name,
    app: a.app, body: text, at: now, mine: true } });
}
async function handleChatDelete(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const a = await chatAuth(request, env, body, null);
  if (a.error) return a.error;
  const id = parseInt(body.id, 10);
  if (!id) return err("訊息編號唔正確。", 400);
  const msg = await env.DB.prepare(
    "SELECT sender_key, room, created_at FROM chat_messages WHERE id = ?").bind(id).first();
  if (!msg || (msg.room === "lobby" && msg.created_at < chatLobbyCutoff()))
    return err("搵唔到呢句訊息。", 404);
  if (msg.sender_key !== a.account.name_key && a.account.name_key !== ADMIN_NAME_KEY)
    return err("只可以刪除自己嘅訊息。", 403);
  await env.DB.prepare("DELETE FROM chat_messages WHERE id = ?").bind(id).run();
  return json({ ok: true });
}


/* ---------- 舉報自動處理＋反駁（申訴） ----------
   所有舉報由 App 即刻自動判斷，唔使等衰魚確認：
   - 粗口、色情或言語人身攻擊：訊息即刻刪除，發送者即刻禁言（第一次 24 小時、第二次 3 日、第三次或以後 7 日）。
   - 正常訊息：唔刪訊息、唔禁言，舉報自動略過（防亂舉報蝦人）。
   - 防刷：同一舉報者 7 日內再次舉報同一人，只刪訊息、唔再加禁言；
     同一舉報者 24 小時內已觸發 10 次禁言，之後只刪訊息；
     同一句訊息只處理一次；管理員衰魚唔會被自動禁言（自動略過）。
   - 被罰玩家可以撳「反駁」寫理由俾衰魚；反駁期間禁言維持，
     衰魚接受反駁就解除該次禁言（唔計入累犯次數），駁回就維持懲罰。
   只被舉報嗰句會俾衰魚睇，唔公開其他私訊；被罰玩家睇唔到舉報者係邊個。 */
async function autoProcessReport(db, report, now = Date.now()) {
  if (!report || report.status !== "pending") {
    return { status: report ? report.status : "missing",
      muteLevel: report ? Number(report.mute_level || 0) : 0,
      mutedUntil: report ? Number(report.muted_until || 0) : 0,
      autoAction: report ? (report.auto_action || "") : "", deletedMessage: false };
  }
  const violation = chatReportViolation(report.body || "");
  if (!violation) {
    await db.prepare(
      "UPDATE chat_reports SET status = 'dismissed', reviewed_at = ?, mute_level = 0, " +
      "muted_until = NULL, auto_action = 'auto-normal-no-violation' WHERE id = ?")
      .bind(now, report.id).run();
    return { status: "dismissed", muteLevel: 0, mutedUntil: 0,
      autoAction: "auto-normal-no-violation", deletedMessage: false, violation: null };
  }
  if (report.reported_key === ADMIN_NAME_KEY) {
    await db.prepare(
      "UPDATE chat_reports SET status = 'dismissed', reviewed_at = ?, " +
      "auto_action = 'admin-exempt' WHERE id = ?").bind(now, report.id).run();
    return { status: "dismissed", muteLevel: 0, mutedUntil: 0,
      autoAction: "admin-exempt", deletedMessage: false };
  }
  const [samePair, reporterToday, prior] = await Promise.all([
    db.prepare(
      "SELECT COUNT(*) AS n FROM chat_reports WHERE reporter_key = ? AND reported_key = ? " +
      "AND status = 'resolved' AND mute_level > 0 AND id != ? AND created_at >= ?")
      .bind(report.reporter_key, report.reported_key, report.id,
        now - 7 * 24 * 60 * 60 * 1000).first(),
    db.prepare(
      "SELECT COUNT(*) AS n FROM chat_reports WHERE reporter_key = ? " +
      "AND status = 'resolved' AND mute_level > 0 AND id != ? AND created_at >= ?")
      .bind(report.reporter_key, report.id, now - 24 * 60 * 60 * 1000).first(),
    db.prepare(
      "SELECT COUNT(*) AS n FROM chat_reports WHERE reported_key = ? " +
      "AND status = 'resolved' AND mute_level > 0 AND id != ?")
      .bind(report.reported_key, report.id).first(),
  ]);
  await db.prepare("DELETE FROM chat_messages WHERE id = ?")
    .bind(report.message_id).run();
  let muteLevel = 0, mutedUntil = 0, autoAction = "auto-muted";
  if (Number(samePair && samePair.n || 0) > 0) {
    autoAction = "deleted-repeat-reporter";
  } else if (Number(reporterToday && reporterToday.n || 0) >= 10) {
    autoAction = "deleted-reporter-limit";
  } else {
    muteLevel = Number(prior && prior.n || 0) + 1;
    const muteMs = (muteLevel === 1 ? 1 : muteLevel === 2 ? 3 : 7) * 24 * 60 * 60 * 1000;
    const current = await db.prepare(
      "SELECT muted_until FROM chat_mutes WHERE name_key = ?")
      .bind(report.reported_key).first();
    mutedUntil = Math.max(now, current ? Number(current.muted_until || 0) : 0) + muteMs;
    await db.prepare(
      "INSERT INTO chat_mutes (name_key, muted_until, level, report_id, updated_at) " +
      "VALUES (?, ?, ?, ?, ?) ON CONFLICT(name_key) DO UPDATE SET " +
      "muted_until = excluded.muted_until, level = excluded.level, " +
      "report_id = excluded.report_id, updated_at = excluded.updated_at")
      .bind(report.reported_key, mutedUntil, muteLevel, report.id, now).run();
  }
  await db.prepare(
    "UPDATE chat_reports SET status = 'resolved', reviewed_at = ?, mute_level = ?, " +
    "muted_until = ?, auto_action = ? WHERE id = ?")
    .bind(now, muteLevel, mutedUntil || null, autoAction, report.id).run();
  return { status: "resolved", muteLevel, mutedUntil, autoAction, deletedMessage: true, violation };
}
let chatReportsLastAutoAt = 0;
async function overturnNormalAutoMutes(db, now) {
  // 舊規則「一舉報就禁言」罰錯嘅正常訊息，按新判斷自動推翻同解除禁言；
  // 衰魚已駁回反駁嘅唔郁（管理員決定優先）。
  const rows = await db.prepare(
    "SELECT id, reported_key, body, appeal_status FROM chat_reports " +
    "WHERE status = 'resolved' AND mute_level > 0 AND auto_action = 'auto-muted' " +
    "AND (appeal_status IS NULL OR appeal_status IN ('none', 'pending')) " +
    "ORDER BY created_at ASC LIMIT 50").all();
  const affected = new Set();
  for (const r of rows.results || []) {
    if (chatReportViolation(r.body || "")) continue;
    await db.prepare(
      "UPDATE chat_reports SET status = 'overturned', reviewed_at = ?, mute_level = 0, " +
      "muted_until = NULL, auto_action = 'auto-normal-overturned', " +
      "appeal_status = CASE WHEN appeal_status = 'pending' THEN 'accepted' ELSE appeal_status END, " +
      "appeal_reviewed_at = CASE WHEN appeal_status = 'pending' THEN ? ELSE appeal_reviewed_at END " +
      "WHERE id = ?").bind(now, now, r.id).run();
    affected.add(r.reported_key);
  }
  for (const key of affected) {
    const other = await db.prepare(
      "SELECT id, mute_level, muted_until FROM chat_reports WHERE reported_key = ? " +
      "AND status = 'resolved' AND mute_level > 0 AND muted_until > ? " +
      "ORDER BY muted_until DESC LIMIT 1").bind(key, now).first();
    if (other) {
      await db.prepare(
        "INSERT INTO chat_mutes (name_key, muted_until, level, report_id, updated_at) " +
        "VALUES (?, ?, ?, ?, ?) ON CONFLICT(name_key) DO UPDATE SET " +
        "muted_until = excluded.muted_until, level = excluded.level, " +
        "report_id = excluded.report_id, updated_at = excluded.updated_at")
        .bind(key, Number(other.muted_until || 0), Number(other.mute_level || 0), other.id, now).run();
    } else {
      await db.prepare("DELETE FROM chat_mutes WHERE name_key = ?").bind(key).run();
    }
  }
}
async function autoProcessPendingReports(db, now = Date.now(), force = false) {
  // 舊版留低嘅待處理舉報都自動判斷；通訊輪詢頻密，每個 isolate 最多每分鐘掃一次。
  if (!force && now - chatReportsLastAutoAt < 60000) return;
  chatReportsLastAutoAt = now;
  await overturnNormalAutoMutes(db, now);
  const rows = await db.prepare(
    "SELECT id, message_id, reporter_key, reported_key, body, status, mute_level, muted_until, auto_action " +
    "FROM chat_reports WHERE status = 'pending' ORDER BY created_at ASC LIMIT 50").all();
  for (const r of rows.results || []) await autoProcessReport(db, r, now);
}
function autoReportMessage(result, reportedName) {
  if (result.autoAction === "auto-normal-no-violation")
    return "🤖 已自動判斷：呢句係正常訊息，冇粗口、色情或言語人身攻擊，所以唔刪訊息、唔禁言。";
  if (result.autoAction === "admin-exempt")
    return "🤖 已自動處理：管理員訊息唔會被自動刪除或禁言，呢宗舉報已自動略過。";
  if (result.muteLevel > 0)
    return "🤖 已自動判斷為" + (chatViolationLabel(result.violation) || "違規內容") +
      "：訊息已刪除，「" + reportedName + "」即刻禁言至 " +
      new Date(result.mutedUntil).toLocaleString("zh-HK", { timeZone: "Asia/Hong_Kong" }) +
      "（第 " + result.muteLevel + " 次）。對方可以撳「反駁」向衰魚提出理由。";
  return "🤖 已自動判斷為" + (chatViolationLabel(result.violation) || "違規內容") +
    "：訊息已刪除。為防重複刷舉報，今次唔再加禁言。";
}
async function handleChatReport(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const a = await chatAuth(request, env, body, null);
  if (a.error) return a.error;
  const me = a.account;
  const id = parseInt(body.id, 10);
  if (!id) return err("訊息編號唔正確。", 400);
  const msg = await env.DB.prepare(
    "SELECT id, room, sender_key, sender_name, app, body, created_at " +
    "FROM chat_messages WHERE id = ?").bind(id).first();
  if (!msg || (msg.room === "lobby" && msg.created_at < chatLobbyCutoff()))
    return err("搵唔到呢句訊息，可能已經刪除咗。", 404);
  if (msg.sender_key === me.name_key) return err("唔可以舉報自己嘅訊息。", 400);
  if (!chatRoomAllowed(msg.room, me.name_key))
    return err("只可以舉報你睇到嘅訊息。", 403);
  const reason = String(body.reason == null ? "" : body.reason)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, 200);
  if (chatContentViolation(reason))
    return err("🚫 舉報原因唔可以包含粗口或色情內容，請簡單寫原因。", 400);
  const now = Date.now();
  const existing = await env.DB.prepare(
    "SELECT id, message_id, reporter_key, reported_key, reported_name, body, status, " +
    "mute_level, muted_until, auto_action FROM chat_reports WHERE message_id = ? " +
    "ORDER BY id ASC LIMIT 1").bind(id).first();
  if (existing) {
    const result = await autoProcessReport(env.DB, existing, now);
    return json({ ok: true, duplicate: true, id: existing.id, auto: true,
      status: result.status, muteLevel: result.muteLevel,
      mutedUntil: result.mutedUntil, autoAction: result.autoAction,
      violation: result.violation || null,
      message: result.autoAction === "auto-normal-no-violation"
        ? "呢句訊息已經舉報過，App 已自動判斷為正常訊息，唔刪訊息、唔禁言，唔會重複處理。"
        : "呢句訊息已經舉報過，App 已自動處理，唔會重複懲罰。" });
  }
  const ins = await env.DB.prepare(
    "INSERT INTO chat_reports (message_id, room, reporter_key, reporter_name, " +
    "reported_key, reported_name, body, reason, status, created_at, reviewed_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL)")
    .bind(id, msg.room, me.name_key, me.name, msg.sender_key, msg.sender_name,
      msg.body, reason, now).run();
  const reportId = ins && ins.meta ? ins.meta.last_row_id : null;
  const result = await autoProcessReport(env.DB, {
    id: reportId, message_id: id, reporter_key: me.name_key,
    reported_key: msg.sender_key, body: msg.body, status: "pending",
  }, now);
  return json({ ok: true, id: reportId, auto: true, status: result.status,
    muteLevel: result.muteLevel, mutedUntil: result.mutedUntil,
    autoAction: result.autoAction, deletedMessage: result.deletedMessage,
    violation: result.violation || null,
    message: autoReportMessage(result, msg.sender_name) });
}
async function handleChatAppeal(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const a = await chatAuth(request, env, body, null);
  if (a.error) return a.error;
  const me = a.account;
  const id = parseInt(body.id, 10);
  if (!id) return err("舉報編號唔正確。", 400);
  const reason = String(body.reason == null ? "" : body.reason)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, 300);
  if (reason.length < 2) return err("請寫低反駁理由，俾衰魚睇。", 400);
  if (chatContentViolation(reason))
    return err("🚫 反駁理由唔可以包含粗口或色情內容，請禮貌咁寫。", 400);
  const report = await env.DB.prepare(
    "SELECT id, reported_key, status, mute_level, muted_until, created_at, appeal_status " +
    "FROM chat_reports WHERE id = ?").bind(id).first();
  if (!report || report.reported_key !== me.name_key)
    return err("搵唔到呢宗屬於你嘅舉報。", 404);
  const now = Date.now();
  if (report.status !== "resolved" || Number(report.mute_level || 0) <= 0)
    return err("呢宗舉報冇禁言懲罰，唔使反駁。", 400);
  if ((report.appeal_status || "none") === "pending")
    return err("你已經提出反駁，等衰魚處理緊。", 400);
  if ((report.appeal_status || "none") !== "none")
    return err("呢宗舉報已經反駁過，衰魚已經處理咗。", 400);
  if (!(Number(report.muted_until || 0) > now ||
        now - Number(report.created_at || 0) < 14 * 24 * 60 * 60 * 1000))
    return err("反駁期限已過（舉報後 14 日內）。", 400);
  await env.DB.prepare(
    "UPDATE chat_reports SET appeal_text = ?, appeal_status = 'pending', appeal_at = ? " +
    "WHERE id = ?").bind(reason, now, id).run();
  return json({ ok: true, id, appealStatus: "pending",
    message: "🙋 已提出反駁，理由會俾衰魚睇。等衰魚處理期間，禁言會暫時維持；衰魚接受反駁就會解除禁言。" });
}
async function adminAccount(request, env, url) {
  const app = appOf(null, url) || "sapling";
  const account = await authenticate(request, env.DB, app, { light: true });
  if (!account || account.name_key !== ADMIN_NAME_KEY) return null;
  return account;
}
async function handleAdminReports(request, env, url) {
  if (!(await adminAccount(request, env, url)))
    return err("只有衰魚可以睇舉報。", 403);
  await pruneExpiredLobbyMessages(env.DB);
  await autoProcessPendingReports(env.DB, Date.now(), true);
  const rows = await env.DB.prepare(
    "SELECT id, message_id, room, reporter_key, reporter_name, reported_key, reported_name, body, reason, " +
    "status, created_at, reviewed_at, mute_level, muted_until, auto_action, " +
    "appeal_text, appeal_status, appeal_at, appeal_reviewed_at FROM chat_reports " +
    "ORDER BY CASE WHEN appeal_status = 'pending' THEN 0 WHEN status = 'pending' THEN 1 ELSE 2 END, " +
    "created_at DESC LIMIT 100").all();
  const reports = (rows.results || []).map((r) => ({
    id: r.id, messageId: r.message_id,
    roomType: r.room === "lobby" ? "lobby" : "dm",
    reporterName: r.reporter_name, reportedName: r.reported_name,
    body: r.body, reason: r.reason, status: r.status,
    createdAt: r.created_at, reviewedAt: r.reviewed_at,
    muteLevel: Number(r.mute_level || 0), mutedUntil: r.muted_until || 0,
    autoAction: r.auto_action || "",
    appealText: r.appeal_text || "", appealStatus: r.appeal_status || "none",
    appealAt: r.appeal_at || 0, appealReviewedAt: r.appeal_reviewed_at || 0,
  }));
  const pendingAppeals = reports.filter((r) => r.appealStatus === "pending").length;
  return json({ ok: true, reports, pending: pendingAppeals, pendingAppeals });
}
async function handleAdminReportReview(request, env) {
  const body = await readJsonBody(request);
  if (!body) return err("請求格式唔正確。", 400);
  const app = appOf(body, null) || "sapling";
  const account = await authenticate(request, env.DB, app, { light: true });
  if (!account || account.name_key !== ADMIN_NAME_KEY)
    return err("只有衰魚可以處理舉報。", 403);
  await pruneExpiredLobbyMessages(env.DB);
  await autoProcessPendingReports(env.DB, Date.now(), true);
  const id = parseInt(body.id, 10);
  const action = String(body.action || "");
  if (!id || !["resolve", "dismiss", "delete-message", "uphold",
                "appeal-accept", "appeal-reject"].includes(action))
    return err("舉報操作唔正確。", 400);
  const report = await env.DB.prepare(
    "SELECT id, message_id, reported_key, reported_name, status, mute_level, muted_until, appeal_status " +
    "FROM chat_reports WHERE id = ?").bind(id).first();
  if (!report) return err("搵唔到呢宗舉報。", 404);
  const now = Date.now();
  let muteLevel = Number(report.mute_level || 0);
  let mutedUntil = Number(report.muted_until || 0);
  let status = report.status;
  let appealStatus = report.appeal_status || "none";
  if (action === "appeal-accept" || action === "appeal-reject") {
    if (appealStatus !== "pending") return err("呢宗舉報冇待處理反駁。", 400);
    appealStatus = action === "appeal-accept" ? "accepted" : "rejected";
    if (action === "appeal-accept") {
      status = "overturned";
      await env.DB.prepare(
        "UPDATE chat_reports SET status = 'overturned', appeal_status = 'accepted', " +
        "appeal_reviewed_at = ?, mute_level = 0, muted_until = NULL, " +
        "auto_action = 'appeal-accepted' WHERE id = ?").bind(now, id).run();
      // 解除呢次禁言；如果仲有其他未推翻嘅禁言未到期，就保留最遲嗰個。
      const other = await env.DB.prepare(
        "SELECT id, mute_level, muted_until FROM chat_reports WHERE reported_key = ? " +
        "AND status = 'resolved' AND mute_level > 0 AND muted_until > ? " +
        "ORDER BY muted_until DESC LIMIT 1").bind(report.reported_key, now).first();
      if (other) {
        mutedUntil = Number(other.muted_until || 0);
        muteLevel = Number(other.mute_level || 0);
        await env.DB.prepare(
          "INSERT INTO chat_mutes (name_key, muted_until, level, report_id, updated_at) " +
          "VALUES (?, ?, ?, ?, ?) ON CONFLICT(name_key) DO UPDATE SET " +
          "muted_until = excluded.muted_until, level = excluded.level, " +
          "report_id = excluded.report_id, updated_at = excluded.updated_at")
          .bind(report.reported_key, mutedUntil, muteLevel, other.id, now).run();
      } else {
        mutedUntil = 0; muteLevel = 0;
        await env.DB.prepare("DELETE FROM chat_mutes WHERE name_key = ?")
          .bind(report.reported_key).run();
      }
    } else {
      await env.DB.prepare(
        "UPDATE chat_reports SET appeal_status = 'rejected', appeal_reviewed_at = ? " +
        "WHERE id = ?").bind(now, id).run();
    }
    return json({ ok: true, status, appealStatus, deletedMessage: false,
      reportedName: report.reported_name, muteLevel, mutedUntil });
  }
  // 舊操作保留俾歷史記錄；新舉報已自動處理，通常唔會再用到。
  if (action === "delete-message" || action === "uphold") {
    await env.DB.prepare("DELETE FROM chat_messages WHERE id = ?")
      .bind(report.message_id).run();
  }
  status = action === "dismiss" ? "dismissed" : "resolved";
  await env.DB.prepare(
    "UPDATE chat_reports SET status = ?, reviewed_at = ? WHERE id = ?")
    .bind(status, now, id).run();
  return json({ ok: true, status, appealStatus,
    deletedMessage: action === "delete-message" || action === "uphold",
    reportedName: report.reported_name, muteLevel, mutedUntil });
}

/* ---------- 衰魚睇其他玩家進度（只回摘要，唔回原始 snapshot／密碼資料） ---------- */
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
function countKeys(v) {
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === "object")
    return Object.values(v).filter((x) => x && x !== 0).length;
  return 0;
}
function saplingProgressSummary(row) {
  if (!row) return null;
  const out = { exists: true, version: row.version, createdAt: row.created_at,
    updatedAt: row.updated_at, savedAt: snapshotSavedAt(row.snapshot) || null,
    grade: null, exams: 0, avgScore: 0, bestScore: 0, passCount: 0,
    xp: 0, level: 1, subjects: {}, lastExamAt: 0, treeGrowth: null,
    forestTrees: null, readable: false };
  try {
    const snap = JSON.parse(row.snapshot);
    let stateB64 = String(snap.state || "").replace(/-/g, "+").replace(/_/g, "/");
    while (stateB64.length % 4) stateB64 += "=";
    const bytes = b64ToBytes(stateB64);
    let pos = 0;
    const bad = () => { throw new Error("bad"); };
    const getVarint = () => {
      let result = 0, shift = 1;
      for (let i = 0; i < 7; i++) {
        if (pos >= bytes.length) bad();
        const b = bytes[pos++];
        result += (b & 127) * shift;
        if (!(b & 128)) return result;
        shift *= 128;
      }
      bad();
    };
    const getStr = () => {
      const len = getVarint();
      if (len > 200 || pos + len > bytes.length) bad();
      let s = "";
      for (let i = 0; i < len; i++) s += String.fromCharCode(bytes[pos++]);
      try { return decodeURIComponent(escape(s)); } catch (e) { bad(); }
    };
    const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.round(x)));
    const formatVer = bytes.length ? bytes[pos++] : 0;
    if (![2, 3, 4].includes(formatVer)) bad();
    getVarint(); // savedAt
    const userCount = getVarint();
    if (userCount < 1 || userCount > 50) bad();
    const users = [];
    for (let i = 0; i < userCount; i++) {
      const name = getStr().slice(0, 12) || "考生";
      const ai = getVarint(); if (!ai) getStr();
      const ci = getVarint(); if (!ci) getStr();
      const gradeRaw = getVarint();
      getVarint(); // title index
      users.push({ name, grade: gradeRaw === 8 ? 8 : clamp(gradeRaw, 1, 6) });
    }
    const meIdx = users.findIndex((u) => nameKey(u.name) === row.name_key);
    const targetIdx = meIdx >= 0 ? meIdx : 0;
    out.grade = users[targetIdx] ? users[targetIdx].grade : null;
    getVarint(); // current user index
    const attemptCount = getVarint();
    if (attemptCount > 2000) bad();
    const subjects = ["zh", "en", "math", "gs"];
    const bonus = (score) => score === 100 ? 25 : score >= 90 ? 15 : score >= 60 ? 10 : 0;
    let scoreSum = 0, tsMs = 0;
    for (let i = 0; i < attemptCount; i++) {
      const userIdx = getVarint(); if (userIdx >= users.length) bad();
      const gs = getVarint();
      const correctRaw = getVarint();
      const total = clamp(getVarint(), 1, 30);
      const chTotal = clamp(getVarint(), 0, 30);
      const chCorrectRaw = getVarint();
      getVarint(); getVarint(); // level, duration
      tsMs += getVarint();
      const flags = getVarint();
      const correct = Math.min(total, correctRaw);
      const chCorrect = Math.min(chTotal, chCorrectRaw);
      const score = (flags & 1) ? clamp(getVarint(), 0, 100)
        : Math.round(correct / total * 100);
      let xp;
      if (formatVer === 2) xp = score + (score >= 60 ? 20 : 0) + chCorrect * 3;
      else if (formatVer === 3) xp = score + (score >= 60 ? 20 : 0) + chCorrect * 3;
      else xp = score + (score >= 60 ? 20 : 0) + chCorrect * 10;
      if (flags & 2) { getVarint(); xp = clamp(getVarint(), 0, 1000); }
      if (userIdx !== targetIdx) continue;
      const subject = gs === 32 ? "sci" : subjects[gs % 4];
      out.exams++; scoreSum += score; out.xp += xp;
      out.bestScore = Math.max(out.bestScore, score);
      if (score >= 60) out.passCount++;
      out.lastExamAt = Math.max(out.lastExamAt, clamp(tsMs, 0, 4102444800000));
      const st = out.subjects[subject] ||
        (out.subjects[subject] = { exams: 0, scoreSum: 0, avgScore: 0, bestScore: 0 });
      st.exams++; st.scoreSum += score;
      st.bestScore = Math.max(st.bestScore, score);
    }
    out.avgScore = out.exams ? Math.round(scoreSum / out.exams) : 0;
    for (const st of Object.values(out.subjects)) {
      st.avgScore = st.exams ? Math.round(st.scoreSum / st.exams) : 0;
      delete st.scoreSum;
    }
    let level = 1, rem = out.xp, needed = 200;
    while (rem >= needed) { rem -= needed; level++; needed = 200 + (level - 1) * 100; }
    out.level = level;
    // 跳過兌換記錄，讀樹苗成長（有就顯示，讀唔到唔影響考試摘要）
    try {
      const redCount = getVarint();
      if (redCount > 500) bad();
      for (let i = 0; i < redCount; i++) { getVarint(); getVarint(); }
      if (pos < bytes.length && getVarint() === 1) {
        for (let i = 0; i < users.length; i++) {
          const growth = clamp(getVarint(), 0, 100000);
          for (let k = 0; k < 14; k++) getVarint();
          if (i === targetIdx) out.treeGrowth = growth;
        }
      }
    } catch (e) { /* 尾段唔完整照出考試摘要 */ }
    out.readable = true;
  } catch (e) { out.readable = false; }
  return out;
}
function magicProgressSummary(row) {
  if (!row) return null;
  const out = { exists: true, version: row.version, createdAt: row.created_at,
    updatedAt: row.updated_at, savedAt: snapshotSavedAt(row.snapshot) || null,
    grade: null, xp: 0, coins: 0, stardust: 0, stars: 0, skyGrowth: 0,
    counts: {}, published: 0, publishedByType: {}, publishedScore: 0,
    badges: 0, titles: 0, stickers: 0, drawDone: 0, codeDone: 0, sciDone: 0,
    readable: false };
  try {
    const a = JSON.parse(row.snapshot).account || {};
    out.grade = num(a.g) || null;
    out.xp = num(a.xp); out.coins = num(a.coins);
    out.stardust = num(a.nut); out.stars = num(a.stars);
    out.skyGrowth = num(a.sky);
    out.counts = (a.counts && typeof a.counts === "object") ? {
      draw: num(a.counts.draw), code: num(a.counts.code), sci: num(a.counts.sci),
      activities: num(a.counts.activities), saves: num(a.counts.saves),
      pub: num(a.counts.pub),
    } : {};
    const published = Array.isArray(a.published) ? a.published : [];
    out.published = published.length;
    for (const w of published) {
      const type = String((w && (w.type || w.kind || w.category)) || "other").slice(0, 30);
      out.publishedByType[type] = (out.publishedByType[type] || 0) + 1;
      out.publishedScore += num(w && w.score);
    }
    out.badges = countKeys(a.badges);
    out.titles = countKeys(a.titles);
    out.stickers = countKeys(a.stickers);
    out.drawDone = countKeys(a.drawDone);
    out.codeDone = countKeys(a.codeStars);
    out.sciDone = countKeys(a.sciDone);
    out.readable = true;
  } catch (e) { out.readable = false; }
  return out;
}
async function handleAdminPlayerProgress(request, env, url) {
  if (!(await adminAccount(request, env, url)))
    return err("只有衰魚可以睇其他玩家進度。", 403);
  await pruneExpiredLobbyMessages(env.DB);
  const db = env.DB;
  const [sapRes, magRes, walletRes, presRes, artRes, friendRes, reportRes] =
    await Promise.all([
      db.prepare("SELECT name_key, name, snapshot, version, created_at, updated_at " +
        "FROM accounts ORDER BY updated_at DESC LIMIT 500").all(),
      db.prepare("SELECT name_key, name, snapshot, version, created_at, updated_at " +
        "FROM accounts_magic ORDER BY updated_at DESC LIMIT 500").all(),
      db.prepare("SELECT name_key, coins, updated_at FROM wallets").all(),
      db.prepare("SELECT name_key, app, last_seen FROM chat_presence").all(),
      db.prepare("SELECT owner, status, COUNT(*) AS n FROM artworks GROUP BY owner, status").all(),
      db.prepare("SELECT user_a, user_b FROM chat_friendships WHERE status = 'accepted'").all(),
      db.prepare("SELECT reported_key, COUNT(*) AS n FROM chat_reports " +
        "WHERE appeal_status = 'pending' GROUP BY reported_key").all(),
    ]);
  const players = new Map();
  const ensure = (key, name) => {
    if (!players.has(key)) players.set(key, { key, name, sapling: null, magic: null,
      walletCoins: null, online: false, lastSeen: 0, lastApp: null,
      artworks: { pending: 0, approved: 0, rejected: 0, other: 0 },
      friends: 0, pendingReportsAgainst: 0, lastSyncAt: 0 });
    const p = players.get(key);
    if (name) p.name = name;
    return p;
  };
  for (const r of sapRes.results || []) {
    const p = ensure(r.name_key, r.name);
    p.sapling = saplingProgressSummary(r);
    p.lastSyncAt = Math.max(p.lastSyncAt, r.updated_at || 0);
  }
  for (const r of magRes.results || []) {
    const p = ensure(r.name_key, r.name);
    p.magic = magicProgressSummary(r);
    p.lastSyncAt = Math.max(p.lastSyncAt, r.updated_at || 0);
  }
  for (const r of walletRes.results || []) ensure(r.name_key).walletCoins = r.coins;
  const now = Date.now();
  for (const r of presRes.results || []) {
    const p = ensure(r.name_key);
    p.lastSeen = r.last_seen || 0; p.lastApp = r.app;
    p.online = now - p.lastSeen < 45000;
  }
  for (const r of artRes.results || []) {
    const p = ensure(r.owner);
    if (["pending", "approved", "rejected"].includes(r.status))
      p.artworks[r.status] += Number(r.n || 0);
    else p.artworks.other += Number(r.n || 0);
  }
  for (const r of friendRes.results || []) {
    ensure(r.user_a).friends++; ensure(r.user_b).friends++;
  }
  for (const r of reportRes.results || [])
    ensure(r.reported_key).pendingReportsAgainst = Number(r.n || 0);
  const list = [...players.values()]
    .filter((p) => p.sapling || p.magic)
    .sort((a, b) => (b.online - a.online) || (b.lastSyncAt - a.lastSyncAt) ||
      String(a.name).localeCompare(String(b.name)));
  return json({ ok: true, players: list, total: list.length, now });
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/api";
  try {
    if (path === "/api/health") {
      if (request.method !== "GET") return err("方法唔正確。", 405);
      let db = false;
      if (env && env.DB) {
        try {
          await env.DB.prepare("SELECT 1 AS ok").first();
          db = true;
        } catch { db = false; }
      }
      return json({ ok: true, db });
    }
    if (!env || !env.DB) return err("雲端同步未設定好，請稍後再試。", 503);
    await ensureTables(env.DB);
    if (path === "/api/register" && request.method === "POST") return handleRegister(request, env);
    if (path === "/api/login" && request.method === "POST") return handleLogin(request, env);
    if (path === "/api/save" && request.method === "POST") return handleSave(request, env);
    if (path === "/api/import" && request.method === "POST") return handleImport(request, env);
    if (path === "/api/me" && request.method === "GET") return handleMe(request, env, url);
    if (path === "/api/community" && request.method === "GET") return handleCommunity(request, env, url);
    if (path === "/api/visit" && request.method === "POST") return handleVisit(request, env);
    if (path === "/api/pageview" && request.method === "POST") return handlePageView(request, env);
    if (path === "/api/sapling-state" && request.method === "GET") return handleSaplingState(request, env);
    if (path === "/api/limited-cat/claim" && request.method === "POST") return handleLimitedCatClaim(request, env);
    if (path === "/api/limited-cat" && request.method === "GET") return handleLimitedCatStatus(request, env);
    if (path === "/api/wallet" && request.method === "GET") return handleWalletGet(request, env);
    if (path === "/api/wallet/sync" && request.method === "POST") return handleWalletSync(request, env);
    if (path === "/api/wallet/exchange-stardust" && request.method === "POST") return handleExchangeStardust(request, env);
    if (path === "/api/wallet/spend-stardust" && request.method === "POST") return handleSpendStardust(request, env);
    if (path === "/api/wallet/admin-set" && request.method === "POST") return handleWalletAdminSet(request, env);
    if (path === "/api/invite/me" && request.method === "GET") return handleInviteMe(request, env, url);
    if (path === "/api/invite/claim" && request.method === "POST") return handleInviteMe(request, env, url);
    if (path === "/api/admin/stats" && request.method === "GET") return handleAdminStats(request, env);
    if (path === "/api/admin/new-players" && request.method === "GET") return handleAdminNewPlayers(request, env);
    if (path === "/api/admin/new-players/seen" && request.method === "POST") return handleAdminNewPlayersSeen(request, env);
    if (path === "/api/artworks" && request.method === "POST") return handleArtworkSubmit(request, env);
    if (path === "/api/artworks/mine" && request.method === "GET") return handleArtworksMine(request, env);
    if (path === "/api/admin/artworks" && request.method === "GET") return handleAdminArtworks(request, env);
    if (path === "/api/admin/artworks/review" && request.method === "POST") return handleAdminArtworkReview(request, env);
    if (path === "/api/group/create" && request.method === "POST") return handleGroupCreate(request, env);
    if (path === "/api/group/join" && request.method === "POST") return handleGroupJoin(request, env);
    if (path === "/api/group" && request.method === "GET") return handleGroupGet(request, env, url);
    if (path === "/api/group/action" && request.method === "POST") return handleGroupAction(request, env);
    if (path === "/api/challenge" && request.method === "GET") return handleChallengeGet(request, env, url);
    if (path === "/api/challenge/result" && request.method === "POST") return handleChallengeResult(request, env);
    if (path === "/api/chat/state" && request.method === "GET") return handleChatState(request, env, url);
    if (path === "/api/chat/messages" && request.method === "GET") return handleChatMessages(request, env, url);
    if (path === "/api/chat/send" && request.method === "POST") return handleChatSend(request, env);
    if (path === "/api/chat/delete" && request.method === "POST") return handleChatDelete(request, env);
    if (path === "/api/chat/friend/request" && request.method === "POST") return handleChatFriendRequest(request, env);
    if (path === "/api/chat/friend/respond" && request.method === "POST") return handleChatFriendRespond(request, env);
    if (path === "/api/chat/report" && request.method === "POST") return handleChatReport(request, env);
    if (path === "/api/chat/appeal" && request.method === "POST") return handleChatAppeal(request, env);
    if (path === "/api/admin/reports" && request.method === "GET") return handleAdminReports(request, env, url);
    if (path === "/api/admin/reports/review" && request.method === "POST") return handleAdminReportReview(request, env);
    if (path === "/api/admin/player-progress" && request.method === "GET") return handleAdminPlayerProgress(request, env, url);
    return err("搵唔到呢個雲端功能。", 404);
  } catch (e) {
    // 不把內部錯誤或任何憑證寫入回覆
    return err("雲端同步暫時出錯，請稍後再試。", 500);
  }
}
