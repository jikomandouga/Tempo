# 別の端末で Tempo を使う(個人用)

PWA をスマホなどにインストールするには、https で配るのが必要です。無料で簡単なのは GitHub Pages です。

## 1. 公開する(1回だけ)
1. GitHub でリポジトリを作る(公開でも非公開でも可。非公開の Pages は有料プランが必要なので、個人用なら公開が無難。データは各端末のブラウザの中にだけあり、リポジトリには入らない)
2. このフォルダで `git remote add origin <URL>` → ブランチ名を main にして push
3. リポジトリの Settings → Pages → Source を「GitHub Actions」にする
4. push のたびに自動でビルドして公開される。URL は `https://<ユーザー名>.github.io/<リポジトリ名>/`

## 2. 別の端末に入れる
- iPhone(Safari):URL を開く → 共有 → 「ホーム画面に追加」
- Android / PC(Chrome・Edge):URL を開く → メニューの「インストール」

## 3. 注意
- データは端末ごとに別(同期はしない)。移すときは 設定 → バックアップを保存 / 復元
- PC のゲーム自動検出(Tempo Watch)は、Windows の PC で Tempo を開き、設定「ペットとゲーム時間」の「Tempo Watch をダウンロード」から TempoWatch.exe を落としてダブルクリックするだけ(Node.js は不要。公開URLも自動で許可される)。署名がないので、ブラウザや Windows の警告が出たら「保存」「詳細情報 → 実行」。外すときは `%LOCALAPPDATA%\Programs\TempoWatch\TempoWatch.exe --uninstall`。ブラウザが「ローカルネットワークへのアクセス」を聞いてきたら許可する
- TempoWatch.exe は push のたびに GitHub Actions の Windows 環境でビルドし、起動・検出・インストール・アンインストールを試してから、main のときだけサイトに一緒に置く(`companion/build-exe.mjs`)
- スマホには Tempo Watch がないので、自動検出は PC だけ
