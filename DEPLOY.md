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
- PC のゲーム自動検出(Tempo Watch)は、公開URLの origin を `%APPDATA%\TempoWatch\config.json` の `origins` に足す(例 `"https://<ユーザー名>.github.io"`)。足したら `npm run watch:install` で再起動。ブラウザが「ローカルネットワークへのアクセス」を聞いてきたら許可する
- スマホには Tempo Watch がないので、自動検出は PC だけ
