import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CONTENT = path.join(ROOT, 'content');
const WEB = path.join(ROOT, 'web');
const DOCS = path.join(ROOT, 'docs');
const EXPORTS = path.join(ROOT, 'exports');
const TOPICS_FILE = path.join(CONTENT, 'topics.csv');
const TAXONOMY_FILE = path.join(CONTENT, 'tag-taxonomy.csv');
const CATEGORIES = ['光学与大气光学','视觉科学与感知','声学与波动','流体力学','表界面、毛细与润湿','高分子、软物质与材料','数学、统计物理与复杂系统','化学与生物物理'];
const STATUSES = new Set(['已发布','草稿','归档']);
const SCORE_FIELDS = [
  ['反直觉与认知冲突(20)',20],['日常入口与受众普适性(15)',15],['视觉效果和实验可呈现性(15)',15],
  ['机制深度与推导空间(15)',15],['跨现象织网能力(15)',15],['内容差异化潜力(10)',10],['制作可行性(10)',10],
];
const TOPIC_HEADERS = ['ID','发布状态','标题','主类','子类','机制标签','现象标签','搜索别名','现象摘要','原理摘要',...SCORE_FIELDS.map(([name]) => name),'总分','等级','来源','备注','创建日期','更新日期'];

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted && char === '"' && input[i + 1] === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === ',') { row.push(cell); cell = ''; }
    else if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
    } else cell += char;
  }
  if (quoted) throw new Error('CSV 存在未闭合的引号');
  if (cell || row.length) { row.push(cell); rows.push(row); }
  if (!rows.length) return [];
  const headers = rows.shift();
  return rows.map((values, rowIndex) => ({
    __row: rowIndex + 2,
    ...Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])),
  }));
}

