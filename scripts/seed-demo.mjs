// Seeds a local data directory with clearly-labelled SAMPLE meetings for UI
// development and README screenshots. Never ship or merge demo data into a
// user's real data directory.
//
// Usage: node scripts/seed-demo.mjs <dataDir>

import fs from 'node:fs';
import path from 'node:path';

const target = process.argv[2];
if (!target) {
  console.error('Usage: node scripts/seed-demo.mjs <dataDir>');
  process.exit(1);
}
const dataDir = path.resolve(target);
fs.mkdirSync(path.join(dataDir, 'recordings'), { recursive: true });

const now = new Date();
function atLocal(daysOffset, hour, minute = 0) {
  const d = new Date(now);
  d.setDate(now.getDate() + daysOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}
function iso(d) {
  return d.toISOString();
}
function seg(id, startSec, endSec, source, text) {
  return {
    id,
    startMs: startSec * 1000,
    endMs: endSec * 1000,
    source,
    speaker: source === 'local' ? '陈工' : '远端参会人',
    text
  };
}

const createdBase = iso(atLocal(-10, 9, 0));

const meeting1 = {
  id: 'mtg_sample_mooring',
  subject: 'FPSO 系泊系统方案评审会',
  startTime: iso(atLocal(0, 10, 0)),
  endTime: iso(atLocal(0, 10, 46)),
  durationSec: 2760,
  joinUrl: 'https://teams.microsoft.com/l/meetup-join/19%3aDEMO-MEETING-001%40thread.v2/0?context=%7b%22Tid%22%3a%22demo%22%7d',
  attendees: ['陈工', '李敏', '王海', '赵倩', '周工', '刘洋'],
  organizer: '陈工',
  source: 'graph',
  externalId: 'graph:sample-mooring-review',
  status: 'ready',
  isSample: true,
  transcript: [
    seg('s1-01', 0, 135, 'local', '各位好，今天主要评审 FPSO 系泊系统方案，重点确认系泊形式、疲劳寿命和采购施工窗口。'),
    seg('s1-02', 135, 260, 'remote', '我先汇报水动力计算结果。当前 12 点分组系泊方案在百年一遇海况下最大偏移 38.6 米，位于立管允许包络线以内。'),
    seg('s1-03', 260, 410, 'remote', '最不利浪向下的系泊缆疲劳寿命是 22.4 年，满足 20 年设计寿命要求，但裕量只剩大约 12%。'),
    seg('s1-04', 410, 575, 'local', '这个裕量偏紧。如果我们后面浮体重量还有变化，缆径或者材质可能要重新评估，对吧？'),
    seg('s1-05', 575, 720, 'remote', '对，建议尽快冻结浮体重量和环境条件输入，否则疲劳校核还要重算。'),
    seg('s1-06', 720, 900, 'remote', '从船级社角度，我们希望看到完整浪向的系泊完整性分析，另外补一组单根锚链断裂工况。'),
    seg('s1-07', 900, 1040, 'local', '可以。李敏，你负责在 1 月 6 日前完成完整浪向分析和单根锚链断裂工况，先做内部评审。'),
    seg('s1-08', 1040, 1260, 'remote', '收到，我 1 月 6 日前提交内部评审版，1 月 8 日前把船级社评审意见的回复一起整理出来。'),
    seg('s1-09', 1260, 1410, 'remote', '界面这边有个风险：单点滑环和上部模块的接口尺寸还没冻结，照现在的计划会影响回接和调试。'),
    seg('s1-10', 1410, 1530, 'local', '王海，你和单点供应商确认滑环与上部模块的界面尺寸，本周五前更新接口清单。'),
    seg('s1-11', 1530, 1740, 'remote', '好的，本周五前更新接口清单，并把变更点同步给调试组。'),
    seg('s1-12', 1740, 1900, 'remote', '采购周期也要提醒一下。锚链大约 26 周，如果 1 月中旬前不能下单，海上安装窗口会被压缩。'),
    seg('s1-13', 1900, 2080, 'local', '赵倩，你先向三家合格供应商发长周期询价，下周汇总交期和价格，正式订单等技术规格书冻结再下。'),
    seg('s1-14', 2080, 2270, 'remote', '明白，我下周把询价结果和交期风险整理出来。'),
    seg('s1-15', 2270, 2410, 'remote', '业主这边关注两个备选安装窗口，请施工那边尽快评估施工船资源。'),
    seg('s1-16', 2410, 2560, 'local', '我来跟进施工船资源，下周二前给两个备选安装窗口；船级社意见我这边汇总，1 月 8 日前逐条回复。'),
    seg('s1-17', 2560, 2660, 'remote', '好。提醒一下，系泊设计不能只看存活工况，疲劳裕量才是决定全生命周期安全的关键。'),
    seg('s1-18', 2660, 2760, 'local', '那今天先到这里。结论是采用 12 点分组系泊方案作为设计基线，三件事并行推进：分析补齐、接口冻结、锚链询价。谢谢大家。')
  ],
  minutes: {
    generatedAt: iso(atLocal(0, 10, 47)),
    mode: 'llm',
    model: 'deepseek-chat',
    overview:
      '会议围绕 FPSO 系泊系统的方案选型、疲劳寿命与采购施工窗口展开评审。项目组汇报了当前水动力计算结果与系泊缆疲劳评估，船级社与业主代表对分析完整性和安装窗口提出关注。经讨论，会议确定采用 12 点分组系泊方案作为设计基线，要求在 1 月 8 日前完成分析补充与船级社回复，并同步启动锚链长周期询价与界面冻结工作。',
    keyPoints: [
      '12 点分组系泊方案在百年一遇海况下最大偏移 38.6 米，位于立管允许包络线以内。',
      '最不利浪向下系泊缆最小疲劳寿命 22.4 年，满足 20 年设计寿命要求，但裕量仅约 12%。',
      '单点滑环与上部模块接口尺寸尚未冻结，可能影响系泊回接与调试计划。',
      '锚链采购周期约 26 周，若 1 月中旬前未下单，将压缩海上安装窗口。',
      '船级社要求补充完整浪向的系泊完整性分析，并复核单根锚链断裂工况。'
    ],
    decisions: [
      { content: '采用 12 点分组系泊方案（每组 3 根锚链）作为下一阶段设计基线。', owner: '陈工' },
      { content: '系泊分析补充完整浪向与单根锚链断裂工况，经内部评审后提交船级社。', owner: '李敏' },
      { content: '锚链采购先启动长周期询价，正式订单待技术规格书冻结后下达。', owner: '赵倩' }
    ],
    actionItems: [
      { task: '完成 12 点系泊完整浪向分析与单根锚链断裂工况校核，提交内部评审。', owner: '李敏', dueDate: '2027-01-06', priority: 'high' },
      { task: '与单点供应商确认滑环与上部模块界面尺寸，更新接口清单并同步调试组。', owner: '王海', dueDate: '本周五', priority: 'high' },
      { task: '向三家合格供应商发出锚链长周期询价，汇总交期与价格。', owner: '赵倩', dueDate: '下周', priority: 'medium' },
      { task: '整理船级社评审意见并逐条回复，附计算依据。', owner: '陈工', dueDate: '2027-01-08', priority: 'medium' },
      { task: '评估施工船资源与海上安装窗口，给出两个备选窗口。', owner: '陈工', dueDate: '下周二', priority: 'medium' }
    ],
    risks: [
      '系泊缆疲劳寿命最小裕量约 12%，若浮体重量或环境条件更新，可能需要调整缆径或材质并重新校核。',
      '锚链采购周期约 26 周，1 月中旬未下单将影响 2027 年海上安装窗口。',
      '单点滑环与上部模块接口尚未冻结，存在返工与调试延期风险。'
    ],
    highlights: [
      '系泊设计不能只看存活工况，疲劳裕量才是决定全生命周期安全的关键。',
      '结论是采用 12 点分组系泊方案作为设计基线，三件事并行推进：分析补齐、接口冻结、锚链询价。'
    ]
  },
  createdAt: createdBase,
  updatedAt: iso(atLocal(0, 10, 47))
};

const meeting2 = {
  id: 'mtg_sample_weekly',
  subject: 'B 项目周例会',
  startTime: iso(atLocal(-1, 14, 30)),
  endTime: iso(atLocal(-1, 15, 8)),
  durationSec: 2280,
  joinUrl: 'https://teams.microsoft.com/l/meetup-join/19%3aDEMO-MEETING-002%40thread.v2/0?context=%7b%22Tid%22%3a%22demo%22%7d',
  attendees: ['陈工', '张伟', '孙悦', '何强'],
  organizer: '陈工',
  source: 'graph',
  externalId: 'graph:sample-weekly-b',
  status: 'ready',
  isSample: true,
  transcript: [
    seg('s2-01', 0, 150, 'local', '开始 B 项目周例会，先过设计、采购、现场施工三个板块，最后确认机械完工目标。'),
    seg('s2-02', 150, 360, 'remote', '设计包整体完成约 80%。管廊和电仪桥架图纸是当前主要缺口，预计本周五前能提交内部校审。'),
    seg('s2-03', 360, 560, 'remote', '采购这边有个偏差，三台关键泵的交货期比原计划推迟了两周，我们正在评估替代供应商和加急交付方案。'),
    seg('s2-04', 560, 740, 'local', '关键泵如果 1 月上旬到不了，机械完工和系统联调都会受影响。孙悦，你负责在 12 月 31 日前给出替代供应商的比价和交期结论。'),
    seg('s2-05', 740, 880, 'remote', '好的，12 月 31 日前给结论。目前有一家备选供应商回复说可以压缩四周交期，但价格会高一些。'),
    seg('s2-06', 880, 1080, 'remote', '现场钢结构安装完成 65%，总体进度和基准计划基本一致，我们已经预留了两天赶工。'),
    seg('s2-07', 1080, 1220, 'local', '安全方面呢？上周提到的高处作业许可记录问题整改得怎么样？'),
    seg('s2-08', 1220, 1400, 'remote', '本周无事故，但高处作业许可还有两次记录不完整。我们安排下周一补一次专项培训，并复查全部记录。'),
    seg('s2-09', 1400, 1560, 'local', '记录一定要完整，进度压力再大也不能用省略许可记录来换时间。何强，下周一前完成培训和复查。'),
    seg('s2-10', 1560, 1780, 'remote', '收到。另外管廊图纸如果本周五交不出来，现场安装可能会等图，建议张伟那边优先处理管廊。'),
    seg('s2-11', 1780, 2000, 'local', '好，张伟本周五前完成管廊与电仪桥架剩余施工图并提交校审，下周二更新赶工计划和人力曲线。'),
    seg('s2-12', 2000, 2220, 'local', '最后定一下：B 项目机械完工目标保持 1 月 15 日不变，按周滚动复核关键路径，下周例会重点看赶工措施是否有效。')
  ],
  minutes: {
    generatedAt: iso(atLocal(-1, 15, 9)),
    mode: 'llm',
    model: 'deepseek-chat',
    overview:
      '例会同步了 B 项目本周设计、采购与现场施工进展。设计包整体完成约 80%，剩余图纸集中在管廊与电仪桥架；三台关键泵交货期较原计划推迟两周。会议明确机械完工目标维持 1 月 15 日不变，按周滚动复核关键路径，并要求同步推进图纸交付、替代供应商评估与高处作业许可整改。',
    keyPoints: [
      '设计包整体完成约 80%，管廊与电仪桥架图纸是当前主要缺口。',
      '三台关键泵交货期推迟两周，已启动替代供应商与加急交付评估。',
      '现场钢结构安装完成 65%，总体进度与基准计划基本一致，并预留两天赶工。',
      '本周无安全事故，但高处作业许可存在两次记录不完整，需要专项培训与复查。',
      '机械完工目标维持 1 月 15 日不变，下周例会复核赶工措施是否有效。'
    ],
    decisions: [
      { content: 'B 项目机械完工目标保持 1 月 15 日不变，按周滚动复核关键路径。', owner: '陈工' },
      { content: '三台关键泵启动备选供应商评估，12 月 31 日前给出比价与交期结论。', owner: '孙悦' }
    ],
    actionItems: [
      { task: '完成管廊与电仪桥架剩余施工图并提交内部校审。', owner: '张伟', dueDate: '本周五', priority: 'high' },
      { task: '评估三台关键泵的替代供应商与加急交付方案，给出比价结论。', owner: '孙悦', dueDate: '2026-12-31', priority: 'high' },
      { task: '组织高处作业许可专项培训，并复查本周全部许可记录。', owner: '何强', dueDate: '下周一', priority: 'medium' },
      { task: '更新下周赶工计划与人力曲线，提交项目例会。', owner: '张伟', dueDate: '下周二', priority: 'medium' }
    ],
    risks: [
      '三台关键泵若不能在 1 月上旬到货，将直接影响机械完工与系统联调。',
      '管廊图纸若未按期交付，现场安装可能等图，并引发材料错配与返工。'
    ],
    highlights: ['记录一定要完整，进度压力再大也不能用省略许可记录来换时间。']
  },
  createdAt: createdBase,
  updatedAt: iso(atLocal(-1, 15, 9))
};

const meeting3 = {
  id: 'mtg_sample_interface',
  subject: 'FPSO 上部模块界面协调会',
  startTime: iso(atLocal(-4, 9, 30)),
  endTime: iso(atLocal(-4, 10, 10)),
  durationSec: 2400,
  joinUrl: 'https://teams.microsoft.com/l/meetup-join/19%3aDEMO-MEETING-003%40thread.v2/0?context=%7b%22Tid%22%3a%22demo%22%7d',
  attendees: ['陈工', '王海', '赵磊', '孙悦', '李敏', '刘洋'],
  organizer: '王海',
  source: 'graph',
  externalId: 'graph:sample-interface-meeting',
  status: 'ready',
  isSample: true,
  transcript: [
    seg('s3-01', 0, 160, 'local', '今天把上部工艺模块、公用工程模块和电气间的界面清单逐项过一遍，重点看影响详细设计冻结的九项高优先级界面。'),
    seg('s3-02', 160, 390, 'remote', '界面清单目前一共 46 项，其中 9 项是高优先级。管廊走向争议最大，工艺希望放宽管道间距，电气要求桥架单独分层。'),
    seg('s3-03', 390, 600, 'local', '那管廊就确定多层布置：电气桥架在最上层，工艺管道放在中下层，各自预留检修空间。王海，你更新断面图并发各专业会签。'),
    seg('s3-04', 600, 800, 'remote', '明白，我 12 月 30 日前更新管廊多层布置断面图，发给大家会签。'),
    seg('s3-05', 800, 1020, 'remote', '消防水环网和结构梁有一处碰撞，按现在的标高过不去，需要结构专业调整支架。'),
    seg('s3-06', 1020, 1220, 'local', '赵磊，消防水环网支架标高调整 150 毫米，你负责在 12 月 31 日前出变更图，并确认和结构梁的净距。'),
    seg('s3-07', 1220, 1400, 'remote', '收到，调整 150 毫米后净距满足要求，我 12 月 31 日前把变更图发出来。'),
    seg('s3-08', 1400, 1640, 'remote', '还有一个问题，电气间空调冷凝水的排放接口还没确认，如果走地漏可能影响电缆夹层布置。'),
    seg('s3-09', 1640, 1840, 'local', '冷凝水先按有组织排放预留，孙悦，你负责在 1 月 5 日前确认排放接口和预留条件。'),
    seg('s3-10', 1840, 2060, 'remote', '好的。另外界面清单的状态更新比较分散，建议固定一个人每周发布跟踪表。'),
    seg('s3-11', 2060, 2260, 'local', '我来负责，每周五发布界面跟踪表。所有高优先级界面必须在 12 月 31 日前关闭，中低优先级 1 月 15 日前闭环。'),
    seg('s3-12', 2260, 2380, 'remote', '同意。界面管理的核心不是开会，而是每一项都有人负责、有日期、有结论。')
  ],
  minutes: {
    generatedAt: iso(atLocal(-4, 10, 11)),
    mode: 'llm',
    model: 'qwen-plus',
    overview:
      '会议逐项梳理了上部工艺模块、公用工程模块与电气间之间的界面清单。当前共有 46 项待确认界面，其中 9 项高优先级界面影响详细设计冻结。与会各方确认了管廊多层布置、消防水环网支架标高调整与空调冷凝水预留原则，并明确高优先级界面在 12 月 31 日前全部关闭。',
    keyPoints: [
      '界面清单共 46 项，其中 9 项高优先级界面影响详细设计冻结。',
      '管廊确定采用多层布置：电气桥架在上层，工艺管道在中下层，并预留检修空间。',
      '消防水环网支架标高上调 150 毫米，调整后与结构梁净距满足要求。',
      '电气间空调冷凝水按有组织排放预留，排放接口尚待确认。',
      '高优先级界面 12 月 31 日前关闭，中低优先级 1 月 15 日前闭环，每周五发布跟踪表。'
    ],
    decisions: [
      { content: '管廊采用多层布置：电气桥架在上层，工艺管道在中下层。', owner: '王海' },
      { content: '消防水环网支架标高调整 150 毫米，由结构专业出具变更图。', owner: '赵磊' },
      { content: '高优先级界面须在 12 月 31 日前全部关闭。', owner: '陈工' }
    ],
    actionItems: [
      { task: '更新管廊多层布置断面图并发送各专业会签。', owner: '王海', dueDate: '2026-12-30', priority: 'high' },
      { task: '出具消防水环网支架变更图，确认与结构梁净距。', owner: '赵磊', dueDate: '2026-12-31', priority: 'high' },
      { task: '确认电气间空调冷凝水排放接口及预留条件。', owner: '孙悦', dueDate: '2027-01-05', priority: 'medium' },
      { task: '每周五更新并发布界面清单跟踪表。', owner: '陈工', dueDate: '每周五', priority: 'low' }
    ],
    risks: [
      '9 项高优先级界面若未在 12 月 31 日前关闭，将推迟详细设计冻结。',
      '空调冷凝水排放接口尚未确认，可能影响电气间布置与电缆夹层。'
    ],
    highlights: ['界面管理的核心不是开会，而是每一项都有人负责、有日期、有结论。']
  },
  createdAt: createdBase,
  updatedAt: iso(atLocal(-4, 10, 11))
};

const meeting4 = {
  id: 'mtg_sample_upcoming_riser',
  subject: '立管与系泊界面技术澄清会',
  startTime: iso(atLocal(0, 14, 30)),
  endTime: iso(atLocal(0, 15, 15)),
  joinUrl: 'https://teams.microsoft.com/l/meetup-join/19%3aDEMO-MEETING-004%40thread.v2/0?context=%7b%22Tid%22%3a%22demo%22%7d',
  attendees: ['陈工', '李敏', '王海', '刘洋', '周工'],
  organizer: '陈工',
  source: 'graph',
  externalId: 'graph:sample-riser-interface',
  status: 'scheduled',
  isSample: true,
  transcript: [],
  createdAt: createdBase,
  updatedAt: createdBase
};

const meeting5 = {
  id: 'mtg_sample_upcoming_supplier',
  subject: '供应商交付进度沟通会',
  startTime: iso(atLocal(1, 9, 30)),
  endTime: iso(atLocal(1, 10, 15)),
  joinUrl: 'https://teams.microsoft.com/l/meetup-join/19%3aDEMO-MEETING-005%40thread.v2/0?context=%7b%22Tid%22%3a%22demo%22%7d',
  attendees: ['陈工', '赵倩', '孙悦', '张伟'],
  organizer: '赵倩',
  source: 'ics',
  externalId: 'sample-supplier-sync@temates.demo',
  status: 'scheduled',
  isSample: true,
  transcript: [],
  createdAt: createdBase,
  updatedAt: createdBase
};

const meeting6 = {
  id: 'mtg_sample_hse_pending',
  subject: 'HSE 专项检查准备会',
  startTime: iso(atLocal(-5, 16, 0)),
  endTime: iso(atLocal(-5, 16, 23)),
  durationSec: 1380,
  attendees: ['陈工', '何强', '王海', '刘洋'],
  organizer: '何强',
  source: 'manual',
  status: 'recorded',
  isSample: true,
  transcript: [
    seg('s6-01', 0, 180, 'local', '下周三 HSE 专项检查，今天把资料清单、现场整改和访谈准备三块分一下工。'),
    seg('s6-02', 180, 420, 'remote', '资料方面，作业许可、培训记录和应急演练记录基本齐全，缺的是最近两个月的高处作业许可复查签字。'),
    seg('s6-03', 420, 640, 'local', '何强，你负责在周一前把高处作业许可记录补齐并完成复查；王海，现场脚手架和临边防护你跟进。'),
    seg('s6-04', 640, 920, 'remote', '现场脚手架标识有两处缺失，临边防护网也有一处松动，明天可以整改完。'),
    seg('s6-05', 920, 1180, 'local', '好，访谈环节我来准备，重点让班组说清楚风险辨识和停工授权怎么执行。周一上午我们再碰一次。'),
    seg('s6-06', 1180, 1360, 'remote', '同意，周一上午十点前我把复查记录发到群里。')
  ],
  minutes: undefined,
  createdAt: createdBase,
  updatedAt: iso(atLocal(-5, 16, 23))
};

const meetings = [meeting1, meeting2, meeting3, meeting4, meeting5, meeting6];
fs.writeFileSync(path.join(dataDir, 'meetings.json'), JSON.stringify(meetings, null, 2), 'utf8');

// Fake keys are base64-encoded "demo-key" so the UI shows configured states in
// screenshots. They are invalid for any real API and exist only in this temp dir.
const settings = {
  llm: { preset: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  asr: { preset: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini-transcribe', language: 'zh' },
  teams: { msClientId: '00000000-0000-0000-0000-000000000000', msTenantId: 'common', icsUrl: '' },
  general: { displayName: '陈工', segmentSeconds: 15, autoGenerateMinutes: true },
  secrets: { llmApiKey: 'b64:ZGVtby1rZXk=', asrApiKey: 'b64:ZGVtby1rZXk=' }
};
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify(settings, null, 2), 'utf8');
fs.writeFileSync(path.join(dataDir, 'graph-tokens.json'), JSON.stringify({ encrypted: '' }, null, 2), 'utf8');

console.log(`Seeded sample data into ${dataDir}`);
