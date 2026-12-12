# CET-6 Archive & Study Hub（大学英语六级真题归档与备考工作台）

面向大学英语六级（CET-6）的历年真题资料归档与离线互动学习工作台，收录 **2012–2026 年 84 套历年真题 PDF**、**331 篇阅读文本拆分与全量词频统计**，以及开箱即用的 **听力精听 / 翻译精读 / 作文模板与范文** 三个纯前端学习应用。

## 内容总览

| 目录 | 说明 | 规模 |
|---|---|---|
| [`cet6/`](cet6/INDEX.md) | 2012–2026 年历年真题 PDF 试卷与索引（含 `INDEX.md`、`papers.csv`） | 84 套试卷 |
| [`cet6_reading/`](cet6_reading/VOCAB_SUMMARY.md) | 按题型拆分的历年阅读文本与全量词频统计（含高频实词 CSV 榜单） | 331 篇阅读 |
| [`cet6_listening_app/`](cet6_listening_app/index.html) | **CET-6 六级真题听力精听工作台**：2022–2026 近五年官方音频、分段精听与逐题精讲 | 17 套音频 |
| [`cet6_translation_app/`](cet6_translation_app/index.html) | **CET-6 六级翻译精读库**：2013–2026 历年翻译真题、分级译文、高频词库与阅读进度 | 80 篇翻译 |
| [`cet6_writing_app/`](cet6_writing_app/index.html) | **CET-6 六级作文高分工作台**：四大高分模板、2012–2026 历年范文与限时仿写 | 84 套范文 |

## 快速使用

三个互动工作台均为零依赖纯静态前端项目，克隆仓库后即可离线运行：

```bash
git clone https://github.com/YateChance/cet6-archive.git
cd cet6-archive
python3 -m http.server 8000
```

然后在浏览器中打开：

- **听力精听工作台**：`http://localhost:8000/cet6_listening_app/`
- **翻译精读库**：`http://localhost:8000/cet6_translation_app/`
- **作文高分工作台**：`http://localhost:8000/cet6_writing_app/`

> 也可以直接双击对应目录下的 `index.html` 打开；使用本地 HTTP 服务可确保音频播放与资源加载在所有浏览器下表现一致。

## 目录结构

```text
cet6-archive/
├── cet6/                     # 2012–2026 历年真题 PDF 与索引 (INDEX.md, papers.csv)
├── cet6_reading/             # 331 篇拆解阅读文本与词频统计 (VOCAB_SUMMARY.md, *.csv)
├── cet6_listening_app/       # 听力精听工作台（含 audio/ 17 套 MP3 音频）
├── cet6_translation_app/     # 翻译精读库 Web 应用
├── cet6_writing_app/         # 作文高分模板与范文工作台 Web 应用
├── README.md
└── LICENSE
```

## 许可与声明

- 本仓库中的前端学习工具代码与整理脚本采用 [MIT License](LICENSE) 开源。
- 收录的 CET-6 历年真题试卷与音频素材仅用于个人学习交流与非商业性质归档，版权归原考试机构及对应来源所有。
