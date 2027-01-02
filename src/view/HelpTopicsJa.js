/**
 * HelpTopicsJa — the help in Japanese (ADR-253).
 *
 * One row for each id of `HelpTopics.js`, which stays the list of what there is. A button keeps
 * the name it has on the screen, in English: `[Save]` is what the eye looks for. So a row here
 * says the same `[words]` and `<keys>`, in as many steps, as its English one, for every device;
 * `src/HelpCensus.test.js` asks it, and a step changed in one language alone fails.
 *
 * Pure.
 */

/** @typedef {import('./HelpTopics.js').HelpFacts} HelpFacts */

const more = (/** @type {HelpFacts} */ f, /** @type {string} */ path) => (f.narrow ? `[More] → ${path}` : path)
const add = (/** @type {HelpFacts} */ f, /** @type {string} */ what) => (f.touch ? `[Add] を押して、${what}を選びます。` : `3D 画面の上で <Shift+A> を押して、${what}を選びます。`)
const list = (/** @type {HelpFacts} */ f) => (f.narrow ? '左上の [Scene] を押して' : '左のパネルで')
const properties = (/** @type {HelpFacts} */ f) => `物を選んで、[Properties] を開きます${f.touch ? '' : ' (<N> でも開きます)'}。`
const menu = (/** @type {HelpFacts} */ f) => (f.touch ? '物をタップしてから、長押しし' : '物を右クリックし')
const finish = (/** @type {HelpFacts} */ f) => (f.touch ? '[Confirm] で決まり、[Cancel] で元に戻ります。' : '<Enter> で決まり、<Esc> で元に戻ります。')
const flow = (/** @type {HelpFacts} */ f) => `${list(f)}、[Flow] を選びます。`

/** 上に載っている物は、頼まれるまで動かない (ADR-170 S6)。 */
const BRING_ALONG = '上に載っている物は、その場に残ります。[Take them along] を押すか、[Properties] で [A move takes along what stands on it] に印を付けると、一緒に動きます。'

/** The page's own words, as `HELP_PAGE` in `HelpTopics.js`. */
export const HELP_PAGE_JA = Object.freeze({
  title: '何をしたいですか？', close: 'ヘルプを閉じる', search: 'ヘルプを探す', hint: '日本語か英語で探す', none: '見つかりません。もっと短い言葉で探すか、', all: '全部を見る',
  file: '操作のしかた', app: 'アプリ', intro: ['同じヘルプが', 'の中にもあります。上の [Help] (スマホでは [More] → [Help]) か <?> で開きます。言葉で探せて、その場所を開くボタンも付いています。ボタンの名前は、画面と同じ英語で書いています。'], mouse: 'マウスで', phone: 'スマホで',
})

/** How the language is named to whoever reads it. */
export const JAPANESE = '日本語'

export const HELP_GROUPS_JA = Object.freeze({
  Start: '始める', Files: 'ファイル', 'Look around': '見る', Add: '足す', 'Move and shape': '動かす・形を変える', 'Put together': '組み合わせる',
  'What moves where': '物の流れ', Check: '確かめる', Requirements: '要件',
})

/** What the button of a row says. */
export const HELP_GO_JA = Object.freeze({
  'Open Flow': 'Flow を開く', 'Open Add': 'Add を開く', 'Open Properties': 'Properties を開く', 'Open Graph': 'Graph を開く', 'Open List': 'List を開く',
  'Choose a layout': 'レイアウトを選ぶ', 'Start the tour': 'ツアーを始める', 'Save now': 'いま保存する', 'Export now': 'いま書き出す', 'Choose a file': 'ファイルを選ぶ',
  'Open Resolve conflicts': 'Resolve conflicts を開く', 'Open the equipment list': '設備リストを開く', 'Show them': '表示する',
})

