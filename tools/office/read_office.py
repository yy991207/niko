#!/usr/bin/env python3
"""读取本机文档文件正文，供模型通过 office_read 工具调用。

按扩展名选择解析方式，把正文转成纯文本输出到 stdout：
- pdf: pypdf 逐页提取文本
- docx: python-docx 提取段落与表格
- doc: macOS textutil 转 txt 后读取（旧版二进制 Word）
- xlsx: openpyxl 逐表读取
- xls: pandas（xlrd 引擎）读取
- csv: pandas 读取后输出前若干行
"""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

MAX_CHARS = 60000


def truncate(text: str) -> str:
    if len(text) <= MAX_CHARS:
        return text
    return text[:MAX_CHARS] + f"\n\n…（内容过长，已截断，仅显示前 {MAX_CHARS} 字）"


def read_pdf(path: str) -> str:
    from pypdf import PdfReader

    reader = PdfReader(path)
    parts = []
    for index, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        parts.append(f"--- 第 {index} 页 ---\n{text.strip()}")
    return "\n\n".join(parts)


def read_docx(path: str) -> str:
    from docx import Document

    doc = Document(path)
    parts = [p.text for p in doc.paragraphs if p.text.strip()]
    for t_index, table in enumerate(doc.tables, start=1):
        parts.append(f"--- 表格 {t_index} ---")
        for row in table.rows:
            parts.append(" | ".join(cell.text.strip() for cell in row.cells))
    return "\n".join(parts)


def read_doc(path: str) -> str:
    # 旧版 .doc 是二进制格式，python-docx 不支持，macOS 自带 textutil 可转纯文本
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out.txt")
        subprocess.run(
            ["textutil", "-convert", "txt", "-output", out, path],
            check=True,
            capture_output=True,
        )
        return Path(out).read_text(encoding="utf-8", errors="ignore")


def read_xlsx(path: str) -> str:
    import openpyxl

    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    parts = []
    for sheet in workbook.worksheets:
        parts.append(f"--- 工作表：{sheet.title} ---")
        for row in sheet.iter_rows(values_only=True):
            cells = ["" if cell is None else str(cell) for cell in row]
            if any(cell.strip() for cell in cells):
                parts.append("\t".join(cells))
    workbook.close()
    return "\n".join(parts)


def read_xls(path: str) -> str:
    import pandas as pd

    sheets = pd.read_excel(path, sheet_name=None, header=None)
    parts = []
    for name, frame in sheets.items():
        parts.append(f"--- 工作表：{name} ---")
        parts.append(frame.to_csv(index=False, header=False, sep="\t"))
    return "\n".join(parts)


def read_csv(path: str) -> str:
    import pandas as pd

    frame = pd.read_csv(path)
    return frame.head(200).to_string(index=False)


READERS = {
    ".pdf": read_pdf,
    ".docx": read_docx,
    ".doc": read_doc,
    ".xlsx": read_xlsx,
    ".xls": read_xls,
    ".csv": read_csv,
}


def main() -> int:
    if len(sys.argv) < 2:
        print("用法：read_office.py <文件绝对路径>", file=sys.stderr)
        return 2
    path = sys.argv[1]
    if not os.path.isfile(path):
        print(f"文件不存在：{path}", file=sys.stderr)
        return 1
    extension = os.path.splitext(path)[1].lower()
    reader = READERS.get(extension)
    if not reader:
        print(f"不支持的文件类型：{extension or '无扩展名'}", file=sys.stderr)
        return 1
    try:
        text = reader(path)
    except Exception as err:  # noqa: BLE001 统一把解析异常作为 stderr 返回给工具
        print(f"解析失败：{err}", file=sys.stderr)
        return 1
    print(truncate(text))
    return 0


if __name__ == "__main__":
    sys.exit(main())
