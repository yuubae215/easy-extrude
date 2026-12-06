"""UR 系の順運動学 + 解析解 IK のテスト (ADR-127)。

## なぜ round-trip が中心なのか

IK は多対一の写像なので `IK(FK(q)) == q` は**成り立たない** (同じ姿勢へ最大 8 通りの
関節配置で到達する)。求めてよい同一性は商の上の fixpoint — つまり
**`FK(IK(T)) == T` が全解について成り立つこと**であり、これは原則 #28
(Mutual = Round-Trip Up to Normal Form) がまさに名指ししている形である。

加えて「全解が目標に一致する」だけでは*不足*も見逃す (1 解しか返さなくても緑になる)。
そこで**元の q が解集合に含まれること**も別に問う — 健全性と完全性の両方を焼く。
"""

import json
import math
import pathlib
import random

import pytest

from easy_extrude_core.engine.types import GraspCandidate, Pose, Quaternion, Robot, Vec3
from easy_extrude_core.engine.ur_kinematics import (
    UrDhParameters,
    forward_kinematics,
    forward_kinematics_chain,
    inverse_kinematics,
    within_joint_limits,
)
from easy_extrude_core.engine.ur_solver import (
    KINEMATICS_KIND_UNIVERSAL_ROBOTS,
    UniversalRobotsIkSolver,
    flange_target,
    ik_solver_from_declaration,
)

# UR5e の公表寸法。`public/robot/skeleton_arm.urdf` のヘッダが同じ 6 数を宣言して
# おり、フロントの骨格はこの値でリンク原点を並べている (ADR-088)。同じ数が 2 箇所に
# 在ることは ADR-127 が「検査つきの冗長」として引き受けた点。
UR5E = UrDhParameters(
    d1=0.1625, a2=-0.425, a3=-0.3922, d4=0.1333, d5=0.0997, d6=0.0996
)


def _max_abs_diff(a, b) -> float:
    return max(abs(x - y) for x, y in zip(a, b))


def _angles_equal(a, b, tol=1e-6) -> bool:
    """2π 差を同一視した角の一致 (関節は回りきるので周期を無視できない)。"""
    return all(
        abs(((x - y + math.pi) % (2 * math.pi)) - math.pi) < tol for x, y in zip(a, b)
    )


# --- 順運動学 ----------------------------------------------------------------


def test_forward_kinematics_at_zero_is_the_documented_home_pose():
    """全関節 0 のフランジ位置が DH から手計算できる値に一致する。

    IK の物差しになる FK 自身が正しいことを、IK と独立に固定する
    (両方が同じ間違いをしていると round-trip は緑を出す)。
    """
    t = forward_kinematics(UR5E, (0.0,) * 6)
    # 全関節 0 では 2/3 リンクが x 方向へ伸び、d4/d6 が y、d1/d5 が z に効く。
    assert t[3] == pytest.approx(UR5E.a2 + UR5E.a3, abs=1e-12)
    assert t[7] == pytest.approx(-UR5E.d4 - UR5E.d6, abs=1e-12)
    assert t[11] == pytest.approx(UR5E.d1 - UR5E.d5, abs=1e-12)


def test_forward_kinematics_rejects_wrong_joint_count():
    with pytest.raises(ValueError):
        forward_kinematics(UR5E, (0.0, 0.0, 0.0))


# --- 解析解 IK ---------------------------------------------------------------


def test_every_solution_reaches_the_requested_pose():
    """健全性: 返ってきた解はすべて目標姿勢に一致する (FK(IK(T)) == T)。"""
    rng = random.Random(20260814)
    worst = 0.0
    checked = 0
    for _ in range(200):
        q = tuple(rng.uniform(-2.8, 2.8) for _ in range(6))
        target = forward_kinematics(UR5E, q)
        for solution in inverse_kinematics(UR5E, target):
            worst = max(worst, _max_abs_diff(forward_kinematics(UR5E, solution), target))
            checked += 1
    assert checked > 0, "1 解も検証していない — 空の照合は緑に見えるが検査ではない"
    # 解析解なので機械精度。反復解法の許容差ではない。
    assert worst < 1e-9, f"FK(IK(T)) が目標からずれた: {worst}"


def test_the_original_configuration_is_among_the_solutions():
    """完全性: 元の関節配置が解集合に含まれる。

    健全性だけでは「1 解しか返さない実装」も緑になる。解を*取りこぼしていない*ことは
    別の主張なので別に問う。
    """
    rng = random.Random(7)
    for _ in range(200):
        q = tuple(rng.uniform(-2.8, 2.8) for _ in range(6))
        solutions = inverse_kinematics(UR5E, forward_kinematics(UR5E, q))
        assert any(_angles_equal(s, q) for s in solutions), f"元の配置が消えた: {q}"


def test_a_generic_pose_has_eight_solutions():
    """一般姿勢では 8 解 (肩の左右 x 肘の上下 x 手首の反転 = 2^3)。"""
    q = (0.3, -0.9, 1.2, -0.5, 1.1, 0.4)
    assert len(inverse_kinematics(UR5E, forward_kinematics(UR5E, q))) == 8


