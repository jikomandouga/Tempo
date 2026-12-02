# タイマー&スケジューリングアプリ 設計書

仮称:**Tempo**  /  形態:Webアプリ(PWA)  /  版:v0.1(2026-12-02)
設計協議:Claude × Gemini(agy CLI)で合意済み

---

## 0. コンセプト

> 「計画する・集中する・振り返る」を1つのループにまとめ、**見積もりが毎日少しずつ正確になる**タイマー兼スケジューラ。

- タイマーは単体の道具ではなく、**タスクとスケジュールに結びついた計測器**として扱う。計測した実績は翌日以降の見積もり補正に使う。
- 自動化は「提案」にとどめ、最終決定はユーザーが行う(副操縦士モデル)。
- 普段は静かで、必要なときだけ確実に知らせる(Calm Technology)。

---

## 1. リサーチ要約と設計原則

### 1.1 UX(ユーザー体験)

| 原則 | 出典 | 本アプリでの適用 |
|---|---|---|
| システム状態の可視化 | Nielsen #1 | 実行中のタイマーをどの画面でも常に表示する。タブのタイトルとファビコンにも残り時間を出す |
| ユーザーの制御と自由 | Nielsen #3 | すべての操作にグローバルUndo/Redoを用意し、自動再配置は必ず差分を確認してから確定する |
| エラー防止 | Nielsen #5 | ハードブロックとの衝突・削除・一括移動の前に、何が起きるかをプレビューする |
| 記憶より認識 | Nielsen #6 | コマンドパレットで候補を出し、自然言語入力の解釈結果をその場でチップ表示する |
| 柔軟性と効率 | Nielsen #7 | 初心者はマウス、熟練者はキーボードだけで全操作できる |
| Goal-gradient効果 | Laws of UX | 進捗リング、1日の達成バー、ポモドーロの残りセット数を表示する |
| Hickの法則 | Laws of UX | 主要画面は3つだけ。モードや詳細設定は段階的に開示する |
| Jakobの法則 | Laws of UX | カレンダー操作はGoogle/Outlookの慣習(ドラッグで作成、端をつかんで伸縮)に合わせる |
| Doherty閾値(400ms) | Laws of UX | 操作への反応はすべて楽観的UIで即座に返し、保存は裏で行う |
| Calm Technology | Weiser/Case | 通知は3段階(周辺表示・控えめ・強い)に分け、必要なときだけ強くする |

### 1.2 UIトレンド(2026)

- **密度の高い実用的レイアウト**:熟練ユーザー向けに、情報量の多いコンパクトな画面が復権している → 「標準/コンパクト」の密度切替を用意する
- **控えめなLiquid Glass/奥行き**:半透明と奥行きを、浮かぶ要素(実行中タイマー、パレット、トースト)に限って使う。本文の背景には使わない(可読性を優先)
- **意味のあるモーション+止める権利**:状態変化を伝えるマイクロインタラクションだけに使い、`prefers-reduced-motion` とアプリ内のスイッチで止められるようにする
- **柔らかいダークモード**:純黒ではなくチャコール系。色温度を調整し、コントラストを適応させる
- **最初からのアクセシビリティ**:WCAG 2.2 AA、キーボード完全操作、スクリーンリーダー向けライブリージョン
- **AIは確認つきの副操縦士**:提案は見えるように、取り消せるように、任意で使えるようにする

### 1.3 スケジューリング理論

