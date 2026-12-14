"""21R: the comparison script ml/mastery/train.py, on a few hand-written rows. They test the code, not a model: no
result of these tests says anything about how well a model predicts. The real data is not in the repository."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pd = pytest.importorskip("pandas")

from app.mastery import bkt, features, model  # noqa: E402
from app.practice import irt  # noqa: E402

SCRIPT = Path(__file__).resolve().parents[2] / "ml" / "mastery" / "train.py"


@pytest.fixture(scope="module")
def tr():
    spec = importlib.util.spec_from_file_location("mastery_train", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    sys.modules["mastery_train"] = module
    spec.loader.exec_module(module)
    yield module
    sys.modules.pop("mastery_train", None)


def frame(rows: list[tuple]) -> pd.DataFrame:
    return pd.DataFrame(rows, columns=["order_id", "user_id", "problem_id", "correct", "original", "skill_id",
                                       "answer_type"])


ROWS = [(3, "ann", 13, 1, 1, 7, "algebra"), (1, "ann", 11, 0, 1, 7, "algebra"), (2, "ann", 12, 1, 1, 8, "choose_1"),
        (4, "ann", 14, 1, 1, 7, "choose_1"), (5, "ann", 15, 0, 1, 8, "algebra"),
        (6, "bob", 11, 1, 1, 7, "algebra"), (7, "bob", 13, 0, 1, 7, "algebra")]


def test_only_first_real_answers_are_kept_once_and_in_order(tr, monkeypatch) -> None:
    monkeypatch.setattr(tr, "MIN_PER_STUDENT", 2)
    extra = [(4, "ann", 14, 1, 1, 9, "choose_1"),  # the same answer listed again for a second skill
             (8, "ann", 11, 1, 1, 7, "algebra"),   # a second try at a problem
             (9, "bob", 21, 1, 0, 7, "algebra"),   # a scaffolding step
             (10, "bob", 22, 1, 1, None, "algebra"), (11, "cy", 11, 1, 1, 7, "algebra")]  # no skill; one answer only
    got = tr.clean(frame(ROWS + extra))
    assert got["order_id"].tolist() == [1, 2, 3, 4, 5, 6, 7]
    assert got.loc[got["order_id"] == 4, "skill_id"].tolist() == [7]


def test_a_student_is_in_one_part_only(tr) -> None:
    parts = tr.split_students(np.arange(200).repeat(3))
    assert [len(parts[k]) for k in ("train", "val", "test")] == [140, 30, 30]
    assert not parts["train"] & parts["val"] and not parts["test"] & (parts["train"] | parts["val"])
    assert parts == tr.split_students(np.arange(200).repeat(3))  # the same split every time


def test_difficulty_is_a_level_and_comes_from_training_answers(tr) -> None:
    answers = [(i, f"u{i}", 1, 1, 1, 7, "algebra") for i in range(20)]
    answers += [(50 + i, f"u{i}", 2, 0, 1, 7, "algebra") for i in range(20)]
    by_problem, unknown = tr.difficulties(frame(answers))
    levels = irt.params()["level_difficulty"]
    assert by_problem == {1: levels["easy"], 2: levels["advanced"]} and unknown in levels.values()


def test_a_row_never_sees_its_own_or_a_later_answer(tr) -> None:
    rows = tr.rows_of(frame(sorted(ROWS)), {}, 0.1)
    assert [(len(r.answers), r.at, r.right) for r in rows] == [(3, 1, 1.0), (3, 2, 1.0), (2, 1, 0.0), (2, 1, 0.0)]
    first, second, other_skill, bob = rows
    assert first.overall == (2, 0.5) and second.overall == (3, pytest.approx(2 / 3)) and bob.overall == (1, 1.0)
    assert [a.score for a in second.history] == [0.0, 1.0] and second.target.chance == 0.25
    assert other_skill.history[0].chance == 0.25 and other_skill.target.score == 0.0

    def flip(*orders: int) -> list:
        return tr.rows_of(frame([(*r[:3], 1 - r[3], *r[4:]) if r[0] in orders else r for r in sorted(ROWS)]), {}, 0.1)

    changed = flip(5, 7)  # the last answer of each student: no row may notice, only the outcomes change
    assert np.array_equal(tr.table(rows), tr.table(changed))
    assert tr.outcomes(rows).tolist() == [1, 1, 0, 0] and tr.outcomes(changed).tolist() == [1, 1, 1, 1]
    for (a, n, e, _), (b, m, f, _) in zip(tr.batches(rows, 4), tr.batches(changed, 4), strict=True):
        assert (n == m).all() and (e == f).all()
        assert all((a[i, : n[i]] == b[i, : n[i]]).all() for i in range(len(n)))
    mid = flip(4)  # answer 4 is the outcome of the second row and an earlier answer for the third
    assert np.array_equal(tr.table(rows[:2]), tr.table(mid[:2])) and not np.array_equal(
        tr.table(rows[2:3]), tr.table(mid[2:3]))


def test_training_and_serving_use_the_same_code(tr) -> None:
    row = tr.rows_of(frame(sorted(ROWS)), {}, 0.1)[1]
    assert tr.table([row])[0].tolist() == pytest.approx(features.row(row.history, row.target, row.overall), abs=1e-6)
    p = bkt.Params(**bkt.PUBLISHED)
    assert tr.bkt_chances([row], p)[0] == pytest.approx(
        bkt.chance_right(bkt.trace(row.history, p)[-1], row.target.difficulty, row.target.chance, p))
    steps, length, _, _ = next(tr.batches([row], 1))
    assert steps[0, : length[0]].tolist() == [pytest.approx(s, abs=1e-6) for s in features.steps(row.history)]


def test_scores_and_calibration_by_hand(tr) -> None:
    y, p = np.array([1.0, 0.0, 1.0, 1.0]), np.array([0.8, 0.2, 0.8, 0.2])
    assert tr.log_loss(y, p) == pytest.approx(-(3 * np.log(0.8) + np.log(0.2)) / 4)
    error, table = tr.ece(y, p)
    assert error == pytest.approx(0.5 * 0.2 + 0.5 * 0.3)
    assert table == [{"said": 0.2, "right": 0.5, "answers": 2}, {"said": 0.8, "right": 1.0, "answers": 2}]
    cal = tr.calibrate(np.array([0, 0, 1, 1.0]), np.array([0.1, 0.2, 0.3, 0.4]))
    assert tr.apply(cal, np.array([0.0, 0.15, 0.35])).tolist() == pytest.approx([0.01, 0.01, 0.99])


def test_fitted_bkt_is_never_worse_than_the_published_start_in_training(tr) -> None:
    rng = np.random.default_rng(1)
    data = tr.rows_of(frame([(n, f"u{n % 20}", n, int(rng.random() < 0.9), 1, n % 2, "algebra") for n in range(400)]),
                      {}, 0.0)
    fitted, curve = tr.fit_bkt(data[:250], data[250:])
    start = tr.log_loss(tr.outcomes(data[:250]), tr.bkt_chances(data[:250], bkt.Params(**bkt.PUBLISHED)))
    losses = [c["train_log_loss"] for c in curve]
    assert len(curve) >= 5 and losses == sorted(losses, reverse=True) and losses[-1] < start
    assert 0 < fitted.slip + fitted.guess < 0.9


def test_a_model_ships_only_when_it_beats_bkt_on_the_test_students(tr) -> None:
    val = {"xgboost": 0.50, "lstm": 0.49}
    test = {"bkt_published": {"log_loss": 0.56, "auc": 0.70}, "bkt_fitted": {"log_loss": 0.54, "auc": 0.71},
            "xgboost": {"log_loss": 0.50, "auc": 0.80}, "lstm": {"log_loss": 0.55, "auc": 0.75}}
    assert tr.choose(val, test)["ships"] == "bkt_fitted"  # validation picked the LSTM: the test cannot swap it
    assert tr.choose({**val, "xgboost": 0.48}, test)["ships"] == "xgboost"
    test["bkt_fitted"] = {"log_loss": 0.57, "auc": 0.72}
    test["lstm"] = {"log_loss": 0.55, "auc": 0.69}  # better loss, worse order: not better
    assert tr.choose(val, test)["ships"] == "bkt_published"


def test_without_the_data_nothing_is_trained_or_written(tr, monkeypatch, tmp_path, capsys) -> None:
    monkeypatch.setattr(tr, "DATA", tmp_path / "missing.csv")
    monkeypatch.setattr(tr, "REPORT", tmp_path / "report.json")
    assert tr.main() == 2
    assert "Data file missing" in capsys.readouterr().out and not (tmp_path / "report.json").exists()


@pytest.mark.parametrize("kind", ["xgboost", "lstm"])
def test_an_exported_model_is_read_back_by_the_app(tr, monkeypatch, tmp_path, kind) -> None:
    """The whole path with tiny made-up rows: train, export, load in the app, the same chance comes out."""
    rng = np.random.default_rng(0)
    rows = [(n, f"u{n % 12}", n, int(rng.random() < 0.6), 1, n % 3, "algebra") for n in range(240)]
    data = tr.rows_of(frame(rows), {}, 0.0)
    monkeypatch.setattr(tr, "XGB_GRID", tr.XGB_GRID[:1])
    monkeypatch.setattr(tr, "XGB_ROUNDS", 5)
    monkeypatch.setattr(model, "directory", lambda: tmp_path)
    booster = net = None
    if kind == "xgboost":
        booster, curve, _ = tr.fit_xgboost(data[:150], data[150:])
        raw = tr.xgb_chances(booster, data[150:])
    else:
        net, curve, _ = tr.fit_lstm(data[:150], data[150:], epochs=5)
        raw = tr.lstm_chances(net, data[150:])
    assert len(curve) == 5 and all(np.isfinite(c["val_log_loss"]) for c in curve)
    cal = {kind: {"x": [0.0, 1.0], "y": [0.0, 1.0]}}
    assert tr.export(kind, bkt.Params(**bkt.PUBLISHED), booster, net, cal, "test") == [str(tmp_path)]
    model.shipped.cache_clear()
    try:
        loaded = model.shipped()
        r = data[150]
        assert loaded is not None and loaded.next_right(r.history, r.target, r.overall) == pytest.approx(raw[0], abs=1e-4)
        known, source = model.known(r.history)
        assert 0 <= known <= 1 and source == "test"
    finally:
        model.shipped.cache_clear()
