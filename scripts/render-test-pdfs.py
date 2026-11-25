"""Renderiza PDFs da suíte de integração para revisão visual, sem alterar os documentos."""
import json
from pathlib import Path
import pymupdf

root = Path(__file__).resolve().parents[1]
output = root / "output" / "next-migration-tests" / "pdf-review"
output.mkdir(parents=True, exist_ok=True)
report = []
for mode in ("next-migration-tests", "serverless-tests"):
    for name in ("ordem-servico", "medicao"):
        filename = root / "output" / mode / f"{name}.pdf"
        if not filename.exists():
            continue
        document = pymupdf.open(filename)
        texts = []
        for number, page in enumerate(document):
            texts.append(page.get_text())
            page.get_pixmap(matrix=pymupdf.Matrix(1.2, 1.2)).save(output / f"{mode}-{name}-{number + 1}.png")
        text = "\n".join(texts)
        assert text.strip(), f"Documento sem texto: {filename}"
        assert "Página" in text, f"Paginação não encontrada: {filename}"
        report.append({"mode": mode, "document": name, "pages": len(document), "bytes": filename.stat().st_size,
                       "textCharacters": len(text), "pageSize": list(document[0].rect)})
(output / "review.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
print(json.dumps(report, ensure_ascii=False))