def test_unreachable_pose_yields_no_solutions():
    """届かない姿勢では空。**空は「解が無い」であって「解けなかった」ではない** —
    解析解に収束失敗という状態は存在しない。"""
    far = (
        1.0, 0.0, 0.0, 5.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.3,
        0.0, 0.0, 0.0, 1.0,
    )
    assert inverse_kinematics(UR5E, far) == ()


def test_solution_order_is_deterministic():
    """同じ入力に同じ順序。上位が代表解を選ぶときの再現性の前提。"""
    target = forward_kinematics(UR5E, (0.2, -0.8, 1.0, -0.3, 0.7, 0.1))
    assert inverse_kinematics(UR5E, target) == inverse_kinematics(UR5E, target)


# --- 関節限界 ----------------------------------------------------------------


def test_undeclared_joint_limits_are_not_checked_rather_than_infinite():
    """限界の不在は「無い」ではなく「問うていない」(原則 #31)。"""
    assert within_joint_limits((0.0,) * 6, None) is True
    assert within_joint_limits((10.0,) * 6, None) is True  # 検査していないので通る
    limits = tuple((-1.0, 1.0) for _ in range(6))
    assert within_joint_limits((0.5,) * 6, limits) is True
    assert within_joint_limits((2.0,) * 6, limits) is False


def test_joint_limit_pairs_must_match_the_joint_count():
    with pytest.raises(ValueError):
        within_joint_limits((0.0,) * 6, tuple((-1.0, 1.0) for _ in range(3)))


# --- ソルバ層 (候補 -> フランジ姿勢 -> 代表解) --------------------------------


def _candidate(position: Vec3, approach: Vec3, roll: float = 0.0) -> GraspCandidate:
    a = approach.normalized()
    return GraspCandidate(
        pose=Pose(position=position, approach=a, roll=roll),
        pre_grasp=position - a.scaled(0.1),
        surface_normal=a.scaled(-1.0),
    )


def test_solver_returns_joints_that_place_the_flange_on_the_candidate():
    """代表解を FK に通すと、候補が要求したフランジ姿勢に戻る。

    ここが「gauge の宣言」を焼いている箇所でもある — `flange_target` の規約
    (フランジ +Z = approach) を変えれば、この検査が落ちる。
    """
    solver = UniversalRobotsIkSolver(dh=UR5E)
    robot = Robot(base=Vec3(0, 0, 0), reach_min=0.0, reach_max=10.0)
    candidate = _candidate(Vec3(0.4, 0.1, 0.3), Vec3(0, 0, -1))

    solution = solver.solve(candidate, robot)
    assert solution is not None
    assert _max_abs_diff(
        solver.flange_pose_of(solution.joints), flange_target(candidate)
    ) < 1e-9


def test_solver_accounts_for_the_robot_base_offset():
    """ベースを動かすと、同じワールド姿勢は別の関節値で解かれる。

    ベース並進を無視していると、原点に据えたときだけ正しく見える (ADR-090 の
    「原点に立つ幽霊ロボット」と同じ形の見落とし)。
    """
    solver = UniversalRobotsIkSolver(dh=UR5E)
    candidate = _candidate(Vec3(0.4, 0.1, 0.3), Vec3(0, 0, -1))
    at_origin = solver.solve(candidate, Robot(base=Vec3(0, 0, 0), reach_min=0, reach_max=10))
    moved = solver.solve(candidate, Robot(base=Vec3(0.2, 0, 0), reach_min=0, reach_max=10))
    assert at_origin is not None and moved is not None
    assert not _angles_equal(at_origin.joints, moved.joints)


def test_solver_returns_none_when_limits_exclude_every_solution():
    """解は在るが宣言された限界の外 — 「解けない」として返す。"""
    solver = UniversalRobotsIkSolver(
        dh=UR5E, joint_limits=tuple((-0.01, 0.01) for _ in range(6))
    )
    robot = Robot(base=Vec3(0, 0, 0), reach_min=0.0, reach_max=10.0)
    assert solver.solve(_candidate(Vec3(0.4, 0.1, 0.3), Vec3(0, 0, -1)), robot) is None


def test_solver_is_deterministic_for_the_same_request():
    solver = UniversalRobotsIkSolver(dh=UR5E)
    robot = Robot(base=Vec3(0, 0, 0), reach_min=0.0, reach_max=10.0)
    candidate = _candidate(Vec3(0.35, -0.2, 0.4), Vec3(0, 0, -1), roll=0.5)
    first = solver.solve(candidate, robot)
    second = solver.solve(candidate, robot)
    assert first is not None and first.joints == second.joints


# --- 宣言の読み取り ----------------------------------------------------------


def _declaration(**kinematics) -> dict:
    return {"robot": {"base": [0, 0, 0], "kinematics": kinematics}}


_DH_WIRE = {"d1": 0.1625, "a2": -0.425, "a3": -0.3922, "d4": 0.1333, "d5": 0.0997, "d6": 0.0996}


def test_no_kinematics_declared_means_the_naive_judgement_stays():
    """宣言が無ければ None = 素朴判定のまま。宣言した瞬間にだけ挙動が変わる。"""
    assert ik_solver_from_declaration({"robot": {"base": [0, 0, 0]}}) is None
    assert ik_solver_from_declaration({}) is None