const quote = (value) => `"${String(value ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""')}"`;
function writeCsv(file, headers, rows) {
  const lines = [headers.map(quote).join(','), ...rows.map((row) => headers.map((header) => quote(row[header])).join(','))];
  fs.writeFileSync(file, `\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}
const splitTags = (value) => [...new Set(String(value || '').split(/[；;]/).map((tag) => tag.trim()).filter(Boolean))];
const gradeFor = (total) => total >= 85 ? 'S' : total >= 75 ? 'A' : total >= 65 ? 'B' : 'C';
const normalize = (value) => String(value || '').normalize('NFKC').toLocaleLowerCase('zh-CN').trim();

function readTaxonomy() {
  const rows = parseCsv(fs.readFileSync(TAXONOMY_FILE, 'utf8'));
  const mechanisms = new Set(), phenomena = new Set(), aliases = {};
  const canonicalType = new Set();
  for (const row of rows) {
    if (!['机制','现象'].includes(row.类型) || !row.规范标签) throw new Error(`标签词表第 ${row.__row} 行类型或标签为空`);
    const identity = `${row.类型}/${row.规范标签}`;
    if (canonicalType.has(identity)) throw new Error(`标签词表重复：${identity}`);
    canonicalType.add(identity);
    (row.类型 === '机制' ? mechanisms : phenomena).add(row.规范标签);
    for (const alias of splitTags(row.同义词)) {
      if (aliases[alias] && aliases[alias] !== row.规范标签) throw new Error(`同义词“${alias}”同时指向多个标签`);
      aliases[alias] = row.规范标签;
    }
  }
  return { mechanisms, phenomena, aliases };
}

function validateAndNormalizeTopics(rows, taxonomy) {
  const errors = [], ids = new Set();
  for (const row of rows) {
    const prefix = `第 ${row.__row} 行${row.ID ? `（${row.ID}）` : ''}`;
    if (!/^T\d{4,}$/.test(row.ID)) errors.push(`${prefix}：ID 必须为 T 加至少四位数字`);
    if (ids.has(row.ID)) errors.push(`${prefix}：ID 重复`); else ids.add(row.ID);
    if (!STATUSES.has(row.发布状态)) errors.push(`${prefix}：发布状态只能是已发布、草稿或归档`);
    if (row.发布状态 !== '已发布') continue;
    if (!row.标题) errors.push(`${prefix}：标题为空`);
    if (!CATEGORIES.includes(row.主类)) errors.push(`${prefix}：主类不属于八大学科`);
    const mechanisms = splitTags(row.机制标签), phenomena = splitTags(row.现象标签);
    if (!mechanisms.length || mechanisms.length + phenomena.length < 2 || mechanisms.length + phenomena.length > 5) errors.push(`${prefix}：规范标签总数必须为 2–5，且至少一个机制标签`);
    for (const tag of mechanisms) if (!taxonomy.mechanisms.has(tag)) errors.push(`${prefix}：未知机制标签“${tag}”`);
    for (const tag of phenomena) if (!taxonomy.phenomena.has(tag)) errors.push(`${prefix}：未知现象标签“${tag}”`);
    if (!row.现象摘要 || [...row.现象摘要].length > 120) errors.push(`${prefix}：现象摘要必须为 1–120 字`);
    if (!row.原理摘要 || [...row.原理摘要].length > 120) errors.push(`${prefix}：原理摘要必须为 1–120 字`);
    let total = 0;
    for (const [field, max] of SCORE_FIELDS) {
      const score = Number(row[field]);
      if (!Number.isInteger(score) || score < 0 || score > max) errors.push(`${prefix}：${field} 必须是 0–${max} 的整数`);
      else total += score;
    }
    row.机制标签 = mechanisms.join('；'); row.现象标签 = phenomena.join('；'); row.搜索别名 = splitTags(row.搜索别名).join('；');
    row.总分 = String(total); row.等级 = gradeFor(total);
  }
  if (errors.length) throw new Error(`内容校验失败（${errors.length} 项）：\n- ${errors.join('\n- ')}`);
  return rows;
}

function addDraft(rows) {
  const maxId = Math.max(0, ...rows.map((row) => Number(row.ID?.slice(1))).filter(Number.isFinite));
  const id = `T${String(maxId + 1).padStart(4, '0')}`;
  const today = new Date().toISOString().slice(0,10);
  rows.push(Object.fromEntries(TOPIC_HEADERS.map((header) => [header, ''])));
  Object.assign(rows.at(-1), { ID:id, 发布状态:'草稿', 创建日期:today, 更新日期:today });
  writeCsv(TOPICS_FILE, TOPIC_HEADERS, rows);
  console.log(`已新增草稿 ${id}。请在 content/topics.csv 中补充内容，将“发布状态”改为“已发布”后运行发布脚本。`);
}

function makePayload(published, taxonomy) {
  const aliasEntries = Object.entries(taxonomy.aliases).map(([alias, canonical]) => [normalize(alias), normalize(canonical)]);
  const topics = published.map((row) => {
    const mechanismTags = splitTags(row.机制标签), phenomenonTags = splitTags(row.现象标签), topicAliases = splitTags(row.搜索别名);
    const rawSearch = normalize(`${row.标题} ${row.主类} ${row.子类} ${mechanismTags.join(' ')} ${phenomenonTags.join(' ')} ${topicAliases.join(' ')} ${row.现象摘要} ${row.原理摘要}`);
    const canonicalMatches = aliasEntries.filter(([alias]) => rawSearch.includes(alias)).map(([, canonical]) => canonical);
    return { id:row.ID, title:row.标题, category:row.主类, subcategory:row.子类, grade:row.等级, score:Number(row.总分), mechanismTags, phenomenonTags, aliases:topicAliases, phenomenon:row.现象摘要, principle:row.原理摘要, searchText:`${rawSearch} ${canonicalMatches.join(' ')}` };
  }).sort((a,b) => CATEGORIES.indexOf(a.category)-CATEGORIES.indexOf(b.category) || b.score-a.score || a.id.localeCompare(b.id));
  return {
    generatedAt: new Date().toISOString(), categories:CATEGORIES,
    taxonomy:{ mechanismTags:[...taxonomy.mechanisms].sort((a,b) => a.localeCompare(b,'zh-CN')), phenomenonTags:[...taxonomy.phenomena].sort((a,b) => a.localeCompare(b,'zh-CN')) },
    aliases:taxonomy.aliases, topics,
  };
}

function markdown(payload) {
  const out = ['# 科普选题目录','',`> 共 ${payload.topics.length} 个已发布选题，按八大学科分类；同类内按选题潜力排序。`,''];
  for (const category of CATEGORIES) {
    const topics = payload.topics.filter((topic) => topic.category === category);
    out.push(`## ${category}`,'',`共 ${topics.length} 个选题。`,'');
    for (const topic of topics) out.push(`### ${topic.id} · ${topic.title} · ${topic.grade}`,'',`- **机制标签：** ${topic.mechanismTags.join(' / ')}`,`- **现象标签：** ${topic.phenomenonTags.join(' / ')}`,`- **现象：** ${topic.phenomenon}`,`- **核心原理：** ${topic.principle}`,'');
  }
  return `${out.join('\n')}\n`;
}

const rawTopics = parseCsv(fs.readFileSync(TOPICS_FILE, 'utf8'));
if (process.argv.includes('--add-draft')) { addDraft(rawTopics); process.exit(0); }
const taxonomy = readTaxonomy();
const topics = validateAndNormalizeTopics(rawTopics, taxonomy);
writeCsv(TOPICS_FILE, TOPIC_HEADERS, topics);
const published = topics.filter((row) => row.发布状态 === '已发布');
const payload = makePayload(published, taxonomy);
fs.mkdirSync(DOCS, { recursive:true }); fs.mkdirSync(EXPORTS, { recursive:true });
for (const file of ['index.html','app.js','styles.css']) fs.copyFileSync(path.join(WEB,file), path.join(DOCS,file));
fs.writeFileSync(path.join(DOCS,'topics-data.js'), `window.TOPIC_LIBRARY = ${JSON.stringify(payload,null,2)};\n`, 'utf8');
fs.writeFileSync(path.join(DOCS,'.nojekyll'), '', 'utf8');
fs.writeFileSync(path.join(EXPORTS,'topics.md'), markdown(payload), 'utf8');
console.log(JSON.stringify({ published:published.length, drafts:topics.filter((row) => row.发布状态 === '草稿').length, archived:topics.filter((row) => row.发布状态 === '归档').length, tags:taxonomy.mechanisms.size+taxonomy.phenomena.size, output:DOCS }, null, 2));
