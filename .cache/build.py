import json
import re
from collections import Counter
from pathlib import Path


CACHE = Path(__file__).resolve().parent
WORKSPACE = CACHE.parent
KINDS = {"single": "单选题", "multiple": "多选题"}
SOURCE_FILE = "党校题库更新-二十大（复习以此版本为准）.docx"

SOURCES = {
    "charter": ("中国共产党章程（2022 年）", "https://www.12371.cn/2022/10/26/ARTI1666788342244946.shtml"),
    "report": ("党的二十大报告", "https://www.saac.gov.cn/daj/rsdbgqw/202211/8d32c43b0aba49aeb26f07061c181ad5.shtml"),
    "comparison": ("中国共产党章程（2022 年新旧对照）", "https://www.12371.cn/2022/10/27/ARTI1666845926836204.shtml"),
    "history": ("党章建设的历程", "https://www.12371.cn/2022/11/16/ARTI1668589608402916.shtml"),
    "history-detail": ("中国共产党章程历次制定及修正概览", "https://www.12371.cn/special/dzxd/index.shtml"),
    "1922": ("中国共产党章程（1922 年）", "https://www.12371.cn/2012/10/25/ARTI1351155336987662.shtml"),
    "membership": ("共产党员网关于预备党员按时转正的答复", "https://fuwu.12371.cn/2016/12/02/ARTI1480642007900850.shtml"),
    "dues": ("共产党员网关于党费交纳的答复", "https://fuwu.12371.cn/2017/05/17/ARTI1495001024914437.shtml"),
    "discipline": ("中央纪委国家监委关于纪律处分种类的解读", "https://www.ccdi.gov.cn/yaowenn/202408/t20240828_371193_m.html"),
    "resolution": ("中共中央关于党的百年奋斗重大成就和历史经验的决议", "https://www.12371.cn/2021/11/16/ARTI1637053281483114.shtml"),
    "politics": ("中共中央关于加强党的政治建设的意见", "https://www.12371.cn/2019/02/27/ARTI1551263472427508.shtml"),
    "test": ("党建读物出版社《二十大党章知识测试题》", "https://download.12371.cn/wenjian/2022/10/30/esddz600.pdf"),
}

