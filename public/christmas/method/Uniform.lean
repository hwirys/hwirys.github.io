/-
  쿠로네 언니의 크리스마스 추첨, 유한 표본공간에서의 균등 배정
  Lean 4.19.0 / Std.  실행 명령은 lean Uniform.lean
  균등한 원시 입력을 확률 모형의 전제로 둔다. 기기나 난수원의 동작을 가정 없이 인증하지 않는다.
-/
import Std

set_option autoImplicit false
namespace Christmas

/-- 양쪽 합성이 항등함수임을 명시한 일대일 대응. -/
structure Pairing (A B : Type) where
  send : A → B
  back : B → A
  left : ∀ x, back (send x) = x
  right : ∀ y, send (back y) = y

def Pairing.thenPair {A B C : Type} (ab : Pairing A B) (bc : Pairing B C) : Pairing A C where
  send a := bc.send (ab.send a)
  back c := ab.back (bc.back c)
  left a := by simp only [bc.left, ab.left]
  right c := by simp only [ab.right, bc.right]

/-- Fin k는 0부터 k-1까지이다. 정확히 k개라는 주장은 이 집합과의 전단사로 증명한다. -/
def HasCount (A : Type) (k : Nat) : Prop := Nonempty (Pairing (Fin k) A)

/-- 모든 원소의 질량이 같을 때, 사건 W의 원소 수 / 전체 A의 원소 수 = w / n.
    부동소수점 연산 없이 두 분모가 양수임과 교차곱의 등식을 함께 검사한다. -/
def UniformShare (W A : Type) (w n : Nat) : Prop :=
  ∃ c d : Nat, HasCount W c ∧ HasCount A d ∧ 0 < d ∧ 0 < n ∧ c * n = d * w

abbrev Word (bits : Nat) := Fin (2 ^ bits)
def mix {bits : Nat} (k x : Word bits) : Word bits :=
  ⟨k.val ^^^ x.val, Nat.xor_lt_two_pow k.isLt x.isLt⟩

theorem xorUndo {bits : Nat} (k x : Word bits) : mix k (mix k x) = x := by
  apply Fin.ext
  change k.val ^^^ (k.val ^^^ x.val) = x.val
  rw [← Nat.xor_assoc, Nat.xor_self, Nat.zero_xor]

theorem xorSwap {bits : Nat} (k x : Word bits) : mix k x = mix x k := by
  apply Fin.ext
  exact Nat.xor_comm _ _

/-- 어느 한 입력을 고정해도 각 출력의 원상은 하나뿐이다. -/
theorem xorExactlyOne {bits : Nat} (k y : Word bits) :
    ∃ x : Word bits, mix k x = y ∧ ∀ z, mix k z = y → z = x := by
  refine ⟨mix k y, xorUndo k y, ?_⟩
  intro z hz
  rw [← hz, xorUndo]

/-- 행 r, 열 j를 자연수 j + r*n에 대응시킨다. -/
theorem slotBound {q n r j : Nat} (hr : r < q) (hj : j < n) : j + r*n < q*n := by
  have le : (r + 1)*n ≤ q*n := Nat.mul_le_mul_right n hr
  rw [Nat.succ_mul] at le
  omega

theorem slotRow {n j : Nat} (hj : j < n) (r : Nat) : (j + r*n) / n = r := by
  rw [Nat.add_mul_div_right _ _ (by omega : 0 < n), Nat.div_eq_of_lt hj, Nat.zero_add]

theorem slotColumn {n j : Nat} (hj : j < n) (r : Nat) : (j + r*n) % n = j := by
  rw [Nat.add_mul_mod_self_right, Nat.mod_eq_of_lt hj]

theorem joinSlot (x n : Nat) : x % n + x / n * n = x := by
  rw [Nat.mul_comm, Nat.mod_add_div]

def grid (q n : Nat) (hn : 0 < n) : Pairing (Fin (q * n)) (Fin q × Fin n) where
  send v := (⟨v.val / n, (Nat.div_lt_iff_lt_mul hn).mpr v.isLt⟩, ⟨v.val % n, Nat.mod_lt _ hn⟩)
  back p := ⟨p.2.val + p.1.val * n, slotBound p.1.isLt p.2.isLt⟩
  left v := Fin.ext (joinSlot v.val n)
  right p := Prod.ext (Fin.ext (slotRow p.2.isLt _)) (Fin.ext (slotColumn p.2.isLt _))

def cut (bits n : Nat) := (2 ^ bits / n) * n

theorem cutBound (bits n : Nat) : cut bits n ≤ 2 ^ bits := Nat.div_mul_le_self _ _

theorem rejectedCount (bits n : Nat) : 2 ^ bits - cut bits n = 2 ^ bits % n := by
  have h := Nat.mod_add_div (2^bits) n
  unfold cut
  rw [Nat.mul_comm]
  omega

