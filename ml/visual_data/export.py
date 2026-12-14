"""18R: the real measurements behind the data visuals in Labs, Explore (PCA, clusters, sampling, small networks).

Writes `frontend/src/features/visuals/data/irisWine.json` from the copies that ship inside scikit-learn. Nothing is
downloaded, nothing is changed or made up: every row and every number is as published.

Also prints reference results from scikit-learn (PCA and Ward clusters on standardised values). They are copied into
`frontend/src/tests/visuals-data.test.ts`, so our own TypeScript engines are checked against an independent library.

    cd <repo> && backend/.venv/Scripts/python.exe ml/visual_data/export.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from sklearn.cluster import AgglomerativeClustering
from sklearn.datasets import load_iris, load_wine
from sklearn.decomposition import PCA

OUT = Path(__file__).resolve().parents[2] / "frontend/src/features/visuals/data/irisWine.json"

# Licence as stated on the UCI pages (read 2026-12-14): CC BY 4.0 for both.
SOURCE = {
    "iris": {
        "title": "Iris", "by": "R. A. Fisher (1936)", "url": "https://doi.org/10.24432/C56C76",
        "license": "CC BY 4.0", "via": "UCI Machine Learning Repository, as packaged in scikit-learn",
    },
    "wine": {
        "title": "Wine", "by": "S. Aeberhard, M. Forina", "url": "https://doi.org/10.24432/C5PC7J",
        "license": "CC BY 4.0", "via": "UCI Machine Learning Repository, as packaged in scikit-learn",
    },
}
CLASSES = {
    "iris": ["Iris setosa", "Iris versicolor", "Iris virginica"],  # scientific names, the same in every language
    "wine": ["1", "2", "3"],  # the three growers are only numbered in the source
}


def key(name: str) -> str:
    return name.replace(" (cm)", "").replace("/", "_").replace(" ", "_").lower()


def main() -> None:
    out = {}
    for name, load in (("iris", load_iris), ("wine", load_wine)):
        raw = load()
        out[name] = {
            "source": SOURCE[name],
            "features": [key(f) for f in raw.feature_names],
            "classes": CLASSES[name],
            "rows": [[round(float(v), 3) for v in row] for row in raw.data],
            "target": [int(t) for t in raw.target],
        }
        x = (raw.data - raw.data.mean(0)) / raw.data.std(0)
        ratio = PCA().fit(x).explained_variance_ratio_
        labels = AgglomerativeClustering(n_clusters=3, linkage="ward").fit_predict(x)
        sizes = sorted(int(n) for n in np.bincount(labels))
        table = np.array([[int(((labels == c) & (raw.target == t)).sum()) for t in range(3)] for c in range(3)])
        print(name, raw.data.shape, "PCA ratio", [round(float(r), 6) for r in ratio[:4]], "ward sizes", sizes,
              "in the cluster of their own class", int(table.max(0).sum()), table.tolist())
    text = json.dumps(out, separators=(",", ":"), ensure_ascii=False).replace("],[", "],\n[")
    OUT.write_text(text + "\n", encoding="utf-8", newline="\n")
    print(OUT, f"{OUT.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