| 理論・手法 | 要点 | 設計への反映 |
|---|---|---|
| タイムブロッキング | 活動ごとに時間帯を確保する。複数回に分けてもよい | 柔軟ブロック(分割可) |
| タイムボクシング | タスクに固定の枠を与え、終わったら止める | タイマー連動ブロック、超過時は押し下げを提案 |
| 計画錯誤 | 人は所要時間を楽観的に見積もる | タグごとに「実績/見積もり」の比率を学習し、自動でバッファを足す |
| ハード/ソフトの約束 | 会議は動かせず、作業は動かせる | ハード(固定)/柔軟の2種類のブロック |
| エネルギー管理(ウルトラディアン) | 集中力には1日の波がある | 時間帯ごとのエネルギー設定(高/中/低)とタスクの要求度を合わせる |
| アイゼンハワー行列 | 緊急度×重要度 | 優先度スコアに「締切までの余裕」と「重要度」を使う |
| 朝の計画・夕方の振り返り | Sunsama型の儀式 | Plan(朝)とShutdown(夕方)のガイド付きフロー |
| 自動化の度合い | Motion=全自動、Akiflow=手動 | **中間**:自動で再配置案を作り、差分を見せてユーザーが確定する |

---

## 2. 情報設計

### 2.1 画面構成(主要画面は3つ)

```
┌──────────────────────────────────────────────────────────┐
│ [Today] [Week] [Focus]          ⌘K 検索・コマンド   ⚙   │ ← トップバー
├────────────┬─────────────────────────────┬───────────────┤
│ Inbox      │  タイムライン(縦・15分刻み)│ 実行中タイマー │
│ ・未計画    │  ━━ 現在時刻ライン ━━        │  ◯ 18:42      │
│  タスク     │  [会議 10:00-10:30] 🔒       │  企画書作成    │
│ (ドラッグで │  [企画書 10:30-12:00]        │ ⏸ ⏹ +5m      │
│  配置)     │  [昼休み]                    ├───────────────┤
│            │                              │ 今日の進捗 62%│
│ 折りたたみ可│                              │ 並列タイマー一覧│
└────────────┴─────────────────────────────┴───────────────┘
```

- **Today**:縦タイムライン+実行中タイマー+Inbox。アプリを開いたときの既定画面
- **Week**:7日分のグリッド。ドラッグで日をまたいで移動、ブロックの再配置案を確認する
- **Focus**:実行中タスクだけを大きく表示し、他の情報を隠す。全画面表示とWakeLockに対応
- **Inbox**:左のサイドパネル(どの画面からも開閉できる)
- **Insights**(二次画面):見積もりと実績の比較、タグ別の補正係数、時間帯別の集中度

### 2.2 入力方法

- **コマンドパレット(Ctrl/⌘+K)**:画面移動、タスク追加、タイマー開始、設定変更をすべて実行できる
- **自然言語のクイック入力**:「会議 15時 30分 #仕事 !固定」→ タイトル・開始・長さ・タグ・ハード属性のチップに変換してプレビューし、Enterで確定
- **キーボードショートカット**(抜粋)

| キー | 動作 |
|---|---|
| `N` | タスクを新規作成 |
| `Space` | 選択中タスクのタイマーを開始/一時停止 |
| `↑↓` / `Shift+↑↓` | ブロックを選択 / 15分ずつ移動 |
| `Alt+↑↓` | ブロックを15分ずつ伸縮 |
| `F` | Focusモード |
| `Ctrl+Z` / `Ctrl+Shift+Z` | 元に戻す / やり直す |
| `+` | 実行中タイマーを5分延長 |

### 2.3 1日の流れ(ユーザーフロー)

1. **朝のPlan(3分)**:昨日の未完了 → Inbox → 今日の空き枠の順に表示。「おまかせ配置」で案を作り、差分を確認して確定する
2. **実行**:ブロックから直接タイマーを開始。超過しそうなら残り5分で控えめに通知し、「+5分/+15分/後ろへ押し下げ/終了」を選ぶ
3. **割り込み**:並列タイマーまたはクイック入力で記録し、後続ブロックの再配置案を出す
4. **夕方のShutdown**:実績の確認、未完了タスクの行き先(明日・Inbox・削除)を決め、見積もり補正を更新する

---

## 3. 機能仕様

### 3.1 タイマー