/-- A = {x | k XOR x < q*n}. -/
def Accepted {bits : Nat} (k : Word bits) (n : Nat) :=
  {x : Word bits // (mix k x).val < cut bits n}

/-- 한 작성자에게 배정한 번호는 화면상 s+1번부터 s+w번까지. 내부 나머지는 s 이상 s+w 미만. -/
def Winning {bits : Nat} (k : Word bits) (n s w : Nat) :=
  {x : Accepted k n // s ≤ (mix k x.val).val % n ∧ (mix k x.val).val % n < s+w}

def decode {bits : Nat} (k : Word bits) (n : Nat) (v : Fin (cut bits n)) : Accepted k n :=
  let raw : Word bits := ⟨v.val, Nat.lt_of_lt_of_le v.isLt (cutBound bits n)⟩
  ⟨mix k raw, by rw [xorUndo]; exact v.isLt⟩

theorem decoded {bits : Nat} (k : Word bits) (n : Nat) (v : Fin (cut bits n)) :
    (mix k (decode k n v).val).val = v.val := by
  unfold decode
  simp only [xorUndo]

def acceptedPair {bits : Nat} (k : Word bits) (n : Nat) :
    Pairing (Fin (cut bits n)) (Accepted k n) where
  send := decode k n
  back x := ⟨(mix k x.val).val, x.property⟩
  left v := Fin.ext (decoded k n v)
  right x := by
    apply Subtype.ext
    exact xorUndo k x.val

theorem acceptedCount {bits : Nat} (k : Word bits) (n : Nat) :
    HasCount (Accepted k n) ((2^bits/n)*n) := ⟨acceptedPair k n⟩

section Counts

variable {bits n s w : Nat}

def rawTicket (fit : s+w ≤ n) (p : Fin (2^bits/n) × Fin w) : Fin (cut bits n) :=
  ⟨s + p.2.val + p.1.val*n, slotBound p.1.isLt (by omega)⟩

def give (k : Word bits) (fit : s+w ≤ n) (p : Fin (2^bits/n) × Fin w) : Winning k n s w :=
  ⟨decode k n (rawTicket fit p), by
    have hj : s + p.2.val < n := by omega
    simp only [decoded, rawTicket, slotColumn hj]
    omega⟩

theorem giveValue (k : Word bits) (fit : s+w ≤ n) (p : Fin (2^bits/n) × Fin w) :
    (mix k (give k fit p).val.val).val = s + p.2.val + p.1.val*n := by
  exact decoded k n (rawTicket fit p)

def locate (k : Word bits) (hn : 0 < n) (v : Winning k n s w) : Fin (2^bits/n) × Fin w :=
  (⟨(mix k v.val.val).val / n, (Nat.div_lt_iff_lt_mul hn).mpr v.val.property⟩,
   ⟨(mix k v.val.val).val % n - s, by have := v.property; omega⟩)

def authorPair (k : Word bits) (hn : 0 < n) (fit : s+w ≤ n) :
    Pairing (Fin (2^bits/n) × Fin w) (Winning k n s w) where
  send := give k fit
  back := locate k hn
  left p := by
    have hj : s + p.2.val < n := by omega
    apply Prod.ext <;> apply Fin.ext
    · change (mix k (give k fit p).val.val).val / n = _
      rw [giveValue, slotRow hj]
    · change (mix k (give k fit p).val.val).val % n - s = _
      rw [giveValue, slotColumn hj]
      omega
  right v := by
    apply Subtype.ext
    apply Subtype.ext
    have eq : (mix k (give k fit (locate k hn v)).val.val).val = (mix k v.val.val).val := by
      rw [giveValue]
      change s + ((mix k v.val.val).val % n - s) + (mix k v.val.val).val / n * n = _
      rw [Nat.add_sub_of_le v.property.1, joinSlot]
    have e := congrArg (mix k) (Fin.ext eq)
    simp only [xorUndo] at e
    exact e

variable (k : Word bits) (hn : 0 < n) (fit : s+w ≤ n)
include hn fit in
theorem authorCount (hw : 0 < w) : HasCount (Winning k n s w) ((2^bits/n)*w) :=
  ⟨(grid (2^bits/n) w hw).thenPair (authorPair k hn fit)⟩

include hn fit in
/-- 허용한 입력에서 작성자의 확률은 w/n이다. n개 중 누구의 연속 구간을 택하든 같다. -/
theorem fairAuthor (hw : 0 < w) (space : n ≤ 2^bits) :
    UniformShare (Winning k n s w) (Accepted k n) w n := by
  refine ⟨_, _, authorCount k hn fit hw, acceptedCount k n, Nat.mul_pos (Nat.div_pos space hn) hn, hn, ?_⟩
  rw [Nat.mul_assoc, Nat.mul_comm w n, ← Nat.mul_assoc]

include hn in
/-- s는 0부터 시작하는 공 번호이다. -/
theorem fairBall (hs : s < n) (space : n ≤ 2^bits) :
    UniformShare (Winning k n s 1) (Accepted k n) 1 n :=
  fairAuthor k hn hs (by decide) space

end Counts

section Retry

variable {A B : Type} {m n : Nat}

def combine (ab : Pairing (Fin m) A) (cd : Pairing (Fin n) B) :
    Pairing (Fin m × Fin n) (A × B) where
  send p := (ab.send p.1, cd.send p.2)
  back p := (ab.back p.1, cd.back p.2)
  left p := by simp only [ab.left, cd.left]
  right p := by simp only [ab.right, cd.right]

theorem productCount (ha : HasCount A m) (hb : HasCount B n) : HasCount (A × B) (m*n) := by
  obtain ⟨ab⟩ := ha
  obtain ⟨cd⟩ := hb
  cases n with
  | zero =>
    rw [Nat.mul_zero]
    exact ⟨{ send := fun i => Fin.elim0 i
             back := fun p => cd.back p.2
             left := fun i => Fin.elim0 i
             right := fun p => Fin.elim0 (cd.back p.2) }⟩
  | succ n => exact ⟨(grid m (n+1) (by omega)).thenPair (combine ab cd)⟩

def split (ab : Pairing (Fin m) A) (cd : Pairing (Fin n) B) :
    Pairing (Fin (m+n)) (A ⊕ B) where
  send := Fin.addCases (motive := fun _ => A ⊕ B) (fun i => .inl (ab.send i)) (fun i => .inr (cd.send i))
  back p := match p with
    | .inl a => (ab.back a).castAdd n
    | .inr b => Fin.natAdd m (cd.back b)
  left i := by
    induction i using Fin.addCases with
    | left i => simp only [Fin.addCases_left, ab.left]
    | right i => simp only [Fin.addCases_right, cd.left]
  right p := by
    cases p <;> simp only [Fin.addCases_left, Fin.addCases_right, ab.right, cd.right]

theorem sumCount (ha : HasCount A m) (hb : HasCount B n) : HasCount (A ⊕ B) (m+n) := by
  obtain ⟨ab⟩ := ha
  obtain ⟨cd⟩ := hb
  exact ⟨split ab cd⟩

variable {bits s w : Nat}

/-- 범위 밖 입력도 센다. 거절이 일어나면 이후의 예정된 쌍만 사용한다. -/
def Rejected (k : Word bits) (n : Nat) := {x : Word bits // cut bits n ≤ (mix k x).val}

def rejectIndex (n : Nat) (i : Fin (2^bits - cut bits n)) : Word bits :=
  ⟨cut bits n + i.val, by omega⟩

def rejectPair (k : Word bits) (n : Nat) : Pairing (Fin (2^bits - cut bits n)) (Rejected k n) where
  send i := ⟨mix k (rejectIndex n i), by rw [xorUndo]; exact Nat.le_add_right _ _⟩
  back x := ⟨(mix k x.val).val - cut bits n, by have := x.property; have := (mix k x.val).isLt; omega⟩
  left i := by
    apply Fin.ext
    change (mix k (mix k (rejectIndex n i))).val - cut bits n = i.val
    rw [xorUndo]
    exact Nat.add_sub_cancel_left _ _
  right x := by
    apply Subtype.ext
    have e : rejectIndex n (⟨(mix k x.val).val - cut bits n,
        by have := x.property; have := (mix k x.val).isLt; omega⟩ : Fin (2^bits - cut bits n)) = mix k x.val :=
      Fin.ext (Nat.add_sub_of_le x.property)
    exact (congrArg (mix k) e).trans (xorUndo k x.val)

theorem tailCount (k : Word bits) (n : Nat) : HasCount (Rejected k n) (2^bits % n) := by
  rw [← rejectedCount]
  exact ⟨rejectPair k n⟩

/-- 첫 성공으로 끝난 경로를 센다. 사용하지 않은 뒷자리까지 포함해야 각 경로의 질량이 같다. -/
def Paths (n s w : Nat) : List (Word bits) → Type
  | [] => Empty
  | k :: ks => (Winning k n s w × Fin ((2^bits)^ks.length)) ⊕ (Rejected k n × Paths n s w ks)

def factor (bits n : Nat) : Nat → Nat
  | 0 => 0
  | r+1 => (2^bits/n) * (2^bits)^r + (2^bits % n) * factor bits n r

theorem pathsCount (ks : List (Word bits)) (hn : 0 < n) (hw : 0 < w) (fit : s+w ≤ n) :
    HasCount (Paths n s w ks) (factor bits n ks.length * w) := by
  induction ks with
  | nil =>
    simp only [Paths, List.length_nil, factor, Nat.zero_mul]
    exact ⟨{ send := fun i => Fin.elim0 i, back := Empty.elim,
             left := fun i => Fin.elim0 i, right := fun y => Empty.elim y }⟩
  | cons k ks ih =>
    have unused : HasCount (Fin ((2^bits)^ks.length)) ((2^bits)^ks.length) :=
      ⟨⟨id, id, fun _ => rfl, fun _ => rfl⟩⟩
    have h := sumCount (productCount (authorCount k hn fit hw) unused) (productCount (tailCount k n) ih)
    simp only [Paths, List.length_cons, factor, Nat.add_mul, Nat.mul_assoc]
    rw [Nat.mul_comm ((2^bits)^ks.length) w]
    simpa only [Nat.mul_assoc] using h

theorem fairWithRetries (k : Word bits) (ks : List (Word bits)) (hn : 0 < n) (hw : 0 < w)
    (fit : s+w ≤ n) (space : n ≤ 2^bits) :
    UniformShare (Paths n s w (k::ks)) (Paths n 0 n (k::ks)) w n := by
  have scale : 0 < factor bits n (k::ks).length := by
    simp only [List.length_cons, factor]
    exact Nat.add_pos_left (Nat.mul_pos (Nat.div_pos space hn) (Nat.pow_pos (Nat.pow_pos (by decide : 0 < 2)))) _
  refine ⟨_, _, pathsCount _ hn hw fit, pathsCount _ hn hn (by omega), Nat.mul_pos scale hn, hn, ?_⟩
  rw [Nat.mul_assoc, Nat.mul_comm w n, ← Nat.mul_assoc]

end Retry

/-- 실전 한 회차의 정수 연산. 근거 없이 값을 잘라 맞추지 않는다. -/
def ballot (a b n : Nat) : Option Nat :=
  if 0 < n ∧ a < 2^160 ∧ b < 2^160 ∧ (a ^^^ b) < cut 160 n then
    some ((a ^^^ b) % n + 1)
  else
    none

theorem implementation (k x : Word 160) (n : Nat) (hn : 0 < n) :
    ballot k.val x.val n =
    if (mix k x).val < cut 160 n then some ((mix k x).val % n + 1) else none := by
  simp only [ballot, mix, hn, k.isLt, x.isLt, true_and]

theorem k6Fair (k : Word 160) (ks : List (Word 160)) (n s w : Nat) (hn : 0 < n)
    (max : n ≤ 10000000) (hw : 0 < w) (fit : s + w ≤ n) :
    UniformShare (Paths n s w (k::ks)) (Paths n 0 n (k::ks)) w n :=
  fairWithRetries k ks hn hw fit (Nat.le_trans max (by decide))

/-- 남아서 버리는 입력의 비율은 공이 천만 개여도 10^(-41)보다 작다. -/
theorem rejectBound (n : Nat) (hn : 0 < n) (max : n ≤ 10000000) :
    (2^160 - cut 160 n) * 10^41 < 2^160 := by
  rw [rejectedCount]
  have h := Nat.mul_le_mul_right (10^41) (Nat.le_trans (Nat.le_of_lt (Nat.mod_lt (2^160) hn)) max)
  exact Nat.lt_of_le_of_lt h (by decide)

/-- 공개 예시의 두 20바이트 정수. 최종 번호에는 1을 더한다. -/
theorem teamOne :
    ballot 0x4bb33a5e7dd943bcb9376ed5cea2729ce3d3b72a 0xa1aa5fde8876858f2749788cf6308d1cd35f83fb 17 = some 3 := by
  decide

theorem teamTwo :
    ballot 0x9daab928da76a3ba1e09451772c605a940db1cdb 0xf856f31fb4ad2710d19db8bd1fec1feded38a997 8 = some 5 := by
  decide

theorem teamThree :
    ballot 0x3c6ac31df1bf680cb11b6a47203601fa8db17963 0xd754c0e0b379e3649e1d02ae28b28be9e640d18d 7 = some 1 := by
  decide

/-- 순서가 정해진 유효 요청의 모형이다. 저장소의 직렬화 자체는 별도의 동시성 시험 대상이다. -/
def reserve {A : Type} (current : Option A) (request : A) : Option A :=
  match current with
  | none => some request
  | some first => some first

theorem firstReservation {A : Type} (first : A) (later : List A) :
    (first::later).foldl reserve none = some first := by
  change later.foldl reserve (some first) = some first
  induction later with
  | nil => rfl
  | cons a tail ih => exact ih

#print axioms xorExactlyOne
#print axioms fairBall
#print axioms fairAuthor
#print axioms fairWithRetries
#print axioms implementation
#print axioms k6Fair
#print axioms rejectBound
#print axioms teamOne
#print axioms teamTwo
#print axioms teamThree
#print axioms firstReservation

section Program

/-- ks는 다른 쪽 난수의 고정된 값이다. Tape에는 각 시도에 대응하는 독립 균등 입력을 넣는다. -/
def Tape : List (Word 160) → Type
  | [] => Unit
  | _ :: tail => Word 160 × Tape tail

def tapePair : (ks : List (Word 160)) → Pairing (Fin ((2^160)^ks.length)) (Tape ks)
  | [] => by
    simp only [List.length_nil, Nat.pow_zero, Tape]
    exact ⟨fun _ => (), fun _ => 0, fun i => Fin.ext (by omega), fun t => by cases t; rfl⟩
  | k::ks => by
    simp only [List.length_cons, Nat.pow_succ, Nat.mul_comm _ (2^160), Tape]
    exact (grid (2^160) ((2^160)^ks.length) (Nat.pow_pos (by decide))).thenPair
      (combine ⟨id, id, fun _ => rfl, fun _ => rfl⟩ (tapePair ks))

/-- 다음 입력을 쓸 수 있는 경우는 ballot이 none일 때뿐이다. -/
def run (n : Nat) : (ks : List (Word 160)) → Tape ks → Option Nat
  | [], _ => none
  | k::ks, (x, xs) => match ballot k.val x.val n with
    | some t => some t
    | none => run n ks xs

def covers (s w : Nat) : Option Nat → Prop
  | none => False
  | some t => s < t ∧ t ≤ s+w

def Hits (ks : List (Word 160)) (n s w : Nat) :=
  {inputs : Tape ks // covers s w (run n ks inputs)}

variable {n s w : Nat} {k : Word 160} {ks : List (Word 160)}
variable (hn : 0 < n)
include hn

theorem keep (x : Word 160) (xs : Tape ks) (lt : (mix k x).val < cut 160 n) :
    covers s w (run n (k::ks) (x, xs)) ↔ s ≤ (mix k x).val % n ∧ (mix k x).val % n < s+w := by
  simp only [run, implementation k x n hn, if_pos lt, covers]
  omega

theorem skip (x : Word 160) (xs : Tape ks) (ge : cut 160 n ≤ (mix k x).val) :
    run n (k::ks) (x, xs) = run n ks xs := by
  simp only [run, implementation k x n hn, if_neg (Nat.not_lt.mpr ge)]

omit hn

def classifyTape (hn : 0 < n) (z : Hits (k::ks) n s w) :
    (Winning k n s w × Tape ks) ⊕ (Rejected k n × Hits ks n s w) :=
  let x := z.val.1
  let xs := z.val.2
  if h : (mix k x).val < cut 160 n then
    .inl (⟨⟨x, h⟩, (keep hn x xs h).mp z.property⟩, xs)
  else
    .inr (⟨x, Nat.le_of_not_lt h⟩, ⟨xs, by
      rw [← skip hn x xs (Nat.le_of_not_lt h)]
      exact z.property⟩)

def joinTape (hn : 0 < n) :
    ((Winning k n s w × Tape ks) ⊕ (Rejected k n × Hits ks n s w)) → Hits (k::ks) n s w
  | .inl (z, xs) => ⟨(z.val.val, xs), (keep hn z.val.val xs z.val.property).mpr z.property⟩
  | .inr (x, xs) => ⟨(x.val, xs.val), by rw [skip hn x.val xs.val x.property]; exact xs.property⟩

def classifyPair (hn : 0 < n) : Pairing (Hits (k::ks) n s w)
    ((Winning k n s w × Tape ks) ⊕ (Rejected k n × Hits ks n s w)) where
  send := classifyTape hn
  back := joinTape hn
  left z := by
    unfold classifyTape
    dsimp only
    split <;> rfl
  right q := by
    match q with
    | .inl (z, xs) => simp only [joinTape, classifyTape, dif_pos z.val.property]; rfl
    | .inr (x, xs) => simp only [joinTape, classifyTape, dif_neg (Nat.not_lt.mpr x.property)]; rfl




theorem hitsCount (t : List (Word 160)) (hn : 0 < n) (hw : 0 < w) (fit : s+w ≤ n) :
    HasCount (Hits t n s w) (factor 160 n t.length * w) := by
  induction t with
  | nil =>
    simp only [List.length_nil, factor, Nat.zero_mul]
    have absurd : ∀ z : Hits [] n s w, False := fun z => z.property
    exact ⟨{ send := fun i => Fin.elim0 i, back := fun z => (absurd z).elim,
             left := fun i => Fin.elim0 i, right := fun z => (absurd z).elim }⟩
  | cons a t ih =>
    have remaining : HasCount (Tape t) ((2^160)^t.length) := ⟨tapePair t⟩
    obtain ⟨ab⟩ := sumCount (productCount (authorCount a hn fit hw) remaining) (productCount (tailCount a n) ih)
    have inv := classifyPair (k := a) (ks := t) (s := s) (w := w) hn
    have swapped : Pairing _ (Hits (a::t) n s w) := ⟨inv.back, inv.send, inv.right, inv.left⟩
    have count : HasCount (Hits (a::t) n s w)
        ((2^160/n*w) * (2^160)^t.length + 2^160%n * (factor 160 n t.length * w)) :=
      ⟨ab.thenPair swapped⟩
    simp only [List.length_cons, factor, Nat.add_mul, Nat.mul_assoc]
    rw [Nat.mul_comm ((2^160)^t.length) w]
    simpa only [Nat.mul_assoc] using count

/-- 실행 가능한 run의 반환값을 직접 센다. 미결정(None)은 어떤 당첨에도 포함하지 않는다. -/
theorem programFair (k : Word 160) (ks : List (Word 160)) (n s w : Nat) (hn : 0 < n)
    (max : n ≤ 10000000) (hw : 0 < w) (fit : s+w ≤ n) :
    UniformShare (Hits (k::ks) n s w) (Hits (k::ks) n 0 n) w n := by
  have space : n ≤ 2^160 := Nat.le_trans max (by decide)
  have scale : 0 < factor 160 n (k::ks).length := by
    simp only [List.length_cons, factor]
    exact Nat.add_pos_left (Nat.mul_pos (Nat.div_pos space hn) (Nat.pow_pos (Nat.pow_pos (by decide : 0 < 2)))) _
  refine ⟨_, _, hitsCount _ hn hw fit, hitsCount _ hn hn (by omega), Nat.mul_pos scale hn, hn, ?_⟩
  rw [Nat.mul_assoc, Nat.mul_comm w n, ← Nat.mul_assoc]

/-- 모두 거절되는 입력은 r번 시도에서 (M mod n)^r개를 차지한다. -/
theorem acceptedOrPending (bits n r : Nat) :
    factor bits n r * n + (2^bits % n)^r = (2^bits)^r := by
  induction r with
  | zero => simp [factor]
  | succ r ih =>
    have h : 2^bits/n * n + 2^bits%n = 2^bits := by
      rw [Nat.mul_comm, Nat.add_comm, Nat.mod_add_div]
    rw [factor, Nat.add_mul, Nat.pow_succ', Nat.pow_succ', Nat.mul_assoc, Nat.mul_comm ((2^bits)^r) n,
        ← Nat.mul_assoc, Nat.mul_assoc (2^bits%n), Nat.add_assoc, ← Nat.mul_add, ih, ← Nat.add_mul, h]

end Program
#print axioms programFair
#print axioms acceptedOrPending


section Ownership

/-- 명단에서 t번 공을 보유한 사람의 위치. 0번 공이나 범위 밖 번호에는 답을 주지 않는다. -/
def owner : List Nat → Nat → Option Nat
  | [], _ => none
  | w::ws, t =>
    if t = 0 then none
    else if t ≤ w then some 0
    else (owner ws (t - w)).map Nat.succ

theorem ownerInterval (prefixes suffixes : List Nat) (w t : Nat) :
    owner (prefixes ++ w::suffixes) t = some prefixes.length ↔
      prefixes.sum < t ∧ t ≤ prefixes.sum+w := by
  induction prefixes generalizing t with
  | nil =>
    simp only [List.nil_append, List.length_nil, List.sum_nil, Nat.zero_add, owner]
    split
    · simp_all
    · split
      · simp_all; omega
      · cases owner suffixes (t-w) <;> simp_all
  | cons a pre ih =>
    simp only [List.cons_append, List.length_cons, List.sum_cons, owner]
    split
    · simp_all
    · split
      · simp; omega
      · have lift (x : Option Nat) (i : Nat) : x.map Nat.succ = some (i+1) ↔ x = some i := by
          cases x <;> simp
        rw [lift, ih]
        omega

def Assigned (ks : List (Word 160)) (ws : List Nat) (i : Nat) :=
  {xs : Tape ks // (run ws.sum ks xs).bind (owner ws) = some i}

/-- 번호가 유효한 구간에 들어가는 사건과 실제 배정 함수가 해당 작성자를 반환하는 사건이 같다. -/
def ownerPair (ks : List (Word 160)) (pre post : List Nat) (w : Nat) :
    Pairing (Hits ks (pre ++ w::post).sum pre.sum w) (Assigned ks (pre ++ w::post) pre.length) :=
  let hit (x : Tape ks) :
      covers pre.sum w (run (pre ++ w::post).sum ks x) ↔
      (run (pre ++ w::post).sum ks x).bind (owner (pre ++ w::post)) = some pre.length := by
    cases run (pre ++ w::post).sum ks x with
    | none => simp [covers]
    | some t => exact (ownerInterval pre post w t).symm
  ⟨fun x => ⟨x.val, (hit x.val).mp x.property⟩, fun y => ⟨y.val, (hit y.val).mpr y.property⟩,
    fun _ => rfl, fun _ => rfl⟩

theorem sumPrefix (xs ys : List Nat) : (xs ++ ys).sum = xs.sum + ys.sum := by
  induction xs with
  | nil => simp
  | cons a xs ih => simp only [List.cons_append, List.sum_cons, ih, Nat.add_assoc]

theorem weightedRoster (k : Word 160) (ks : List (Word 160)) (pre post : List Nat) (w : Nat)
    (hw : 0 < w) (max : (pre ++ w::post).sum ≤ 10000000) :
    UniformShare (Assigned (k::ks) (pre ++ w::post) pre.length)
      (Hits (k::ks) (pre ++ w::post).sum 0 (pre ++ w::post).sum) w (pre ++ w::post).sum := by
  have fit : pre.sum+w ≤ (pre ++ w::post).sum := by rw [sumPrefix,List.sum_cons]; omega
  have hn : 0 < (pre ++ w::post).sum := by omega
  obtain ⟨c,d,⟨ac⟩,ad,hd,hn',eq⟩ := programFair k ks _ pre.sum w hn max hw fit
  exact ⟨c,d,⟨ac.thenPair (ownerPair _ pre post w)⟩,ad,hd,hn',eq⟩

/-- 곱공간의 등질량 가정이다. 서로 다른 회차라는 사실만으로는 이 가정이 따라오지 않는다. -/
theorem independentPair {A B C D : Type} {m n w v : Nat}
    (ab : UniformShare A B w m) (cd : UniformShare C D v n) :
    UniformShare (A × C) (B × D) (w*v) (m*n) := by
  obtain ⟨a,b,ha,hb,hb',hm,eq⟩ := ab
  obtain ⟨c,d,hc,hd,hd',hn,eq'⟩ := cd
  refine ⟨a*c,b*d,productCount ha hc,productCount hb hd,Nat.mul_pos hb' hd',Nat.mul_pos hm hn,?_⟩
  rw [Nat.mul_mul_mul_comm, eq, eq', Nat.mul_mul_mul_comm]

theorem independentTeams {A B C D E F : Type} {p q r u v w : Nat}
    (ab : UniformShare A B u p) (cd : UniformShare C D v q) (ef : UniformShare E F w r) :
    UniformShare (A × C × E) (B × D × F) (u*(v*w)) (p*(q*r)) :=
  independentPair ab (independentPair cd ef)

/-- 양쪽 주변분포만 균등할 때 결론이 성립하지 않는 반례. 두 입력이 같으면 출력이 항상 0이다. -/
theorem dependentInputs {bits : Nat} (x : Word bits) : (mix x x).val = 0 := Nat.xor_self _

end Ownership

#print axioms weightedRoster
#print axioms ownerInterval
#print axioms independentTeams
#print axioms dependentInputs


/-- 서명, 명단, 시각 검사 결과를 입력으로 받는다. 거부된 요청은 예약을 만들지 않는다. -/
structure Attempt where
  code : Nat
  approved : Bool
  signed : Bool
  roster : Bool
  received : Nat
  release : Nat

def eligible (a : Attempt) : Bool :=
  a.approved && a.signed && a.roster && decide (a.received + 15000 ≤ a.release)

def register (s : Option Nat) (a : Attempt) : Option Nat :=
  if eligible a then reserve s a.code else s

theorem locked (first : Nat) (later : List Attempt) :
    later.foldl register (some first) = some first := by
  induction later with
  | nil => rfl
  | cons a tail ih =>
    have step : register (some first) a = some first := by simp [register,reserve]
    rw [List.foldl_cons, step, ih]

theorem firstEligible (early : List Attempt) (a : Attempt) (later : List Attempt)
    (fail : ∀ b ∈ early, eligible b = false) (ok : eligible a = true) :
    (early ++ a::later).foldl register none = some a.code := by
  induction early with
  | nil =>
    have step : register none a = some a.code := by simp [register,ok,reserve]
    rw [List.nil_append,List.foldl_cons,step,locked]
  | cons b bs ih =>
    have reject : register none b = none := by simp [register, fail b (by simp)]
    rw [List.cons_append,List.foldl_cons,reject]
    exact ih (fun c hc => fail c (List.mem_cons_of_mem _ hc))

#print axioms firstEligible


section Optimal

/-- 같은 길이의 입력을 한 번 읽고 결과가 없으면 none을 반환하는 임의의 방법.
    각 공이 정확히 c개의 원상을 가지면 c*n개가 사용된다. -/
def ExactSize (m n used : Nat) : Prop := ∃ c, used = c*n ∧ used ≤ m

theorem maximumAccepted {bits n used : Nat} (hn : 0 < n) (h : ExactSize (2^bits) n used) :
    used ≤ cut bits n := by
  obtain ⟨c,rfl,h⟩ := h
  exact Nat.mul_le_mul_right n ((Nat.le_div_iff_mul_le hn).mpr h)

theorem minimumRejected {bits n used : Nat} (hn : 0 < n) (h : ExactSize (2^bits) n used) :
    2^bits % n ≤ 2^bits - used := by
  rw [← rejectedCount]
  exact Nat.sub_le_sub_left (maximumAccepted hn h) _

/-- 160비트 K6는 이 하한을 실제로 달성한다. -/
theorem k6Optimal (k : Word 160) (n : Nat) (hn : 0 < n) (max : n ≤ 10000000) :
    HasCount (Accepted k n) (cut 160 n) ∧
    (∀ s, s < n → UniformShare (Winning k n s 1) (Accepted k n) 1 n) ∧
    ExactSize (2^160) n (cut 160 n) ∧
    ∀ u, ExactSize (2^160) n u → 2^160 - cut 160 n ≤ 2^160 - u := by
  refine ⟨acceptedCount k n, fun s hs => fairBall k hn hs (Nat.le_trans max (by decide)),
    ⟨2^160/n, rfl, cutBound 160 n⟩, ?_⟩
  intro u hu
  rw [rejectedCount]
  exact minimumRejected hn hu

/-- 오차는 1/n과의 차이를 자연수 교차곱으로 나타낸다. -/
def errorNumerator (count total n : Nat) := (count*n - total) + (total - count*n)

theorem zeroErrorOptimal (bits n count total : Nat) :
    errorNumerator (2^bits/n) (cut bits n) n = 0 ∧
    errorNumerator (2^bits/n) (cut bits n) n ≤ errorNumerator count total n := by
  simp [errorNumerator, cut]

theorem fullDomainRequiresDivisibility (bits n : Nat) (h : ExactSize (2^bits) n (2^bits)) :
    n ∣ 2^bits := by
  obtain ⟨c,eq,_⟩ := h
  exact ⟨c,eq.trans (Nat.mul_comm _ _)⟩

theorem decemberInputs :
    (2^160 % 100 = 76) ∧ (2^160 % 37 = 9) ∧ (2^160 % 101 = 87) := by decide

end Optimal

#print axioms maximumAccepted
#print axioms minimumRejected
#print axioms k6Optimal
#print axioms zeroErrorOptimal
#print axioms fullDomainRequiresDivisibility
#print axioms decemberInputs


/-- 후보 함수 f는 각 b비트 입력에서 나머지 0,...,n-1 중 하나를 반환하거나 기권한다.
    n 이상의 잘못된 응답은 성공으로 세지 않는다. -/
def inside (n : Nat) : Option Nat → Bool
  | none => false
  | some j => decide (j < n)
def used (n : Nat) (xs : List (Option Nat)) := (xs.filter (inside n)).length

theorem usedStep (n : Nat) (xs : List (Option Nat)) :
    used (n+1) xs = used n xs + xs.count (some n) := by
  induction xs with
  | nil => simp [used]
  | cons x xs ih =>
    unfold used at *
    cases x with
    | none => simp [inside,List.count_cons]; exact ih
    | some j =>
      by_cases eq : j = n
      · subst j
        simp [inside,List.count_cons_self]
        omega
      · have same : j < n+1 ↔ j < n := by omega
        by_cases lt : j < n
        · simp [inside,List.count_cons,eq,same,lt]; omega
        · simp [inside,List.count_cons,eq,same,lt]; exact ih

theorem usedEqual (n c : Nat) (xs : List (Option Nat))
    (h : ∀ j, j < n → xs.count (some j) = c) : used n xs = c*n := by
  induction n with
  | zero =>
    have no : ∀ x, inside 0 x = false := by intro x; cases x <;> simp [inside]
    have eq : inside 0 = fun _ => false := funext no
    simp [used, eq]
  | succ n ih =>
    rw [usedStep,ih (fun j hj => h j (by omega)),h n (by omega),Nat.mul_succ]

def outcomes {bits : Nat} (f : Word bits → Option Nat) := (List.finRange (2^bits)).map f

/-- 임의의 결정적 단일 입력 방법과 비교한다. 균등할 때 필요한 최소 기권 수. -/
theorem anyExactMethod {bits n : Nat} (hn : 0 < n) (f : Word bits → Option Nat)
    (equal : ∀ j, j < n → (outcomes f).count (some j) = (outcomes f).count (some 0)) :
    2^bits % n ≤ 2^bits - used n (outcomes f) := by
  apply minimumRejected hn
  refine ⟨_,usedEqual _ _ _ equal,?_⟩
  have h := List.length_filter_le (inside n) (outcomes f)
  simpa only [outcomes, List.length_map, List.length_finRange,used] using h

/-- 160비트 K6에서 제외되는 값의 수는 어떤 정확한 160비트 단일 입력 방법보다 크지 않다. -/
theorem optimalAmongFunctions {n : Nat} (hn : 0 < n) (f : Word 160 → Option Nat)
    (equal : ∀ j, j < n → (outcomes f).count (some j) = (outcomes f).count (some 0)) :
    2^160 - cut 160 n ≤ 2^160 - used n (outcomes f) := by
  rw [rejectedCount]
  exact anyExactMethod hn f equal

#print axioms anyExactMethod
#print axioms optimalAmongFunctions

end Christmas