def test_declared_universal_robots_builds_the_analytic_solver():
    solver = ik_solver_from_declaration(
        _declaration(kind=KINEMATICS_KIND_UNIVERSAL_ROBOTS, dh=_DH_WIRE)
    )
    assert isinstance(solver, UniversalRobotsIkSolver)
    assert solver.dh == UR5E
    assert solver.joint_limits is None  # 未宣言は None のまま (既定を発明しない)


def test_declared_joint_limits_are_carried_through():
    solver = ik_solver_from_declaration(
        _declaration(
            kind=KINEMATICS_KIND_UNIVERSAL_ROBOTS,
            dh=_DH_WIRE,
            jointLimits=[{"min": -3.14, "max": 3.14} for _ in range(6)],
        )
    )
    assert solver is not None and solver.joint_limits is not None
    assert len(solver.joint_limits) == 6


def test_an_unknown_kinematics_kind_throws_rather_than_falling_back():
    """未宣言の種別で throw する — fall-through は「宣言された既定」と
    「誰も考えなかった種」を区別不能にする (原則 #31)。"""
    with pytest.raises(ValueError, match="未宣言の運動学種別"):
        ik_solver_from_declaration(_declaration(kind="scara", dh=_DH_WIRE))


def test_a_missing_dh_length_throws_rather_than_defaulting():
    """欠けた寸法を既定で埋めると**別のアーム**を解くことになり、
    その答えは正しい答えと見分けがつかない。"""
    partial = dict(_DH_WIRE)
    del partial["a3"]
    with pytest.raises(ValueError, match="6 つの長さ"):
        ik_solver_from_declaration(
            _declaration(kind=KINEMATICS_KIND_UNIVERSAL_ROBOTS, dh=partial)
        )


def test_the_declaration_actually_reaches_the_search_pipeline():
    """宣言が探索の答えを変える — 配線が繋がっていることを端から端で焼く。

    ソルバ単体が正しくても `search()` が読んでいなければ何も起きない。ADR-116 の
    「主経路が死んでいても計数は緑」と同じ形を避けるため、経路そのものを走らせる。
    """
    from easy_extrude_core.contract import GraspSearchDeclaration, GraspSearchRequest
    from easy_extrude_core.engine import search

    samples = [
        {"point": [0.4, 0.0, 0.3], "normal": [0.0, 0.0, 1.0]},
        {"point": [0.45, 0.05, 0.3], "normal": [0.0, 0.0, 1.0]},
    ]
    base = {
        "robot": {"base": [0.0, 0.0, 0.0]},
        "target": {"surfaceSamples": samples},
        "objectiveWeights": {"grasp_stability": 1.0},
        "topN": 5,
    }

    def run(declaration: dict):
        return search(
            GraspSearchRequest(
                layout_version="layout/1.0",
                grasp_search=GraspSearchDeclaration.model_validate(declaration),
            )
        )

    naive = run(base)
    # 関節限界を「どこも動かせない」に宣言すれば、解析解ソルバは全候補を IK で落とす。
    # 素朴判定にはそもそも関節という概念が無いので、この差は解析解が効いた証拠になる。
    frozen = dict(base)
    frozen["robot"] = dict(base["robot"]) | {
        "kinematics": {
            "kind": KINEMATICS_KIND_UNIVERSAL_ROBOTS,
            "dh": _DH_WIRE,
            "jointLimits": [{"min": -0.001, "max": 0.001} for _ in range(6)],
        }
    }
    constrained = run(frozen)

    assert naive.candidates, "素朴判定では候補が出る前提の fixture"
    assert not constrained.candidates, "宣言した関節限界が探索に効いていない"
    ik = next(v for v in constrained.diagnostics.stages if v.stage == "ik")
    assert ik.rejected > 0, "棄却が IK 段で数えられていない"


def test_wrong_number_of_joint_limit_pairs_throws():
    with pytest.raises(ValueError, match="6 対"):
        ik_solver_from_declaration(
            _declaration(
                kind=KINEMATICS_KIND_UNIVERSAL_ROBOTS,
                dh=_DH_WIRE,
                jointLimits=[{"min": -1.0, "max": 1.0}],
            )
        )


# ── 据付姿勢 (ADR-129 D2) ─────────────────────────────────────────────────────


def test_undeclared_base_orientation_changes_nothing():
    """宣言が無ければ 1 ビットも変わらない (ADR-084 §3 / ADR-127 D3 の規律)。

    対で書くのが要点 — 「宣言すると変わる」だけを焼くと、*常に*変わる実装
    (未宣言のときも何かを回している) が緑を出す。
    """
    solver = UniversalRobotsIkSolver(dh=UR5E)
    cand = _candidate(Vec3(0.4, 0.1, 0.3), Vec3(0.0, 0.0, -1.0))
    upright = Robot(base=Vec3(0.0, 0.0, 0.0), reach_min=0.0, reach_max=float("inf"))
    stated_identity = Robot(
        base=Vec3(0.0, 0.0, 0.0), reach_min=0.0, reach_max=float("inf"),
        base_orientation=Quaternion(0.0, 0.0, 0.0, 1.0),
    )
    assert solver.solve(cand, upright) == solver.solve(cand, stated_identity)