| 種類 | 内容 |
|---|---|
| カウントダウン | 指定時間。プリセットとカスタム |
| ストップウォッチ | ラップ付き |
| ポモドーロ | 作業/短休憩/長休憩、セット数、自動で次へ進むかを設定 |
| インターバル | 複数ステップの繰り返し(例:運動 40秒/休憩 20秒 ×8) |
| 並列 | 複数のタイマーを同時に実行(料理、洗濯など) |

- すべてのタイマーはタスクやブロックに紐づけでき、**TimerSessionとして記録する**(P1から記録。Insightsで使う)
- 一時停止・再開・延長・ラベル変更ができる。アイドル検出(一定時間操作がない)で「この時間を除外しますか?」と確認する

### 3.2 スケジュール

- **ブロックの種類**:ハード(🔒、自動では動かさない)/柔軟(再配置の対象、最小チャンクで分割可)
- **繰り返し**:RRULE互換(毎日・平日・毎週○曜・毎月○日・例外日)
- **超過時の押し下げ**:実行中のブロックが延びたら、後続の柔軟ブロックを押し下げる案を出す
- **グローバルUndo/Redo**:コマンドパターンで全操作を履歴に残す
- **インポート/エクスポート**:ICS(カレンダー)とJSON(完全バックアップ)

### 3.3 自動再配置アルゴリズム

**入力**:日付範囲、ハードブロック、柔軟タスク(見積もり・締切・重要度・エネルギー要求・最小チャンク)、時間帯ごとのエネルギー設定

```
1. 補正後の所要時間 = 見積もり × タグ別補正係数
2. 優先度スコア = w1·緊急度 + w2·重要度
   - 緊急度 = 1 / max(締切までの余裕時間, 1時間)。締切なしは 0、期限切れは最大値で頭打ち
3. 既存の柔軟ブロックのうち、衝突していないものはそのまま固定(変更を最小化)
4. スコアの高い順に、空き枠へ貪欲法で配置
   - 候補の枠ごとに「スコア + w3·エネルギー適合度(タスクの要求 × 枠のエネルギー)」を計算し、最も高い枠を選ぶ
   - 枠が足りなければ最小チャンク以上の単位で分割
5. 入りきらないタスク = 溢れリストとして明示(黙って消さない)
6. 出力:差分(移動・分割・溢れ)→ ユーザーが確認して確定 / 部分的に採用 / 破棄
```

- 締切に間に合わないタスクは警告を出す
- 確定後もUndoで1手で戻せる

### 3.4 見積もり補正

- タグごとに `比率 = 実績 / 見積もり` を**EWMA(指数加重移動平均)**で更新する。α=0.3、比率の範囲は0.8〜2.0に制限
- 記録が5件未満のタグは全体の係数を使う
- タグがないタスクは全体の係数を使う。複数タグのタスクは、記録が5件以上あるタグの係数のうち**最大値**を使う(見積もり不足を避けるため、安全側に倒す)。該当するタグが1つもなければ全体の係数を使う
- アイドル時間を除外した実績を使う
- Insightsで「あなたは #資料作成 を平均1.4倍に見積もり不足しています」と見せる

### 3.5 通知(Calm Technology)

| 段階 | 手段 | 例 |
|---|---|---|
| 周辺 | タブのタイトル・ファビコン、画面端の進捗バー | 残り時間 |
| 控えめ | アプリ内トースト、小さな音 | 残り5分、次のブロックまで5分 |
| 強い | OS通知+アラーム音 | タイマー終了、ハードブロックの開始 |

- 集中中(Focusモード)は「強い」以外を抑制する。おやすみ時間を設定できる

---

## 4. UIシステム

### 4.1 デザイントークン(抜粋)