# Each range uses the original question numbers from the Word file.
SINGLE_ARTICLES = [
    (101, 102, 1), (103, 105, 2), (106, 111, 3), (112, 115, 4),
    (116, 120, 5), (121, 122, 6), (123, 132, 7), (133, 133, 8),
    (134, 136, 9), (138, 148, 10), (149, 153, 11), (154, 154, 12),
    (155, 157, 13), (158, 159, 14), (160, 160, 15), (161, 163, 16),
    (164, 167, 17), (168, 171, 19), (172, 172, 20), (173, 174, 21),
    (175, 180, 22), (181, 188, 23), (189, 190, 24), (191, 193, 25),
    (194, 194, 26), (195, 199, 27), (200, 201, 28), (202, 202, 29),
    (203, 205, 30), (206, 207, 31), (208, 211, 32), (212, 219, 33),
    (220, 220, 34), (221, 223, 35), (224, 229, 36), (230, 230, 37),
    (231, 231, 38), (232, 232, 39), (233, 234, 40), (235, 241, 41),
    (242, 252, 42), (253, 254, 43), (255, 256, 44), (257, 264, 45),
    (265, 271, 46), (272, 274, 47), (275, 276, 48), (277, 278, 49),
    (279, 279, 50), (280, 282, 51), (283, 285, 52), (286, 286, "第五十三、五十四条"),
    (287, 287, 55),
]
MULTIPLE_ARTICLES = [
    (41, 41, 3), (42, 42, 4), (43, 43, 7), (44, 45, 10),
    (46, 46, 11), (47, 47, 16), (48, 49, 20), (50, 50, 23),
    (51, 51, 26), (52, 52, 28), (53, 54, 30), (55, 55, 32),
    (56, 59, 33), (60, 60, 34), (61, 62, 35), (63, 63, 36),
    (64, 65, 40), (66, 67, 41), (68, 69, 45), (70, 70, "第四十二、四十五至四十七条"),
    (71, 71, 45), (72, 73, 46), (74, 74, 48), (75, 75, 49),
]
EXTRA_SOURCES = {
    "s1": [("charter", "题注")],
    "s2": [("charter", "总纲及第一至十一章")],
    "s3": [("report", "开篇")],
    "s4": [("report", "第三部分")],
    "s106": [("charter", "第三、四条")],
    "s132": [("charter", "第七条"), ("membership", "")],
    "s137": [("dues", "")],
    "s229": [("comparison", "第三十六条")],
    "s236": [("discipline", "")],
    "s289": [("history-detail", "一大党纲")],
    "s291": [("1922", "第二十八条")],
    "s293": [("history-detail", "四大党章")],
    "s301": [("history-detail", "十二大党章")],
    "m4": [("resolution", "第四部分")],
    "m5": [("politics", "第三部分")],
    "m65": [("charter", "第四十条"), ("test", "卷二第 14 题")],
    "m76": [("report", "开篇")],
    "m77": [("report", "开篇")],
    "m78": [("report", "第一部分")],
}
NOTES = {
    "s19": "本题按党章总纲的表述选 A。",
    "s102": "党的二十大在 2022 年 10 月召开，当时小赵还未满 18 周岁。",
    "s132": "支部和党委同意按期转正，转正日期因此按预备期满之日计算。",
    "s137": "党费由党员主动交纳，工资集中扣缴不符合题目所考查的交纳规定。",
    "s159": "党章第十四条规定，中央和省级党委实行巡视。市、县两级党委建立巡察制度。",
    "s172": "对中央委员会的报告是“听取和审查”，对中央纪律检查委员会的报告是“审查”。",
    "s194": "同级纪律检查委员会的报告由地方各级代表大会审查。B 多写了“听取”。",
    "s217": "二十大党章第三十三条规定，实行行政领导人负责制的事业单位中，基层党组织发挥战斗堡垒作用。",
    "s280": "二十大党章第五十一条采用“群团组织”的表述。",
    "s288": "以二十大通过的党章为时间口径，十三大至二十大共修改八次。",
    "m26": "D 项写的是“互惠互利”。党章总纲的规范表述是“平等互利”，本题选 A、B、C。",
    "m65": "原题 D 项“诚勉”为错字。按党章第四十条及出版社同题，校为“诫勉”，参考答案为 B、D。",
    "m70": "特别重要或复杂的案件应向同级党委报告。地方和基层纪委还须同时向上级纪委报告。特殊情况下有权直接决定处分的起点是县级。",
}
CORRECTIONS = {
    "s20": {"重要思想开.": "重要思想"},
    "s21": {"建设社会主义中": "建设社会主义"},
    "s27": {"国情出发，起": "国情出发，走"},
    "s70": {"(     )(    )": "(     )、(    )"},
    "s76": {"深人推进": "深入推进"},
    "s122": {"志愿加人": "志愿加入", "严守党的纪律。保守": "严守党的纪律，保守", "奋斗终身。随时": "奋斗终身，随时"},
    "s142": {"委员会心": "委员会"},
    "s148": {"集体领导民主集中": "集体领导、民主集中"},
    "s167": {"作出次定": "作出决定"},
    "s211": {"权利和利益做好": "权利和利益，做好"},
    "s212": {"社会()支持": "社会()，支持"},
    "s216": {"教育管理党员引领": "教育管理党员，引领"},
    "s226": {"办实事求实效": "办实事，求实效"},
    "s227": {"赋予的权力(": "赋予的权力，("},
    "s266": {"向责": "问责"},
    "s267": {"提醒约谈": "提醒、约谈"},
    "s297": {"加人了": "加入了"},
    "s306": {"写人党章": "写入党章"},
    "m5": {"指导地住": "指导地位"},
    "m9": {"()( )": "()、( )"},
    "m17": {"经济结构转变": "经济结构，转变"},
    "m19": {"民主管理民主监督": "民主管理、民主监督"},
    "m23": {"()( )": "()、( )"},
    "m28": {"深人推进": "深入推进"},
    "m41": {"密切联系群众人四": "密切联系群众"},
    "m65": {"诚勉": "诫勉"},
    "m76": {"今国": "中国", "社会主人代化": "社会主义现代化", "复兴面团结": "复兴而团结"},
}


def article_label(number):
    if isinstance(number, str):
        return number
    digits = "零一二三四五六七八九"
    if number < 10:
        return f"第{digits[number]}条"
    tens, units = divmod(number, 10)
    prefix = "" if tens == 1 else digits[tens]
    suffix = "" if units == 0 else digits[units]
    return f"第{prefix}十{suffix}条"


def references(kind, number, question_id):
    if question_id in EXTRA_SOURCES:
        return EXTRA_SOURCES[question_id]
    rules = SINGLE_ARTICLES if kind == "single" else MULTIPLE_ARTICLES
    for start, end, article in rules:
        if start <= number <= end:
            return [("charter", article_label(article))]
    if kind == "single" and number >= 288:
        return [("history", "")]
    return [("charter", "总纲")]


def normalize(value, question_id):
    for original, corrected in CORRECTIONS.get(question_id, {}).items():
        value = value.replace(original, corrected)
    value = value.replace("人党", "入党")
    value = re.sub(r"(?<=[0-9]) +(?=[年月日])", "", value)
    value = re.sub(r"(?<=[年月]) +(?=[0-9])", "", value)
    value = re.sub(r"[（(][\t \u3000]*[)）]", "（　　）", value)
    value = value.translate(str.maketrans(",;:()", "，；：（）"))
    return value.strip()