def test_a_declared_base_orientation_changes_the_solution():
    """傾けて据え付けたと宣言すると、同じ目標に対する解が変わる。"""
    solver = UniversalRobotsIkSolver(dh=UR5E)
    cand = _candidate(Vec3(0.4, 0.1, 0.3), Vec3(0.0, 0.0, -1.0))
    upright = Robot(base=Vec3(0.0, 0.0, 0.0), reach_min=0.0, reach_max=float("inf"))
    # +Z まわり 90 度 — ベースを 1/4 回転させて据え付けた宣言。
    half = math.sqrt(0.5)
    tilted = Robot(
        base=Vec3(0.0, 0.0, 0.0), reach_min=0.0, reach_max=float("inf"),
        base_orientation=Quaternion(0.0, 0.0, half, half),
    )
    a = solver.solve(cand, upright)
    b = solver.solve(cand, tilted)
    assert a is not None and b is not None
    assert a.joints != b.joints, "据付姿勢を宣言したのに解が変わらない — 逆回転が効いていない"


def test_a_degenerate_base_orientation_throws_rather_than_falling_back():
    """壊れた四元数は恒等へ落とさず throw (ADR-127 D3 と同型)。

    無言の格下げは「宣言したのに無視された」であり、しかも応答は候補 0 件という
    *正しい形*で返るので最も気づきにくい嘘になる。
    """
    solver = UniversalRobotsIkSolver(dh=UR5E)
    cand = _candidate(Vec3(0.4, 0.1, 0.3), Vec3(0.0, 0.0, -1.0))
    broken = Robot(
        base=Vec3(0.0, 0.0, 0.0), reach_min=0.0, reach_max=float("inf"),
        base_orientation=Quaternion(0.0, 0.0, 0.0, 0.0),
    )
    with pytest.raises(ValueError, match="baseOrientation"):
        solver.solve(cand, broken)


def test_base_orientation_reaches_the_pipeline_from_the_wire():
    """ワイヤの `baseOrientation` が実際に Robot まで届いている (配線を端から端で)。"""
    from easy_extrude_core.engine.pipeline import problem_from_declaration
    from easy_extrude_core.contract import GraspSearchDeclaration

    half = math.sqrt(0.5)
    decl = GraspSearchDeclaration.model_validate({
        "robot": {"base": [0.0, 0.0, 0.0], "baseOrientation": [0.0, 0.0, half, half]},
        "target": {"surfaceSamples": []},
        "objectiveWeights": {"grasp_stability": 1.0},
    })
    problem = problem_from_declaration(decl)
    assert problem.robot.base_orientation == Quaternion(0.0, 0.0, half, half)

    # 負の対照: 宣言しなければ None のまま (既定を発明しない — 原則 #31)。
    silent = GraspSearchDeclaration.model_validate({
        "robot": {"base": [0.0, 0.0, 0.0]},
        "target": {"surfaceSamples": []},
        "objectiveWeights": {"grasp_stability": 1.0},
    })
    assert problem_from_declaration(silent).robot.base_orientation is None


# --- ADR-135: 代表解は捨てられずに契約出力まで生き残る -------------------------


def _reachable_declaration(with_kinematics: bool) -> dict:
    """UR5e が実際に届く表面サンプルの宣言。`with_kinematics` で解析解の有無を切る。"""
    decl = {
        "robot": {"base": [0.0, 0.0, 0.0]},
        "target": {
            "surfaceSamples": [
                {"point": [0.4, 0.0, 0.3], "normal": [0.0, 0.0, 1.0]},
                {"point": [0.45, 0.05, 0.3], "normal": [0.0, 0.0, 1.0]},
            ]
        },
        "objectiveWeights": {"grasp_stability": 1.0},
        "topN": 5,
    }
    if with_kinematics:
        decl["robot"] = dict(decl["robot"]) | {
            "kinematics": {"kind": KINEMATICS_KIND_UNIVERSAL_ROBOTS, "dh": _DH_WIRE}
        }
    return decl


def _run_search(declaration: dict):
    from easy_extrude_core.contract import GraspSearchDeclaration, GraspSearchRequest
    from easy_extrude_core.engine import search

    return search(
        GraspSearchRequest(
            layout_version="layout/1.0",
            grasp_search=GraspSearchDeclaration.model_validate(declaration),
        )
    )


def test_declared_kinematics_carries_the_joints_to_the_contract_boundary():
    """ADR-135 D2: 解析解の代表解が `reachSolution.kind="solved"` として応答に載る。

    これが落ちるのは「計算はしたが契約に出る前に捨てられた」= ADR-135 が直した
    まさにその欠陥の再発。
    """
    resp = _run_search(_reachable_declaration(with_kinematics=True))
    assert resp.candidates, "解析解で候補が出る前提の fixture"
    for c in resp.candidates:
        assert c.score.reach_solution.kind == "solved"
        assert len(c.score.reach_solution.joints) == 6