| トークン | Light | Dark |
|---|---|---|
| `--bg` | #F7F7F5 | #17181A(チャコール) |
| `--surface` | #FFFFFF | #1F2023 |
| `--surface-glass` | rgba(255,255,255,.65)+blur(16px) | rgba(40,42,46,.6)+blur(16px) |
| `--text` | #1A1B1E | #E8E8EA |
| `--text-muted` | #6B6E76 | #9A9DA5 |
| `--accent`(集中・実行中) | #4F5BD5 | #8B93F0 |
| `--hard`(固定ブロック) | #C2410C | #F0915A |
| `--success` / `--warn` | #15803D / #B45309 | #4ADE80 / #FBBF24 |

- すべての文字のコントラスト比を4.5:1以上にする。色だけに頼らず、アイコン(🔒)と模様でも区別する
- タグの色は自動で割り当て、両方のテーマで検証済みのパレットから選ぶ

### 4.2 タイポグラフィと余白

- 文字:Inter/Noto Sans JP。タイマーの数字は **等幅数字(tabular-nums)** にしてチラつきを防ぐ
- 文字サイズ:12/14/16/20/28/64(Focusの数字)
- 余白:4pxグリッド。密度は「標準/コンパクト」を切替可能

### 4.3 レイアウト

- **ベントー型**:Inbox・タイムライン・タイマーの3パネル。左右のパネルは折りたためて、タイムラインの縦の精度を優先する
- ガラス表現は浮かぶ要素だけ(実行中タイマーのミニウィジェット、コマンドパレット、トースト)
- レスポンシブ:幅768px未満では1カラム+下部タブバー、実行中タイマーは下部に固定

### 4.4 モーション

| 対象 | 動き | 時間 |
|---|---|---|
| 進捗リング | 連続で減っていく | rAF |
| ブロックのドラッグ | ばね(控えめ) | 200ms |
| 再配置の差分 | 移動するブロックをゴースト表示→スライド | 250ms |
| タイマー終了 | リングが1回だけ脈打つ | 600ms |

- reduced-motionでは、すべてフェードか即時切替にする

### 4.5 アクセシビリティ

- 全操作をキーボードで行える。フォーカスを常に見えるようにする
- タイマーの残り時間は `aria-live="polite"` で1分ごとに読み上げ(毎秒は読まない)
- タイムラインのブロックは `role="listitem"`+時刻つきラベル

---

## 5. 技術アーキテクチャ

### 5.1 スタック

- **Vite + React + TypeScript**
- **状態管理**:Zustand(UIの状態)+ Dexie(IndexedDBの永続化、`liveQuery` で反映)
- **オフラインファースト**:Service Workerでアプリ本体をキャッシュし、PWAとしてインストールできる
- **時刻処理**:Temporal API(polyfill)でタイムゾーンとDSTに安全に扱う。保存はUTCのエポックミリ秒+IANAタイムゾーン
- **自然言語解析**:ルールベースの日本語/英語パーサ(chrono系)を使い、LLMは使わない

### 5.2 タイマーエンジン(ずれ対策)

```
状態:running  → endAt(エポックms)を正とする
     paused   → remainingMs を保持
表示:requestAnimationFrame で endAt - now() を描画(表示専用)
裏側:Web Worker が 250ms ごとに endAt を確認(バックグラウンドタブのスロットリング対策)
終了:Worker → メインスレッド → 事前に解凍済みの AudioContext で鳴らす + Notification
同期:BroadcastChannel で複数タブの状態をそろえる
二重鳴動防止:Web Locks を { ifAvailable: true } で取得したタブだけが鳴らす。
      さらに Dexie のトランザクションで Timer.firedAt を確認・記録し、すでに鳴らしたタイマーは鳴らさない
復元:再読み込み時に Dexie から復元し、endAt を過ぎていれば「○分前に終了しました」と表示
```

- WakeLock(画面スリープ防止)はFocusモードで任意にオン
- 通知・音声・ストレージは**アダプタ層**で抽象化する(テストを容易にし、将来の差し替えに備える)

### 5.3 Web限定であることの制約と対策