def read_answers():
    answers = {kind: {} for kind in KINDS}
    for line in (CACHE / "answer-key.txt").read_text(encoding="utf-8").splitlines():
        if not line:
            continue
        if line.startswith("["):
            kind = line[1:-1]
            continue
        start, *choices = line.split()
        for number, choice in enumerate(choices, int(start)):
            if number in answers[kind]:
                raise ValueError(f"重复答案 {kind} {number}")
            answers[kind][number] = choice
    return answers


def create_bank():
    raw = json.loads((CACHE / "raw-bank.json").read_text(encoding="utf-8"))
    answers = read_answers()
    ready = []
    for item in raw:
        kind, number, options = item["kind"], item["number"], item["options"]
        if not options and item["text"] == "/ 二十大党章600题":
            continue
        question_id = f"{kind[0]}{number}"
        assert "".join(l for l, _ in options) == ("ABC" if kind == "single" else "ABCD")
        key = answers[kind].pop(number)
        assert len(key) == (1 if kind == "single" else len(set(key)))
        assert set(key) <= {label for label, _ in options}
        assert key == "".join(sorted(key))
        question = {
            "id": question_id,
            "kind": kind,
            "number": number,
            "text": normalize(item["text"], question_id),
            "options": [normalize(value, question_id) for _, value in options],
            "key": key,
            "refs": references(kind, number, question_id),
        }
        if question_id in NOTES:
            question["note"] = NOTES[question_id]
        ready.append(question)
    assert all(not pending for pending in answers.values())
    assert Counter(q["kind"] for q in ready) == {"single": 306, "multiple": 78}
    for kind in KINDS:
        numbers = [q["number"] for q in ready if q["kind"] == kind]
        assert numbers == list(range(1, len(numbers) + 1))
    return {"name": SOURCE_FILE, "sources": SOURCES, "questions": ready}


def answer_sheet(bank):
    rows = [
        "# 入党积极分子考试题库参考答案",
        "",
        f"对应《{SOURCE_FILE.removesuffix('.docx')}》。共 384 题，按原题型和题号排列。",
        "",
    ]
    for kind, title in KINDS.items():
        subset = [q for q in bank["questions"] if q["kind"] == kind]
        rows.extend([
            f"## {title}（{len(subset)} 题）",
            "",
            "| 题号范围 | 答案（按题号从左到右） |",
            "| --- | --- |",
        ])
        for offset in range(0, len(subset), 10):
            group = subset[offset:offset + 10]
            cells = "　".join(f"{q['number']}. {q['key']}" for q in group)
            rows.append(f"| {group[0]['number']}–{group[-1]['number']} | {cells} |")
        rows.append("")
    rows.extend(["## 容易混淆的题与勘误", ""])
    for question in bank["questions"]:
        if note := question.get("note"):
            refs = ", ".join(
                f"[{label or SOURCES[key][0]}]({SOURCES[key][1]})"
                for key, label in question["refs"]
            )
            rows.append(f"- **{KINDS[question['kind']]}第 {question['number']} 题（{question['key']}）** {note} {refs}")
    rows.extend([
        "",
        "## 核对资料",
        "",
        *[f"- [{SOURCES[key][0]}]({SOURCES[key][1]})" for key in ("charter", "report", "history", "test")],
        "",
    ])
    return "\n".join(rows)


def script_json(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")


if __name__ == "__main__":
    bank = create_bank()
    guide = json.loads((CACHE / "study-guide.json").read_text(encoding="utf-8"))
    guide["pitfalls"] = json.loads((CACHE / "pitfalls.json").read_text(encoding="utf-8"))
    question_ids = {question["id"] for question in bank["questions"]}
    groups = guide["pitfalls"]
    items = [item for group in groups for item in group["items"]]
    for section in guide["topics"] + guide["tips"] + groups + items:
        assert set(section.get("examples", [])) <= question_ids
        assert all(key in SOURCES for key, _ in section.get("refs", []))
    for chapters in (guide["topics"], groups):
        assert len({chapter["id"] for chapter in chapters}) == len(chapters)
    template = (CACHE / "practice.html").read_text(encoding="utf-8")
    assert template.count("<!-- QUESTION_BANK -->") == 1
    assert template.count("<!-- STUDY_GUIDE -->") == 1
    assert template.count("/* APP_SCRIPT */") == 1
    script = (CACHE / "app.js").read_text(encoding="utf-8")
    app = (template
           .replace("<!-- QUESTION_BANK -->", script_json(bank))
           .replace("<!-- STUDY_GUIDE -->", script_json(guide))
           .replace("/* APP_SCRIPT */", script))
    (WORKSPACE / "入党积极分子练习.html").write_text(app, encoding="utf-8")
    (WORKSPACE / "题库参考答案.md").write_text(answer_sheet(bank), encoding="utf-8")
    print(f"已生成练习软件和参考答案，共 {len(bank['questions'])} 题。")