def test_undeclared_kinematics_says_so_instead_of_shipping_placeholder_joints():
    """宣言が無ければ `undeclared`。素朴ソルバの占位値 (1 個の角度) を
    `solved` として載せてはならない — 描けば**誰も決めていない腕**になる。"""
    resp = _run_search(_reachable_declaration(with_kinematics=False))
    assert resp.candidates, "素朴判定で候補が出る前提の fixture"
    for c in resp.candidates:
        assert c.score.reach_solution.kind == "undeclared"
        # 枝に joints という欄自体が無いこと (占位値の漏れ口を塞ぐ)。
        assert not hasattr(c.score.reach_solution, "joints")
        # 到達可否は従来どおり bool が運ぶ — union は到達可否を判別していない。
        assert c.score.reach_solution is not None  # IK の段を通った (v13 — 真偽値は持たない)


def test_carried_joints_survive_an_fk_round_trip_to_the_candidate_pose():
    """運んだ関節値を FK に通すと、その候補が要求したフランジ姿勢へ戻る。

    ADR-127 実装時の教訓の再演: 肘の平面を x-z で解いた誤りは桁も符号も妥当で、
    **値を見ても気づけなかった**。捕まえたのは FK 往復で、かつ FK 自身を DH から
    独立に固定していたから。ここで往復させるのは「ソルバの出力」ではなく
    **契約に載った値**である — 運ぶ途中で並べ替え・単位変換・別候補との取り違えが
    起きても、ソルバ単体の往復テストは緑のままそれを見逃す。
    """
    from easy_extrude_core.engine import pose_from_payload

    resp = _run_search(_reachable_declaration(with_kinematics=True))
    solver = UniversalRobotsIkSolver(dh=UR5E)
    assert resp.candidates

    for c in resp.candidates:
        joints = c.score.reach_solution.joints
        pose = pose_from_payload(c.pose)
        # 契約の pose から候補を組み直し、その要求フランジ姿勢と FK を突き合わせる。
        candidate = GraspCandidate(
            pose=pose,
            pre_grasp=pose.position - pose.approach.scaled(0.1),
            surface_normal=pose.approach.scaled(-1.0),
        )
        assert _max_abs_diff(
            solver.flange_pose_of(joints), flange_target(candidate)
        ) < 1e-9, "契約に載った関節値が、その候補の姿勢へ戻らない"


def test_the_joints_belong_to_their_own_candidate_not_to_rank_one():
    """候補ごとに**別の**解が載る。

    「1 位の解を全候補にコピーする」バグは、往復テストを 1 位だけで書くと通る
    (1 位は必ず自分と整合する)。個数ではなく**相異なること**を問う。
    """
    resp = _run_search(_reachable_declaration(with_kinematics=True))
    solved = [tuple(c.score.reach_solution.joints) for c in resp.candidates]
    assert len(solved) >= 2, "2 候補以上出る前提の fixture"
    assert len(set(solved)) > 1, "全候補が同じ関節値 — 解が候補ごとに運ばれていない"


#: 不変量を問うための配置サンプル。固定の seed で並べるのは、落ちた日に同じ配置を
#: そのまま再現できるようにするため (乱数で緑になったり赤になったりさせない)。
_SAMPLE_JOINTS = tuple(
    tuple(random.Random(1145 + k).uniform(-math.pi, math.pi) for _ in range(6))
    for k in range(24)
) + ((0.0,) * 6, (math.pi,) * 6, (math.pi / 2, 0.0, 0.0, 0.0, 0.0, 0.0))


# --- FK チェーン (ADR-145 D1) -------------------------------------------------
#
# 中間関節原点の期待値は **DH のコードを走らせずに手で積んだ**値 (ADR-127 の教訓:
# 肘の 2 リンク問題を誤った平面で解いても桁と符号は妥当に見えるので、値を眺めても
# 気づけない。捕まえたのは FK 往復で、かつ FK 自身を DH から独立に固定していたから)。
#
# 全関節 0 での手計算 (standard DH, α = [π/2,0,0,π/2,−π/2,0]):
#   O0 = (0,0,0)                      ベース原点
#   O1 = (0, 0, d1)                   Tz(d1) のみ
#   O2 = O1 + a2·x1,  x1 = (1,0,0)    -> (a2, 0, d1)
#   O3 = O2 + a3·x2,  x2 = (1,0,0)    -> (a2+a3, 0, d1)
#   O4 = O3 + d4·z3,  z3 = (0,−1,0)   -> (a2+a3, −d4, d1)
#   O5 = O4 + d5·z4,  z4 = (0,0,−1)   -> (a2+a3, −d4, d1−d5)
#   O6 = O5 + d6·z5,  z5 = (0,−1,0)   -> (a2+a3, −d4−d6, d1−d5)
_HAND_COMPUTED_ORIGINS_AT_ZERO = (
    (0.0, 0.0, 0.0),
    (0.0, 0.0, 0.1625),
    (-0.425, 0.0, 0.1625),
    (-0.425 - 0.3922, 0.0, 0.1625),
    (-0.425 - 0.3922, -0.1333, 0.1625),
    (-0.425 - 0.3922, -0.1333, 0.1625 - 0.0997),
    (-0.425 - 0.3922, -0.1333 - 0.0996, 0.1625 - 0.0997),
)


def _origin(m):
    return (m[3], m[7], m[11])


def test_chain_origins_at_zero_match_the_hand_computed_values():
    chain = forward_kinematics_chain(UR5E, (0.0,) * 6)
    assert len(chain) == 7  # ベース原点 + 6 関節
    for i, (got, want) in enumerate(zip(chain, _HAND_COMPUTED_ORIGINS_AT_ZERO)):
        assert _origin(got) == pytest.approx(want, abs=1e-12), f"関節 {i} の原点"