| 制約 | 対策 |
|---|---|
| タブ(またはブラウザ)を閉じるとアラームが鳴らない | タイマー実行中に閉じようとしたら `beforeunload` で警告する。初回にPWAインストールとピン留めを案内し、UIに注意書きを常に表示する |
| 自動再生ポリシーで音が鳴らない | 最初の操作でAudioContextを解凍し、テスト音ボタンを用意する |
| 通知の許可 | 初回のタイマー開始時に理由を説明してから許可を求める(起動直後には求めない) |
| ストレージが消える可能性 | `navigator.storage.persist()` を要求し、定期的にJSONバックアップを促す |

### 5.4 データモデル

```ts
type ID = string; // ULID
type EpochMs = number;

interface Task {
  id: ID; title: string; notes?: string;
  tags: string[]; importance: 1 | 2 | 3;
  energy: 'high' | 'mid' | 'low';
  estimateMin: number; minChunkMin: number;
  deadline?: EpochMs; status: 'inbox' | 'planned' | 'done' | 'dropped';
  createdAt: EpochMs; updatedAt: EpochMs;
}

interface Block {
  id: ID; taskId?: ID; title: string;
  start: EpochMs; end: EpochMs; tz: string;
  kind: 'hard' | 'flex';
  recurrenceId?: ID; source: 'user' | 'auto' | 'ics';
}

interface Recurrence {
  id: ID; rrule: string;
  dtstart: string;        // ローカル日付 'YYYY-MM-DD'
  startLocal: string;     // ローカル時刻 'HH:mm'(DSTをまたいでも同じ壁時計の時刻)
  tz: string; durationMin: number;
  exdates: string[];      // ローカル日付 'YYYY-MM-DD'
  template: Pick<Block, 'taskId' | 'title' | 'kind'>;
}

interface Timer {
  id: ID; type: 'countdown' | 'stopwatch' | 'pomodoro' | 'interval';
  label: string; taskId?: ID; blockId?: ID;
  state: 'running' | 'paused' | 'done';
  startedAt: EpochMs;
  endAt?: EpochMs;        // カウントダウン系:実行中の終了時刻
  remainingMs?: number;   // カウントダウン系:一時停止中の残り
  resumedAt?: EpochMs;    // ストップウォッチ:最後に再開した時刻
  elapsedMs?: number;     // ストップウォッチ:一時停止までの累計
  laps?: EpochMs[];       // ストップウォッチ:ラップ時点の経過ms
  steps?: { label: string; durationMs: number }[]; stepIndex?: number;
  firedAt?: EpochMs;      // 終了アラームを鳴らした時刻(二重鳴動防止)。リセット時・次のステップへ進むときに消去
}

interface TimerSession {
  id: ID; timerId: ID; taskId?: ID; tags: string[];
  start: EpochMs; end: EpochMs; idleMs: number;
  estimateMin?: number;
}

interface EstimateStat { tag: string; ratio: number; samples: number; updatedAt: EpochMs }

interface Settings {
  theme: 'system' | 'light' | 'dark'; density: 'normal' | 'compact';
  reducedMotion: 'system' | 'on' | 'off';
  energyProfile: { from: string; to: string; level: 'high' | 'mid' | 'low' }[];
  workHours: { from: string; to: string; days: number[] };
  quietHours?: { from: string; to: string };
  pomodoro: { work: number; short: number; long: number; setsBeforeLong: number; autoAdvance: boolean };
}
```

- Undo/Redo:各操作を `{ do, undo }` のコマンドとして履歴スタックに積む(上限200件)
  - 実装(P2):`undoable(label, fn)` が tasks / blocks / recurrences を1つのトランザクションで更新し、Dexieのフックで変更前の行を、終了時に変更後の行を記録する。Undoは「現在の行が記録した変更後と一致する」ときだけ適用する(別タブなどで変わっていたら安全側で中止)。連続したキー操作(Shift+↓の連打など)は1.5秒以内なら1手にまとめる。タイマーと記録(sessions)は対象外