/** What stands under a drawing (`HelpFigures.js`). */
export const HELP_SAYS_JA = Object.freeze({
  'One finger: turn': '1 本指: 回す', 'Two fingers: move': '2 本指: ずらす', 'Pinch: zoom': 'つまむ・広げる: 拡大と縮小',
  'Right button: turn': '右ボタン: 回す', 'Wheel: zoom': 'ホイール: 拡大と縮小',
  'Press a face': '面を押す', 'Select a face': '面を選ぶ', 'Drag it': 'そのままドラッグする', 'Pull it out': '引き出す',
  'Press one, then the other': '片方を押して、もう片方を押す', 'Click one, then the other': '片方をクリックして、もう片方をクリックする', 'A round edge: its diameter': '丸い縁: 直径が出る',
  '[Link to…], then press the other': '[Link to…] を選んで、相手を押す', '[Link to…], then click the other': '[Link to…] を選んで、相手をクリックする', 'Moved as one': '一緒に動く',
  'Press the place where the first one puts them: the next one takes from it': '前のロボットが置く場所を押す。次の人がそこから取る',
  'Click the place where the first one puts them: the next one takes from it': '前のロボットが置く場所をクリックする。次の人がそこから取る',
})

/** @type {Readonly<Record<string, {want: string, steps: (f: HelpFacts) => string[]}>>} */
export const HELP_TOPICS_JA = Object.freeze({
  start: { want: '新しいセルを作り始める',
    steps: f => [`${more(f, '[Start]')} → [From a layout template] で、いちばん近い物を選んでから動かします。`, '誰が何を必要としているかから始めるなら、[From a requirements template (New Project)] を選びます。'] },
  learn: { want: '基本の操作を練習する',
    steps: f => [`${more(f, '[Start]')} → [Quest tour] で、箱を足す、動かす、形を変える、を試せます。ロボットが居るシーンでは、箱に届くかを確かめます。`, '[Guided story (tutorial)] では、要件と食い違いの見方が分かります。'] },

  save: { want: '保存して、あとで続ける',
    steps: f => [`${more(f, '[Save]')} → [Save project]${f.touch ? '' : ' (<Ctrl+S> でも同じ)'}。全部が 1 つのファイルに入ります。`, `続けるときは ${more(f, '[Open]')} → [Open project] です。`] },
  reuse: { want: '作った形を、別のプロジェクトで使う',
    steps: f => [`${more(f, '[Save]')} → [Export model only]。`, `使う側のプロジェクトで ${more(f, '[Open]')} → [Import a model]。`] },
  'to-cad': { want: 'CAD を使う人に配置を渡す',
    steps: f => [`${more(f, '[Save]')} → [Export as STEP]。`, '箱は立体として出ます。STEP で取り込んだ形は元のまま、ロボットは簡単な円柱で出ます。'] },
  'from-cad': { want: 'CAD の部品を取り込む',
    steps: f => [`${more(f, '[Open]')} → [Import STEP] で、ファイルを選びます。`, 'STL のような三角形の形は、あとで STEP として書き出せません。STEP のファイルをもらってください。'] },
  'flow-file': { want: '物の流れを、図として渡す',
    steps: f => [`${more(f, '[Save]')} → [Export the flow]。`, 'ファイルは bpmn.io で開けます。そこで直した内容は、ここには戻りません。'] },
  server: { want: 'シーンをサーバに置く',
    steps: f => [`置くときは ${more(f, '[Save]')} → [Scene to server]、開くときは ${more(f, '[Open]')} → [Scene from server]。`, 'アプリをサーバと一緒に動かしているときだけ使えます。広い画面では [Nodes] も出ます。'] },

  view: { want: '視点を回す、ずらす、拡大する',
    steps: f => (f.touch
      ? ['1 本指でドラッグすると回ります。2 本指をつまむ・広げると縮小と拡大、2 本指でドラッグすると位置がずれます。', '物をダブルタップすると、真ん中に来ます。']
      : ['右ボタンでドラッグすると回り、ホイールで拡大と縮小ができます。', '<F> で、選んだ物が真ん中に来ます。']) },
  'from-above': { want: '真上や真横から見る',
    steps: () => ['右上の軸の印の玉を押します。Z が真上からです。', 'その下の [PERSP] で、遠近の無い見え方に変わります。'] },
  find: { want: '物を探す、何が何に載っているかを見る',
    steps: f => [`${list(f)}、[List] を見ると、全部の物が名前で並んでいます。`, '[Graph] は、何が何を支えているかを見せます。'] },
  hide: { want: '物をしばらく隠す',
    steps: f => [`${menu(f)}、[Hide] を選びます。`, `また出すには、${list(f)}、その行の目の印を押します。メニューの [Show] でも出ます。`] },

  'add-box': { want: '箱を足す', steps: f => [add(f, ' [Box] '), '左のパネルの [+ Add] でも同じメニューが開きます。'] },
  'add-robot': { want: 'ロボットを足す', steps: f => [add(f, ' [Robot] の下の機種'), '機種は、あとから [Properties] で変えられます。'] },
  'add-asset': { want: 'コンベヤやロボットの架台を足す', steps: f => [add(f, ' [Assets] の下の物'), '大きさは [Properties] で決めます。'] },
  'add-sketch': { want: '形を描いて、高さを付ける',
    steps: f => [add(f, ' [Sketch] '), '地面の上でドラッグして、四角を描きます。', f.touch ? '[Extrude] を押し、ドラッグで高さを決めて、[Confirm] を押します。' : '<Enter> を押し、ドラッグするか数字を打って高さを決めて、もう一度 <Enter> を押します。'] },
  'add-place': { want: '通路、柵、区画を地面に描く',
    steps: f => [add(f, ' [Place] の下の物'), '[Route] は物や人の通り道、[Boundary] は越えてはいけない線、[Zone] は区画、[Hub] は持ち手が変わる所や道が集まる所、[Anchor] は配置の基準にする点です。', f.touch ? '描いたら [Done] を押します。' : '描いたら <Esc> を押します。'] },
  'add-person': { want: '人を足す', steps: f => [add(f, ' [Person] '), '人は [Flow] に自分の列を持ちます。右と左を誰から見て言うかにも使えます。'] },
  'add-camera': { want: 'カメラを足して、何が見えるかを聞く', steps: f => [add(f, ' [Camera] '), '見せたい部品を選ぶと、[Properties] の [Checks] に答えが出ます。'] },

  move: { want: '物を動かす',
    steps: f => (f.touch
      ? ['物をタップし、[Grab] を押して、ドラッグします。', '[Along X]、[Along Y]、[Along Z] で、1 つの向きだけに動きます。[Snap] は面を相手の面に付けます。押すと [No snap] に変わります。', finish(f), BRING_ALONG]
      : ['物をドラッグします。<G> を押してマウスを動かしても同じです。', '<X>、<Y>、<Z> で、1 つの向きだけに動きます。続けて数字を打つと、mm の距離になります。', finish(f), BRING_ALONG]) },
  exact: { want: '位置や大きさを数字で決める', steps: f => [properties(f), '[Shape & position] の下に数字を打ちます。'] },
  stack: { want: '動かした物が、ほかの物の上に載らないようにする',
    steps: f => (f.touch ? ['動かす前に [Stack] を押すと、[No stack] に変わります。もう一度押すと戻ります。'] : ['動かしている間に <S> を押します。']) },
  turn: { want: '物を回す',
    steps: f => (f.touch
      ? ['物をタップし、[Rotate] を押して、ドラッグします。', '[Turn X]、[Turn Y]、[Turn Z] で軸を選びます。', finish(f)]
      : ['物を選んで <R> を押し、<X>、<Y>、<Z> で軸を選びます。数字を打つと角度になります。', finish(f)]) },
  pull: { want: '箱の形を変える',
    steps: f => (f.touch
      ? ['物をタップし、[Edit] を押して、面をドラッグします。', '[Vertex]、[Edge]、[Face] で、角・辺・面のどれを選ぶかを変えます。[Back] で終わります。']
      : ['物を選んで <Tab> を押します。面を選んで <E> を押すと、引き出せます。', '<1> <2> <3> で、角・辺・面のどれを選ぶかを変えます。<Tab> で終わります。']) },
  copy: { want: '同じ物をもう 1 つ作る', steps: f => [`${menu(f)}、[Duplicate] を選びます${f.touch ? '' : ' (<Shift+D> でも同じ)'}。置くまで、新しい物が一緒に動きます。`] },
  rename: { want: '名前を変える', steps: f => [`${menu(f)}、[Rename] を選びます${f.touch ? '' : ' (<F2> でも同じ)'}。`, 'ロボットの名前は、機種の名前です。'] },
  delete: { want: '物を消す、間違いを取り消す',
    steps: f => (f.touch ? ['物をタップし、[Delete] を押します。', '上の [Undo] で 1 つ前に戻り、[Redo] でやり直します。'] : ['物を選んで <X> を押します。', '<Ctrl+Z> で 1 つ前に戻り、<Ctrl+Y> でやり直します。']) },
  measure: { want: '距離や直径を測る',
    steps: f => [add(f, ' [Measure Line] '), '角、辺、面を 2 か所押します。丸い縁を押すと直径が出ます。', f.touch ? '[Keep] でシーンに残り、[Done] で終わります。' : '<Enter> でシーンに残り、<Esc> で終わります。'] },
  several: { want: 'いくつかの物をまとめて選ぶ',
    steps: f => (f.touch ? ['固定してある物どうしなら、1 つを長押しして [Select assembly] を選びます。', 'それ以外の物をまとめて選ぶには、パソコンが要ります。'] : ['何も無い所から、枠を引いて囲みます。', '固定してある物どうしなら、1 つを右クリックして [Select assembly] を選びます。']) },

  link: { want: '2 つの物を一緒に動かす、関係を言う', steps: f => [`${menu(f)}、[Link to…] を選びます。次に相手を押して、どうつなぐかを選びます。`, '通路や区画なら [Mount on frame] です。'] },
  unlink: { want: 'つないだ物を外す', steps: f => [`${menu(f)}ます。つながっている相手が [Unfasten from]、[Unmount from]、[Disconnect] として並びます。`, '[Properties] の [Relations] にも並びます。'] },
  frame: { want: 'つかむ所など、物の上に点を付ける',
    steps: f => [`${menu(f)}、[Add interface frame] を選びます。`, `押した所に付けるには、物を選んでから ${f.touch ? '[Add]' : '<Shift+A>'} と [Coordinate Frame] を選びます。${f.touch ? '点を選んでいるときは、[+ Frame] でその下に足せます。' : ''}`, '別の物の下に付け替えるには、メニューの [Change parent…] を選びます。'] },

  'flow-say': { want: 'ロボットや人が、何をどこからどこへ運ぶかを言う', steps: f => [flow(f), '誰が、どこから、どこへ、を選んで [Add this move] を押します。', '新しい人なら、運ぶ人に [+ a new person] を選びます。'] },
  'flow-next': { want: '次のロボットや人へ渡す', steps: f => [flow(f), '前のロボットや人が置く場所を押します。', '次に誰がそこから取り、どこへ置くかを選んで、[Add this move] を押します。', '間には必ず置き場が要ります。手から手へ渡すことは言えません。'] },
  'flow-hub': { want: 'まだ何も無い所で受け渡す', steps: f => [flow(f), '取る所か置く所に [+ a new hub] を選んで、[Add this move] を押します。', '3D 画面で、Hub を実際の場所へ動かします。', '置き場とは、物の持ち手が変わる所、または流れが始まる所と終わる所です。'] },
  'flow-steps': { want: '運ぶ途中の作業を言う、運ぶのをやめる', steps: f => [flow(f), '2 つの置き場の間にある箱を押します。', '検査や加工を足します。やめるなら [Remove] を押します。'] },
  'flow-node': { want: '物がパレット、コンベヤ、機械だと言う', steps: f => [properties(f), '[Declarations] を開いて、[Flow node] を探します。'] },

  'tray-measured': { want: 'トレーを、測った寸法で確かめる',
    steps: f => [properties(f), '[Enter measured sizes and stops] を押します。', '寸法を選びます。1・2・3 をどこで測るかが、図と 3D のトレーに出ます。測っていない所は空けておきます。', '下の図で、当てる辺を押します。当てた辺は動かず、トレーの真ん中が動きます。'] },
  'draw-range': { want: '物を置いてよい範囲を探す',
    steps: f => [properties(f), '[Draw where it may stand] を押します。', '物の真ん中が来てよい所を、四角でなぞります。矢印を引くと、下の台の高さにも範囲が付きます。', '緑の点は、そこに置くと全部の答えが yes になる所です。点を押すと、そこで試せます。[Shrink to where all say yes] で、範囲が狭まります。'] },
  grasp: { want: 'ロボットが部品をつかめるかを聞く', steps: () => ['ロボットを選びます。', '[Properties] の [Checks] の下で、[Grasp candidates…] を押します。'] },
  gap: { want: '2 つの物の間が足りているかを聞く', steps: () => ['片方を選びます。', '[Properties] の [Checks] の下で、[How much room is there to another box?] から相手を選びます。', '何 mm 要るかを入れます。'] },
  checks: { want: '合っていない所を見る', steps: () => ['[Properties] の [Checks] に、選んだ物についての答えが出ます。', '右上の [Unresolved] は、食い違い、決める変更、答える質問を合わせた数です。押すと内訳が出て、行を押すとそこへ行きます。'] },

  require: { want: 'セルが満たすべきことを書く', steps: f => [`${more(f, '[Start]')} → [Guided intake (wizard)] が、1 つずつ聞いてくれます。`, '[Collect the criteria (end users)] は、どうなれば満足かを一人ずつに聞きます。'] },
  conflict: { want: '食い違う要件の間で決める', steps: f => [`${more(f, '[Context]')} → [Resolve conflicts]。`, '誰が何を望んでいるかを見て、値を選び、[Decide] を押します。'] },
  approvals: { want: '誰が・いつ・どんな条件で認めたかを見る', steps: f => [`${more(f, '[Context]')} → [Resolve conflicts] を開き、[Floor] へ。いちばん下に [Approvals on record] があります。`, '同じ値をもう 1 人が認めるときは [Add an approval]。', '日付を残す前の承認は、日付なしで並びます。'] },
  ranges: { want: 'まだ決まっていない範囲を、3D で見る・変える', steps: f => [`${more(f, '[Context]')} → [Undecided ranges] で表示します。`, '[Adjust ranges in 3D] にすると、ドラッグして変えられます。'] },
  results: { want: '案件がどう落ち着いたかを残して、ほかの案件と比べる', steps: f => [`${more(f, '[Context]')} → [Resolve conflicts] を開いて、[Record result] を押します。分かる数字を入れて、[Save this result] を押します。`, '動かした後は、同じプロジェクトを開いて、[After running] でもう一度記録します。', `一覧は、${more(f, '[Start]')} → [From a layout template] を開いて、上の [Results] を押します。`, '大事にする物が似た前の案件を見るには、[Record result] で D・Q・C・S を入れて、[Show] を押します。'] },
  equipment: { want: 'ハンド・ロボット・カメラの数字を、全部の案件で 1 か所にまとめる', steps: f => [`${more(f, '[Start]')} → [From a layout template] を開いて、上の [Equipment] を押します。腕・手・カメラを選んで、[Properties] の [Declarations] にある [Equipment list…] を押しても開きます。`, '[In this project] の [Put its numbers in the list…] で、この案件の数字を台帳に入れます。[Choose from the list…] は、台帳の数字を案件に入れます。', 'ハンドを替えるときは、3D のハンドか、物の一覧でロボットの下にある Hand を押して選びます。[Choose from the list…] で型番を押すと変わる数が出るので、[Use this hand] を押します。長さと開きも、その製品の数になります。', '数字が間違っていたら、型番を開いて [New version…] で直します。案件が勝手に変わることはありません。', '前の版を使っている案件は、そう知らせます。[See what differs] で違いを見て、[Take these numbers] で取り込みます。'] },
})