def test_chain_first_element_is_the_identity_base_frame():
    """要素 0 はベース原点 (恒等)。線分の起点がここに在ることが腕の連結の前提。"""
    chain = forward_kinematics_chain(UR5E, (0.3, -0.4, 0.5, -0.6, 0.7, -0.8))
    assert chain[0] == pytest.approx(
        (1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0),
        abs=1e-15,
    )


def test_chain_last_element_is_exactly_forward_kinematics():
    """`forward_kinematics` はこのチェーンの最終要素 — 計算の源は 1 つ (§1.1)。

    独立実装のままにしていたら、途中段と最終段が別々にずれても両方「もっともらしい」
    値を出す。ラッパにしたことをここで焼く。
    """
    for q in ((0.0,) * 6, (0.2, -0.8, 1.0, -0.3, 0.7, 0.1), (1.1,) * 6):
        assert forward_kinematics_chain(UR5E, q)[-1] == pytest.approx(
            forward_kinematics(UR5E, q), abs=1e-15
        )


def test_chain_preserves_the_declared_link_lengths_in_every_configuration():
    """隣り合う原点の距離は DH の長さそのもの — 姿勢に依らない剛体の不変量。

    値の表 (上) は 1 配置しか固定しないので、**他の配置では何も主張していない**。
    こちらは全配置で成り立つ量を問うので、累積積の順序を取り違えた実装を落とす。
    """
    expected = (
        UR5E.d1, abs(UR5E.a2), abs(UR5E.a3), UR5E.d4, UR5E.d5, UR5E.d6,
    )
    for q in _SAMPLE_JOINTS:
        chain = forward_kinematics_chain(UR5E, q)
        for i, want in enumerate(expected):
            a, b = _origin(chain[i]), _origin(chain[i + 1])
            got = math.dist(a, b)
            assert got == pytest.approx(want, abs=1e-12), f"リンク {i + 1} の長さ"


def test_first_link_origin_does_not_depend_on_any_joint():
    """ベース -> 関節 1 の区間は**どの配置でも同じ場所**に在る。

    `feasibility._JOINT_INDEPENDENT_LINKS` が干渉判定からこの 1 本を外す根拠が
    これ。「定数なので候補を区別できない」が成り立たなくなったら除外は見逃しに
    変わるので、除外の側ではなく**この不変量の側**を焼く。
    """
    for q in _SAMPLE_JOINTS:
        assert _origin(forward_kinematics_chain(UR5E, q)[1]) == pytest.approx(
            (0.0, 0.0, UR5E.d1), abs=1e-12
        )


def test_chain_rejects_wrong_joint_count():
    with pytest.raises(ValueError):
        forward_kinematics_chain(UR5E, (0.0, 0.0, 0.0))


# --- 言語をまたぐ導出の準拠 (ADR-146 D3) --------------------------------------
#
# 画面に出る腕は `public/robot/skeleton_arm.urdf` そのもので、front はそれを
# **四元数で**解く。`core/` はその URDF から**導出された** DH を**行列で**解く。
# 同じ腕についての同じ問いに、2 つの実装が別々に答えている。
#
# ADR-144 はこの形 (同じ計算の源が 2 つ) を §1.1 違反として UR 解析解の JS 移植を
# 却下した。ADR-146 はその禁止を「公知の閉形式は置いてよい、**ただし導出として**」へ
# 置き換えたが、置き換えた瞬間に §1.1 を守る仕事が人の注意へ移る。移したままに
# しないための機械がここ + `src/robotics/CrossLanguageDerivation.test.js` である。
#
# **両側が同じファイルの同じ数を読むこと**が要点 — 片側だけが読む数は対照にならず、
# 単なる回帰テストであって「2 つの実装が一致している」を一度も言わない。
# フィクスチャは生成物 (`node scripts/gen-cross-language-fk.mjs`)、源は URDF ただ 1 つ。

_REPO = pathlib.Path(__file__).resolve().parents[2]

# 機種ごとの FK フィクスチャ (ADR-179 S1)。パスは**字面で**書く — 登録簿
# (`CrossLanguageDerivation.test.js`) は消費者の本文を grep して「同じファイルを
# 読んでいる」を問う。
_FK_FIXTURES = {
    "ur5e": _REPO / "fixtures/cross-language/ur5e-forward-kinematics.json",
    "ur20": _REPO / "fixtures/cross-language/ur20-forward-kinematics.json",
}
_FK_FIXTURE = _FK_FIXTURES["ur5e"]
_ARMS = pytest.mark.parametrize("model", sorted(_FK_FIXTURES))


def _fk_fixture(model: str = "ur5e") -> dict:
    return json.loads(_FK_FIXTURES[model].read_text(encoding="utf-8"))


@_ARMS
def test_the_cross_language_fixture_is_present_and_declares_its_model(model):
    """フィクスチャの不在は「一致している」ではなく「問うていない」。

    ファイルが消えた日に下のテストが**静かに 0 件走る**のを防ぐ (原則 #31 —
    数えない不在は検査を素通りする)。
    """
    fixture = _fk_fixture(model)
    assert fixture["subject"] == f"{model}-forward-kinematics"
    assert len(fixture["cases"]) >= 12
    assert set(fixture["dh"]) == set(_DH_KEYS_FOR_FIXTURE)