- 繰り返し(P2):オカレンスは `id = recurrenceId~日付` のブロックとして表示範囲+8週ぶんを実体化する(冪等)。1回だけの編集はそのブロックを直接変更し、「以降すべてに適用」でシリーズを分割する。編集済みの回と削除した日は新しいシリーズの例外日に引き継ぐ。`template` にはtaskIdを持たない(タスクの状態は1つなので、回ごとに共有しない)
- 自動配置(P2):固定・繰り返し・進行中・過去のブロックは動かさない。重なった柔軟ブロックは元の時刻の近くへ、タスクはエネルギー帯の境界も候補に入れて配置する。分割したタスクはまとめて採否を選ぶ
- Dexieのスキーマはバージョン管理し、マイグレーションを書く

### 5.5 ディレクトリ構成(案)

```
src/
  app/            ルーティング・レイアウト
  features/
    timer/        エンジン, Worker, UI
    schedule/     タイムライン, Week, 再配置アルゴリズム
    inbox/
    palette/      コマンドパレット, NLパーサ
    insights/
    rituals/      Plan / Shutdown
  adapters/       notify, audio, storage, clock
  db/             Dexie スキーマ・マイグレーション
  design/         トークン, テーマ, 共通コンポーネント
  lib/            時刻, rrule, undo
```

### 5.6 テスト方針

- 再配置アルゴリズムと見積もり補正は純粋関数にして、単体テストを厚くする(DST切替日、溢れ、分割を含む)
- タイマーエンジンは時計アダプタを差し替えて、時間を進めるテストを行う
- E2E(Playwright):クイック入力 → 配置 → タイマー開始 → 終了通知 → 実績記録

---

## 6. ロードマップ

| 段階 | 内容 | 完了条件 |
|---|---|---|
| **P1** | タイマー全種類、タスク、Inbox、Today画面(手動でのブロック作成・移動・伸縮)、Focus画面、コマンドパレット、TimerSessionの記録、テーマ、PWA化 | 1日分の計画と計測が完結する |
| **P2** | Week画面、繰り返し、ハード/柔軟ブロック、自動再配置(差分確認)、押し下げ、Undo/Redo、Plan/Shutdown | 1週間の運用が回る |
| **P3** | Insights、見積もり補正の自動適用、ICS/JSONのインポート・エクスポート、エネルギープロファイルの学習 | 見積もりの精度が上がるのを実感できる |

---

## 7. 出典

- [18 UI design trends for 2026 — daisyUI](https://trends.daisyui.com/ui-design-trends-2026/)
- [UI design trends 2026 — Tubik](https://blog.tubikstudio.com/ui-design-trends-2026)
- [12 UX/UI Design Trends — UXPin](https://www.uxpin.com/studio/blog/ui-ux-design-trends-2025/)
- [UI trends 2026 — Lazarev](https://www.lazarev.agency/articles/ui-trends-2026)
- [UX laws: 21 principles — Maze](https://maze.co/collections/ux-ui-design/ux-laws/)
- [Usability heuristics — Shopify](https://www.shopify.com/partners/blog/usability-heuristics)
- [Laws of UX — Nulab](https://nulab.com/learn/design-and-ux/laws-of-ux/)
- [Timeboxing apps — Toggl](https://toggl.com/blog/timeboxing-apps)
- [Time blocking software — Toggl](https://toggl.com/blog/time-blocking-software-apps)
- [Time blocking — ClickUp](https://clickup.com/learn/topic/productivity/tools/features/time-blocking/)
- [Best time blocking software — Akiflow](https://akiflow.com/blog/best-time-blocking-software-to-boost-your-productivity)

※ スケジューリングツールの比較記事の多くはベンダー自身が書いたもので、査読済みの研究ではない。計画錯誤(Kahneman & Tversky)などの理論は一般に確立した知見に基づく。