_DH_KEYS_FOR_FIXTURE = ("d1", "a2", "a3", "d4", "d5", "d6")


@_ARMS
def test_dh_forward_kinematics_reproduces_the_urdf_derived_fixture(model):
    """URDF を四元数で解いた JS の答えを、導出された DH を行列で解いた core が再現する。

    この 2 つがずれた日に起きるのは表示の乱れではない: **探索が干渉ありと判定して
    棄却した腕と、画面に描かれている腕が別物になる** (ADR-145 の腕スイープは
    まさにこの DH から腕リンクを組む)。ADR-141 が「画面の腕と探索が解く腕を同じ
    1 台にする」と決めたことの、一段深いところでの同じ主張である。
    """
    fixture = _fk_fixture(model)
    dh = UrDhParameters(**{k: float(fixture["dh"][k]) for k in _DH_KEYS_FOR_FIXTURE})
    tolerance = float(fixture["tolerance"])
    worst = 0.0
    for case in fixture["cases"]:
        t = forward_kinematics(dh, tuple(float(v) for v in case["joints"]))
        for got, want in zip((t[3], t[7], t[11]), case["tcp"]):
            worst = max(worst, abs(got - want))
    assert worst <= tolerance, f"最大差 {worst} > 許容 {tolerance}"


@_ARMS
def test_the_chain_agrees_with_the_fixture_at_its_last_element(model):
    """ADR-145 の腕リンクを組むチェーンも、同じ数に着地する。

    腕スイープが使うのは `forward_kinematics_chain` であって
    `forward_kinematics` ではない。ラッパにした以上同じ値になるはずだが、
    **「はず」は主張なので問う** — ここが外れると、干渉判定が見る腕だけが
    画面の腕から静かにずれる。
    """
    fixture = _fk_fixture(model)
    dh = UrDhParameters(**{k: float(fixture["dh"][k]) for k in _DH_KEYS_FOR_FIXTURE})
    for case in fixture["cases"]:
        chain = forward_kinematics_chain(dh, tuple(float(v) for v in case["joints"]))
        assert _origin(chain[-1]) == pytest.approx(
            tuple(case["tcp"]), abs=float(fixture["tolerance"])
        )


# --- 逆運動学の導出準拠 (ADR-147 / ADR-146 D3) --------------------------------
#
# こちらは **core/ が源**である (FK のフィクスチャは URDF を解く JS が源だったのと
# 向きが逆 — それぞれの*源*が違う側に住んでいるため: FK の源は画面に出る URDF、
# IK の源は探索が解く core/)。したがってこのテストが問うのは「JS が再現できるか」
# ではなく、**生成器が今の core/ とずれていないか**である。
#
# フィクスチャが古いまま JS 側だけが緑になる状態を防ぐ: 生成器を走らせ忘れたまま
# core/ の IK を変えると、JS は「古い core/」に準拠したまま緑を出し続ける。

_IK_FIXTURES = {
    "ur5e": _REPO / "fixtures/cross-language/ur5e-inverse-kinematics.json",
    "ur20": _REPO / "fixtures/cross-language/ur20-inverse-kinematics.json",
}
_IK_FIXTURE = _IK_FIXTURES["ur5e"]


def _ik_fixture(model: str = "ur5e") -> dict:
    return json.loads(_IK_FIXTURES[model].read_text(encoding="utf-8"))


@_ARMS
def test_the_inverse_kinematics_fixture_is_present_and_exercises_all_branches(model):
    """フィクスチャの不在・退化は「一致している」ではなく「問うていない」。

    「最大 8 解」を主張するのに 1 解しか出ない姿勢ばかりなら、分岐を 1 本しか
    通らない実装でも緑になる。分岐の網羅を**数で宣言**しておく。
    """
    fixture = _ik_fixture(model)
    assert fixture["subject"] == f"{model}-inverse-kinematics"
    counts = [len(c["solutions"]) for c in fixture["cases"]]
    assert len(counts) >= 12
    assert 8 in counts, "8 解が出る姿勢が 1 つも無い"
    assert min(counts) >= 2, "解が 1 本以下の姿勢は分岐を問えない"


@_ARMS
def test_the_fixture_still_matches_what_core_computes_today(model):
    """生成器を走らせ忘れたまま core/ の IK を変えていないか。

    これを問わないと、フィクスチャは**古い core/** を固定したまま残り、JS 側は
    その古い答えに準拠して緑を出し続ける — 準拠テストが在るのに、準拠先が
    現実から切り離される (ADR-115 の「宣言は在るが読む機械が無い」の変種で、
    ここでは *読む機械は在るが読んでいる数が古い*)。
    """
    fixture = _ik_fixture(model)
    dh = UrDhParameters(**{k: float(fixture["dh"][k]) for k in _DH_KEYS_FOR_FIXTURE})
    tolerance = float(fixture["tolerance"])
    for case in fixture["cases"]:
        target = tuple(float(v) for v in case["target"])
        solutions = inverse_kinematics(dh, target)
        assert len(solutions) == len(case["solutions"])
        for got, want in zip(solutions, case["solutions"]):
            assert got == pytest.approx(tuple(want), abs=tolerance)


@_ARMS
def test_every_fixture_solution_round_trips_through_forward_kinematics(model):
    """FK∘IK = 恒等 (原則 #28 の商の上の fixpoint)。

    フィクスチャとの一致は「両方が同じ間違いをしている」でも緑になるので、
    **フィクスチャを使わない独立な性質**を別に問う。
    """
    fixture = _ik_fixture(model)
    dh = UrDhParameters(**{k: float(fixture["dh"][k]) for k in _DH_KEYS_FOR_FIXTURE})
    for case in fixture["cases"]:
        target = tuple(float(v) for v in case["target"])
        for q in case["solutions"]:
            assert forward_kinematics(dh, tuple(q)) == pytest.approx(target, abs=1e-9)


# --- gauge の導出準拠 (ADR-147 / ADR-146 D3) ----------------------------------
#
# 規約 (FRAME_CONVENTION の +Z=-approach / FLANGE_Z_IS_APPROACH の +Z=+approach) を
# 宣言しているのは core/ なので、ここが問うのは「JS が再現できるか」ではなく
# **生成器が今の core/ とずれていないか**である。ずれたまま JS だけが緑になると、
# 準拠テストは在るのに準拠先が現実から切り離される。

_GAUGE_FIXTURE = (
    pathlib.Path(__file__).resolve().parents[2]
    / "fixtures/cross-language/ur5e-candidate-to-flange.json"
)


def test_the_gauge_fixture_still_matches_what_core_computes_today():
    from easy_extrude_core.engine.candidates import GraspCandidate
    from easy_extrude_core.engine.pose_codec import pose_from_payload
    from easy_extrude_core.engine.ur_solver import flange_target

    fixture = json.loads(_GAUGE_FIXTURE.read_text(encoding="utf-8"))
    tolerance = float(fixture["tolerance"])
    assert len(fixture["cases"]) >= 12
    for case in fixture["cases"]:
        pose = pose_from_payload(case["posePayload"])
        candidate = GraspCandidate(
            pose=pose,
            pre_grasp=pose.position - pose.approach.scaled(0.1),
            surface_normal=pose.approach.scaled(-1.0),
        )
        assert flange_target(candidate, case["toolLength"]) == pytest.approx(
            tuple(case["flangeTarget"]), abs=tolerance
        )


def test_the_gauge_fixture_declares_a_tool_length_on_every_case_zero_and_not():
    """ADR-150 D4: 全ケースが `toolLength` を**明示**し、0 と非 0 の両方を含む。

    欠けたキーを 0 と読むと「0 を宣言した」と「書き忘れた」が区別できず、0 だけの
    フィクスチャでは tool_length を無視する写しでも緑になる (原則 #31)。
    """
    fixture = json.loads(_GAUGE_FIXTURE.read_text(encoding="utf-8"))
    lengths = [c["toolLength"] for c in fixture["cases"]]
    assert any(length == 0.0 for length in lengths)
    assert any(length > 0.0 for length in lengths)


def test_the_gauge_fixture_exercises_both_reference_axis_branches():
    """基準軸の選び方は z 成分の大きさで切り替わる (|z| < 0.9 か否か)。

    片側だけのフィクスチャでは分岐が 1 本しか通らず、もう一方を取り違えた実装でも
    緑になる。**通っていることを数で宣言する** (原則 #31 — 数えない不在は素通りする)。
    """
    from easy_extrude_core.engine.pose_codec import pose_from_payload

    fixture = json.loads(_GAUGE_FIXTURE.read_text(encoding="utf-8"))
    zs = [
        abs(pose_from_payload(c["posePayload"]).approach.z) for c in fixture["cases"]
    ]
    assert any(z >= 0.9 for z in zs), "|z| >= 0.9 の姿勢が無い"
    assert any(z < 0.9 for z in zs), "|z| < 0.9 の姿勢が無い"


def test_with_a_tool_the_flange_stops_short_and_the_tool_tip_lands_on_the_candidate():
    """ADR-150 D4: 候補 position は **TCP**。フランジは approach の逆向きに tool だけ戻る。

    FK(解) のフランジ原点 + tool * フランジ +Z = 候補 position。ツール長を無視した
    解 (フランジ = 候補) とは tool だけ離れていることも同時に問う — 同じ点に着くなら
    宣言が効いていない。
    """
    tool = 0.15
    robot = Robot(base=Vec3(0, 0, 0), reach_min=0.0, reach_max=10.0)
    candidate = _candidate(Vec3(0.4, 0.1, 0.3), Vec3(0, 0, -1))

    solution = UniversalRobotsIkSolver(dh=UR5E, tool_length=tool).solve(candidate, robot)
    assert solution is not None
    m = forward_kinematics(UR5E, solution.joints)
    tip = (m[3] + m[2] * tool, m[7] + m[6] * tool, m[11] + m[10] * tool)
    p = candidate.pose.position
    assert max(abs(tip[0] - p.x), abs(tip[1] - p.y), abs(tip[2] - p.z)) < 1e-9
    assert abs(math.dist((m[3], m[7], m[11]), (p.x, p.y, p.z)) - tool) < 1e-9
